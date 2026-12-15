import type { Announcement, DeadlineTask, TaskSubmissionUpdate } from '../types';
import type { CourseMeta } from '../scan/blackboardApi';
import type { GradebookReportRow } from '../utils/marks/gradebook';
import { decideFallback } from '../scan/scanFallback';
import { inferRecipeTaskType, normalizeLearnedDate } from './recipeRunner';
import {
  buildCourseMeta,
  createDefaultSources,
  fetchAdapterJson,
  fetchAdapterText,
  fetchPaginatedAdapterJson,
  looksLikeCourseIdOrCodeOnly,
  stripHtmlText
} from './adapterUtils';
import {
  isCanvasSubmissionGraded,
  parseCanvasCourseHtmlTitle,
  parseCanvasGradesHtml,
  parseCanvasSubmissionScore,
  resolveCanvasDueAt
} from './canvasGradesHelper';
import { detectCanvasGradeScale } from './gradeSchemeReader';
import type { AdapterHttpContext, AdapterScanSnapshot, LmsAdapter } from './types';

const CANVAS_DOM_SELECTOR =
  '#application.ic-app, #wrapper.ic-Layout-wrapper, .ic-DashboardCard, #left-side #section-tabs, meta[name="apple-itunes-app"][content*="480883488"]';

const MAX_CANVAS_COURSE_PAGES = 4;
const MAX_CANVAS_COURSES = 24;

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
    let profileTimeZone: string | undefined;
    let userProfile: AdapterScanSnapshot['userProfile'] | undefined;

    // 1. User Profile + Active Courses + Dashboard Cards in parallel (dashboard_cards enriches human module names)
    const [profileRes, coursesPageRes, dashCardsRes] = await Promise.all([
      fetchAdapterJson(ctx.fetchFn, '/api/v1/users/self/profile', { signal: ctx.signal }),
      fetchPaginatedAdapterJson(
        ctx.fetchFn,
        '/api/v1/courses?enrollment_state=active&include[]=term&per_page=100',
        ctx.origin,
        ctx.signal,
        MAX_CANVAS_COURSE_PAGES
      ),
      fetchAdapterJson(ctx.fetchFn, '/api/v1/dashboard/dashboard_cards', { signal: ctx.signal })
    ]);

    if (profileRes.ok && profileRes.data && typeof profileRes.data === 'object') {
      const p = profileRes.data;
      userId = p.id !== undefined ? String(p.id) : undefined;
      if (typeof p.time_zone === 'string' && p.time_zone.trim()) {
        profileTimeZone = p.time_zone.trim();
      }
      userProfile = {
        studentName: typeof p.name === 'string' ? p.name.trim() : undefined,
        studentId: typeof p.sis_user_id === 'string' && p.sis_user_id.trim()
          ? p.sis_user_id.trim()
          : (typeof p.login_id === 'string' && p.login_id.trim() ? p.login_id.trim() : userId),
        studentEmail: typeof p.primary_email === 'string' ? p.primary_email.trim() : undefined
      };
      sources.session = 'ok';
    }

    const dashCardsList: any[] = dashCardsRes.ok && Array.isArray(dashCardsRes.data) ? dashCardsRes.data : [];
    const dashCardsById = new Map<string, any>();
    dashCardsList.forEach(card => {
      if (card && card.id !== undefined) dashCardsById.set(String(card.id), card);
    });

    if (!coursesPageRes.ok && dashCardsList.length === 0) {
      if (coursesPageRes.expired || (profileRes.ok === false && profileRes.expired)) {
        sources.session = 'expired';
      }
      sources.courses = { ok: false, count: 0, error: coursesPageRes.error };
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
    let rawCourses: any[] = coursesPageRes.ok ? [...coursesPageRes.items] : [];
    if (rawCourses.length === 0 && dashCardsList.length === 0) {
      const allCoursesRes = await fetchPaginatedAdapterJson(
        ctx.fetchFn,
        '/api/v1/courses?per_page=100',
        ctx.origin,
        ctx.signal,
        MAX_CANVAS_COURSE_PAGES
      );
      if (allCoursesRes.ok) rawCourses = allCoursesRes.items;
    }
    if (rawCourses.length === 0 && dashCardsList.length > 0) {
      rawCourses = dashCardsList.map(card => ({
        id: card.id,
        name: card.originalName || card.longName || card.shortName,
        course_code: card.courseCode || card.shortName
      }));
    }

    const courseTimeZones = new Map<string, string | undefined>();
    const rawCourseEntries: Array<{ cid: string; onDash: boolean; hasDateRestriction: boolean; isPlaceholderName: boolean }> = [];

    for (const c of rawCourses) {
      if (!c || typeof c !== 'object' || c.access_restricted_by_date === true) continue;
      const cid = String(c.id ?? '').trim();
      if (!cid) continue;
      const card = dashCardsById.get(cid);
      const rawName = String(card?.originalName || c.original_name || card?.longName || c.name || '').trim();
      const rawCode = String(c.course_code || card?.courseCode || card?.shortName || '').trim();
      const extraTitles = [card?.longName, card?.shortName, c.original_name, c.name].filter(
        (v): v is string => typeof v === 'string' && v.trim().length > 0
      );
      let meta = buildCourseMeta(rawName || rawCode || cid, rawCode, extraTitles);
      if (looksLikeCourseIdOrCodeOnly(meta.name) && !ctx.signal?.aborted) {
        const htmlRes = await fetchAdapterText(ctx.fetchFn, `/courses/${encodeURIComponent(cid)}`, { signal: ctx.signal });
        if (htmlRes.ok) {
          const htmlTitle = parseCanvasCourseHtmlTitle(htmlRes.html);
          if (htmlTitle && !looksLikeCourseIdOrCodeOnly(htmlTitle)) {
            meta = buildCourseMeta(htmlTitle, meta.code || rawCode, [rawName, ...extraTitles]);
          }
        }
      }
      courses.set(cid, meta);
      courseTimeZones.set(cid, (typeof c.time_zone === 'string' && c.time_zone.trim()) || profileTimeZone);
      discoveredCourses.push({ courseName: meta.name, courseCode: meta.code, fromMembership: true });
      rawCourseEntries.push({
        cid,
        onDash: Boolean(card),
        hasDateRestriction: Boolean(c.access_restricted_by_date),
        isPlaceholderName: /orientation|handbook|careers|induction|library/i.test(meta.name)
      });
    }
    sources.courses = { ok: true, count: courses.size };

    rawCourseEntries.sort((a, b) => Number(b.onDash) - Number(a.onDash) || Number(a.isPlaceholderName) - Number(b.isPlaceholderName));
    const courseEntries = rawCourseEntries
      .slice(0, MAX_CANVAS_COURSES)
      .map(entry => [entry.cid, courses.get(entry.cid)!] as [string, typeof courses extends Map<string, infer V> ? V : never]);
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
    const seenAssignmentKeys = new Set<string>();
    const [detectedGradeScale, plannerRes] = await Promise.all([
      detectCanvasGradeScale(ctx.fetchFn, rawCourses, courseIdsList, ctx.signal).catch(() => null),
      fetchAdapterJson(ctx.fetchFn, '/api/v1/planner/items?per_page=100', { signal: ctx.signal }).catch(() => ({ ok: false as const, error: 'planner unavailable' })),
      Promise.all(courseEntries.map(async ([cid, meta]) => {
      if (ctx.signal?.aborted) return;
      const encId = encodeURIComponent(cid);
      const courseTz = courseTimeZones.get(cid);
      const dateOpts = { timeZone: courseTz };

      const [assignRes, subsRes, annRes, quizRes] = await Promise.all([
        fetchPaginatedAdapterJson(
          ctx.fetchFn,
          `/api/v1/courses/${encId}/assignments?per_page=100&include[]=submission&include[]=all_dates&override_assignment_dates=true`,
          ctx.origin,
          ctx.signal,
          4
        ),
        fetchPaginatedAdapterJson(
          ctx.fetchFn,
          `/api/v1/courses/${encId}/students/submissions?student_ids[]=self&include[]=assignment&per_page=100`,
          ctx.origin,
          ctx.signal,
          4
        ),
        fetchPaginatedAdapterJson(
          ctx.fetchFn,
          `/api/v1/courses/${encId}/discussion_topics?only_announcements=true&per_page=50`,
          ctx.origin,
          ctx.signal,
          2
        ),
        fetchAdapterJson(ctx.fetchFn, `/api/v1/courses/${encId}/quizzes?per_page=100`, { signal: ctx.signal })
      ]);

      const seenSourceIds = new Set<string>();
      let gradedCountForCourse = 0;

      if (assignRes.ok) {
        sources.gradebook.ok++;
        for (const a of assignRes.items) {
          if (!a || typeof a !== 'object') continue;
          const title = String(a.name || '').trim();
          if (!title) continue;
          const aid = String(a.id ?? title);
          seenAssignmentKeys.add(`${cid}:${aid}`);
          const dueDate = normalizeLearnedDate(resolveCanvasDueAt(a), dateOpts);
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
            const parsed = parseCanvasSubmissionScore(sub, ptsNum);
            if (isCanvasSubmissionGraded(sub, parsed)) {
              const gradedAt = normalizeLearnedDate(sub.graded_at, dateOpts) || undefined;
              seenSourceIds.add(sourceId);
              gradedCountForCourse++;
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
            } else if (workflow === 'graded' && sub.excused !== true) {
              skippedGrades.push(`${meta.name}: ${title}`);
            } else if ((workflow === 'submitted' || workflow === 'pending_review') && sub.submitted_at) {
              seenSourceIds.add(sourceId);
              submissionUpdates.push({
                courseCode: meta.code,
                courseName: meta.name,
                title,
                submissionStatus: 'submitted',
                sourceId,
                submittedAt: normalizeLearnedDate(sub.submitted_at, dateOpts) || undefined,
                dueDate: dueDate || undefined
              });
            }
          }
        }
      } else {
        sources.gradebook.failed++;
        sources.gradebook.failedCourseIds.push(cid);
      }

      // Supplement with /students/submissions (captures muted/external/quiz/column marks omitted from /assignments inline submissions)
      if (subsRes.ok && subsRes.items.length > 0) {
        if (!assignRes.ok) sources.gradebook.ok++;
        for (const sub of subsRes.items) {
          if (!sub || typeof sub !== 'object') continue;
          const asgn = sub.assignment && typeof sub.assignment === 'object' ? sub.assignment : undefined;
          const aid = String(sub.assignment_id ?? asgn?.id ?? '');
          if (!aid) continue;
          const sourceId = `canvas_gb_${cid}_${aid}`;
          if (seenSourceIds.has(sourceId)) continue;
          const title = String(asgn?.name || sub.title || '').trim();
          if (!title) continue;
          const ptsNum = typeof asgn?.points_possible === 'number' && asgn.points_possible > 0 ? asgn.points_possible : undefined;
          const dueDate = normalizeLearnedDate(resolveCanvasDueAt(asgn), dateOpts);
          if (dueDate && !seenAssignmentKeys.has(`${cid}:${aid}`)) {
            seenAssignmentKeys.add(`${cid}:${aid}`);
            const type = inferRecipeTaskType(title);
            directTasks.push({
              id: `canvas_a_${cid}_${aid}`,
              courseCode: meta.code,
              courseName: meta.name,
              title,
              description: stripHtmlText(asgn?.description),
              dueDate,
              hasSpecificTime: /T\d{2}:\d{2}/.test(dueDate) && !dueDate.endsWith('T00:00:00.000Z'),
              type,
              priority: type === 'exam' || type === 'quiz' ? 'high' : 'medium',
              status: 'pending',
              ...(ptsNum ? { maxScore: ptsNum } : {}),
              sourceSnippet: 'Canvas Assignments',
              confidence: 0.96,
              extractedBy: 'local',
              createdAt: scanNow,
              updatedAt: scanNow
            });
          }
          const parsed = parseCanvasSubmissionScore(sub, ptsNum);
          if (isCanvasSubmissionGraded(sub, parsed)) {
            const gradedAt = normalizeLearnedDate(sub.graded_at, dateOpts) || undefined;
            seenSourceIds.add(sourceId);
            gradedCountForCourse++;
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
              note: 'graded (submissions api)'
            });
          }
        }
      }

      // HTML /courses/:cid/grades fallback if API returned zero graded marks for the course
      if (gradedCountForCourse === 0 && !ctx.signal?.aborted) {
        const gradesHtmlRes = await fetchAdapterText(ctx.fetchFn, `/courses/${encId}/grades`, { signal: ctx.signal });
        if (gradesHtmlRes.ok) {
          const parsedHtml = parseCanvasGradesHtml(gradesHtmlRes.html, meta, cid, seenSourceIds, courseTz);
          if (parsedHtml.updates.length > 0 && !assignRes.ok) sources.gradebook.ok++;
          submissionUpdates.push(...parsedHtml.updates);
          gradebookReport.push(...parsedHtml.report);
          skippedGrades.push(...parsedHtml.skipped);
        }
      }

      // Supplement any Canvas Classic Quizzes that lack an assignment entry
      if (quizRes.ok && Array.isArray(quizRes.data)) {
        for (const q of quizRes.data) {
          if (!q || typeof q !== 'object') continue;
          const qAid = q.assignment_id !== undefined && q.assignment_id !== null ? String(q.assignment_id) : '';
          const qid = String(q.id ?? '');
          if (qAid && seenAssignmentKeys.has(`${cid}:${qAid}`)) continue;
          const title = String(q.title || '').trim();
          const dueDate = normalizeLearnedDate(q.due_at, dateOpts);
          if (!title || !dueDate) continue;
          seenAssignmentKeys.add(`${cid}:${qAid || `q_${qid}`}`);
          directTasks.push({
            id: `canvas_quiz_${cid}_${qid || title}`,
            courseCode: meta.code,
            courseName: meta.name,
            title,
            description: stripHtmlText(q.description),
            dueDate,
            hasSpecificTime: /T\d{2}:\d{2}/.test(dueDate) && !dueDate.endsWith('T00:00:00.000Z'),
            type: 'quiz',
            priority: 'high',
            status: 'pending',
            ...(typeof q.points_possible === 'number' && q.points_possible > 0 ? { maxScore: q.points_possible } : {}),
            sourceSnippet: 'Canvas Quizzes',
            confidence: 0.96,
            extractedBy: 'local',
            createdAt: scanNow,
            updatedAt: scanNow
          });
        }
      }

      if (annRes.ok) {
        sources.announcements.ok++;
        for (const t of annRes.items) {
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
            postedAt: normalizeLearnedDate(t.posted_at || t.created_at, dateOpts) || scanNow,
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

    // Merge Canvas Planner items that have dates outside /assignments (e.g. graded discussions / calendar events)
    if (plannerRes.ok && Array.isArray(plannerRes.data)) {
      for (const item of plannerRes.data) {
        if (!item || typeof item !== 'object') continue;
        const pType = String(item.plannable_type || '').toLowerCase();
        if (pType === 'announcement' || pType === 'planner_note') continue;
        const cid = String(item.course_id ?? '').trim();
        const meta = cid ? courses.get(cid) : undefined;
        if (!meta) continue;
        const pl = item.plannable && typeof item.plannable === 'object' ? item.plannable : {};
        const aid = String(pl.assignment_id ?? pl.id ?? item.plannable_id ?? '');
        if (aid && seenAssignmentKeys.has(`${cid}:${aid}`)) continue;
        const title = String(pl.title || pl.name || '').trim();
        const dueDate = normalizeLearnedDate(item.plannable_date || pl.due_at, { timeZone: courseTimeZones.get(cid) });
        if (!title || !dueDate) continue;
        if (aid) seenAssignmentKeys.add(`${cid}:${aid}`);
        const type = pType === 'quiz' ? 'quiz' : inferRecipeTaskType(title);
        directTasks.push({
          id: `canvas_plan_${cid}_${aid || title}`,
          courseCode: meta.code,
          courseName: meta.name,
          title,
          description: stripHtmlText(pl.description || pl.message),
          dueDate,
          hasSpecificTime: /T\d{2}:\d{2}/.test(dueDate) && !dueDate.endsWith('T00:00:00.000Z'),
          type,
          priority: type === 'exam' || type === 'quiz' ? 'high' : 'medium',
          status: 'pending',
          sourceSnippet: 'Canvas Planner',
          confidence: 0.94,
          extractedBy: 'local',
          createdAt: scanNow,
          updatedAt: scanNow
        });
      }
      sources.stream = { ok: true };
    }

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
