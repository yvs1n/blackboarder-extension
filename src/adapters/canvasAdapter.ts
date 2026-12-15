import type { Announcement, DeadlineTask, TaskSubmissionUpdate } from '../types';
import type { CourseMeta } from '../scan/blackboardApi';
import type { GradebookReportRow } from '../utils/marks/gradebook';
import { decideFallback } from '../scan/scanFallback';
import { inferRecipeTaskType, normalizeLearnedDate, parseScoreAndMax } from './recipeRunner';
import { buildCourseMeta, createDefaultSources, fetchAdapterJson, stripHtmlText } from './adapterUtils';
import { detectCanvasGradeScale } from './gradeSchemeReader';
import type { AdapterHttpContext, AdapterScanSnapshot, LmsAdapter } from './types';

const CANVAS_DOM_SELECTOR =
  '#application.ic-app, #wrapper.ic-Layout-wrapper, .ic-DashboardCard, #left-side #section-tabs, meta[name="apple-itunes-app"][content*="480883488"]';

const MAX_CANVAS_COURSE_PAGES = 4;
const MAX_CANVAS_COURSES = 24;

function parseNextLink(linkHeader: string | null | undefined, origin: string): string | null {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(',')) {
    const m = part.match(/<([^>]+)>\s*;\s*rel="next"/i);
    if (!m) continue;
    try {
      const nextUrl = new URL(m[1], origin);
      if (nextUrl.origin === new URL(origin).origin) {
        return `${nextUrl.pathname}${nextUrl.search}`;
      }
    } catch {}
  }
  return null;
}

export const canvasAdapter: LmsAdapter = {
  id: 'canvas',
  name: 'Canvas',
  supportsBackgroundHttp: true,
  defaultLandingPath: '/',

  detect(origin: string, url?: string, doc?: Document): boolean {
    try {
      const parsed = new URL(url || origin);
      const host = parsed.hostname.toLowerCase();
      if (host.endsWith('.instructure.com') || host === 'instructure.com' || host.startsWith('canvas.') || host.includes('.canvas.')) {
        return true;
      }
      if (/^\/(?:courses\/\d+\/(?:assignments|grades|announcements|modules|discussion_topics)|api\/v1\/users\/self)/i.test(parsed.pathname)) {
        return true;
      }
    } catch {}
    if (doc && typeof doc.querySelector === 'function') {
      try {
        if (doc.querySelector(CANVAS_DOM_SELECTOR)) return true;
      } catch {}
    }
    return false;
  },

  async scanHttp(ctx: AdapterHttpContext): Promise<AdapterScanSnapshot> {
    const sources = createDefaultSources();
    const courses = new Map<string, CourseMeta>();
    const discoveredCourses: Array<{ courseName: string; courseCode?: string; color?: string; fromMembership?: boolean }> = [];
    const courseAnnouncements: Announcement[] = [];
    const directTasks: DeadlineTask[] = [];
    const submissionUpdates: TaskSubmissionUpdate[] = [];
    const gradebookReport: GradebookReportRow[] = [];
    const skippedGrades: string[] = [];
    const scanNow = new Date().toISOString();

    let userId: string | undefined;
    let userProfile: AdapterScanSnapshot['userProfile'] | undefined;

    // 1. User Profile + Active Courses in parallel
    const [profileRes, firstCoursesRes] = await Promise.all([
      fetchAdapterJson(ctx.fetchFn, '/api/v1/users/self/profile', { signal: ctx.signal }),
      fetchAdapterJson(ctx.fetchFn, '/api/v1/courses?enrollment_state=active&include[]=term&per_page=100', { signal: ctx.signal })
    ]);

    if (profileRes.ok && profileRes.data && typeof profileRes.data === 'object') {
      const p = profileRes.data;
      userId = p.id !== undefined ? String(p.id) : undefined;
      userProfile = {
        studentName: typeof p.name === 'string' ? p.name.trim() : undefined,
        studentId: typeof p.sis_user_id === 'string' && p.sis_user_id.trim()
          ? p.sis_user_id.trim()
          : (typeof p.login_id === 'string' && p.login_id.trim() ? p.login_id.trim() : userId),
        studentEmail: typeof p.primary_email === 'string' ? p.primary_email.trim() : undefined
      };
      sources.session = 'ok';
    }

    if (!firstCoursesRes.ok) {
      if (firstCoursesRes.expired || profileRes.ok === false && profileRes.expired) {
        sources.session = 'expired';
      }
      sources.courses = { ok: false, count: 0, error: firstCoursesRes.error };
      return {
        lmsId: 'canvas',
        lmsName: 'Canvas',
        userId,
        userProfile,
        sources,
        courses,
        courseIds: [],
        discoveredCourses,
        streamAnnouncements: [],
        courseAnnouncements,
        directTasks,
        submissionUpdates,
        gradebookReport,
        skippedGrades
      };
    }

    sources.session = 'ok';
    const rawCourses: any[] = Array.isArray(firstCoursesRes.data) ? [...firstCoursesRes.data] : [];
    let nextPath = parseNextLink(firstCoursesRes.headers?.get('Link'), ctx.origin);
    for (let page = 1; page < MAX_CANVAS_COURSE_PAGES && nextPath && !ctx.signal?.aborted; page++) {
      const nextRes = await fetchAdapterJson(ctx.fetchFn, nextPath, { signal: ctx.signal });
      if (!nextRes.ok || !Array.isArray(nextRes.data)) break;
      rawCourses.push(...nextRes.data);
      nextPath = parseNextLink(nextRes.headers?.get('Link'), ctx.origin);
    }

    for (const c of rawCourses) {
      if (!c || typeof c !== 'object' || c.access_restricted_by_date === true) continue;
      const cid = String(c.id ?? '').trim();
      const rawName = String(c.name || '').trim();
      const rawCode = String(c.course_code || '').trim();
      if (!cid || !rawName) continue;
      const meta = buildCourseMeta(rawName, rawCode);
      courses.set(cid, meta);
      discoveredCourses.push({ courseName: meta.name, courseCode: meta.code, fromMembership: true });
    }
    sources.courses = { ok: true, count: courses.size };

    const courseEntries = Array.from(courses.entries()).slice(0, MAX_CANVAS_COURSES);
    if (courseEntries.length === 0 || ctx.signal?.aborted) {
      return {
        lmsId: 'canvas',
        lmsName: 'Canvas',
        userId,
        userProfile,
        sources,
        courses,
        courseIds: Array.from(courses.keys()),
        discoveredCourses,
        streamAnnouncements: [],
        courseAnnouncements,
        directTasks,
        submissionUpdates,
        gradebookReport,
        skippedGrades
      };
    }

    const courseIdsList = Array.from(courses.keys());
    const [detectedGradeScale] = await Promise.all([
      detectCanvasGradeScale(ctx.fetchFn, rawCourses, courseIdsList, ctx.signal).catch(() => null),
      Promise.all(courseEntries.map(async ([cid, meta]) => {
      if (ctx.signal?.aborted) return;

      const [assignRes, annRes] = await Promise.all([
        fetchAdapterJson(ctx.fetchFn, `/api/v1/courses/${encodeURIComponent(cid)}/assignments?per_page=100&include[]=submission`, { signal: ctx.signal }),
        fetchAdapterJson(ctx.fetchFn, `/api/v1/courses/${encodeURIComponent(cid)}/discussion_topics?only_announcements=true&per_page=50`, { signal: ctx.signal })
      ]);

      if (assignRes.ok && Array.isArray(assignRes.data)) {
        sources.gradebook.ok++;
        for (const a of assignRes.data) {
          if (!a || typeof a !== 'object') continue;
          const title = String(a.name || '').trim();
          if (!title) continue;
          const aid = String(a.id ?? title);
          const dueDate = normalizeLearnedDate(a.due_at);
          const ptsNum = typeof a.points_possible === 'number' && a.points_possible > 0 ? a.points_possible : undefined;

          if (dueDate) {
            const type = inferRecipeTaskType(title);
            directTasks.push({
              id: `canvas_a_${cid}_${aid}`,
              courseCode: meta.code,
              courseName: meta.name,
              title,
              description: stripHtmlText(a.description),
              dueDate,
              hasSpecificTime: /T\d{2}:\d{2}/.test(dueDate) && !dueDate.endsWith('T00:00:00.000Z'),
              type,
              priority: type === 'exam' || type === 'quiz' ? 'high' : 'medium',
              status: 'pending',
              ...(ptsNum ? { maxScore: ptsNum } : {}),
              sourceSnippet: 'Canvas Assignments',
              confidence: 0.98,
              extractedBy: 'local',
              createdAt: scanNow,
              updatedAt: scanNow
            });
          }

          const sub = a.submission;
          if (sub && typeof sub === 'object') {
            const workflow = String(sub.workflow_state || '').toLowerCase();
            const sourceId = `canvas_gb_${cid}_${aid}`;
            if (workflow === 'graded' && sub.excused !== true) {
              const parsed = parseScoreAndMax(
                typeof sub.score === 'number' ? sub.score : sub.entered_grade,
                ptsNum
              );
              if (typeof parsed.score === 'number') {
                const gradedAt = normalizeLearnedDate(sub.graded_at) || undefined;
                submissionUpdates.push({
                  courseCode: meta.code,
                  courseName: meta.name,
                  title,
                  submissionStatus: 'graded',
                  score: parsed.score,
                  maxScore: parsed.maxScore,
                  scoreDisplay: parsed.scoreDisplay,
                  sourceId,
                  gradedAt,
                  dueDate: dueDate || undefined
                });
                gradebookReport.push({
                  course: meta.name,
                  column: title,
                  status: 'graded',
                  score: parsed.score,
                  possible: parsed.maxScore,
                  gradedAt,
                  note: 'graded'
                });
              } else {
                skippedGrades.push(`${meta.name}: ${title}`);
              }
            } else if ((workflow === 'submitted' || workflow === 'pending_review') && sub.submitted_at) {
              submissionUpdates.push({
                courseCode: meta.code,
                courseName: meta.name,
                title,
                submissionStatus: 'submitted',
                sourceId,
                submittedAt: normalizeLearnedDate(sub.submitted_at) || undefined,
                dueDate: dueDate || undefined
              });
            }
          }
        }
      } else {
        sources.gradebook.failed++;
        sources.gradebook.failedCourseIds.push(cid);
      }

      if (annRes.ok && Array.isArray(annRes.data)) {
        sources.announcements.ok++;
        for (const t of annRes.data) {
          if (!t || typeof t !== 'object') continue;
          const title = String(t.title || '').trim();
          const rawHtml = String(t.message || '').trim();
          const contentText = stripHtmlText(rawHtml);
          if (!title && !contentText) continue;
          courseAnnouncements.push({
            id: `canvas_ann_${cid}_${String(t.id ?? title)}`,
            courseCode: meta.code,
            courseName: meta.name,
            title: title || `${meta.name} Announcement`,
            author: typeof t.author?.display_name === 'string' ? t.author.display_name.trim() : undefined,
            postedAt: normalizeLearnedDate(t.posted_at || t.created_at) || scanNow,
            contentText,
            contentHtml: rawHtml || title,
            sourceUrl: typeof t.html_url === 'string' ? t.html_url : ctx.origin,
            scannedAt: scanNow
          });
        }
      } else {
        sources.announcements.failed++;
        sources.announcements.failedCourseIds.push(cid);
      }
    }))]);

    return {
      lmsId: 'canvas',
      lmsName: 'Canvas',
      userId,
      userProfile,
      sources,
      courses,
      courseIds: courseIdsList,
      discoveredCourses,
      ...(detectedGradeScale ? { detectedGradeScale } : {}),
      streamAnnouncements: [],
      courseAnnouncements,
      directTasks,
      submissionUpdates,
      gradebookReport,
      skippedGrades
    };
  },

  decideFallback
};
