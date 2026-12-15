import type { Announcement, DeadlineTask, TaskSubmissionUpdate } from '../types';
import type { CourseMeta } from '../scan/blackboardApi';
import type { GradebookReportRow } from '../utils/marks/gradebook';
import { decideFallback } from '../scan/scanFallback';
import { inferRecipeTaskType, normalizeLearnedDate, parseScoreAndMax } from './recipeRunner';
import { buildCourseMeta, createDefaultSources, fetchAdapterJson, stripHtmlText } from './adapterUtils';
import { detectBrightspaceGradeScale } from './gradeSchemeReader';
import type { AdapterFetch, AdapterHttpContext, AdapterScanSnapshot, LmsAdapter } from './types';

const BRIGHTSPACE_DOM_SELECTOR =
  'd2l-navigation, body.d2l-body, a[href*="/d2l/le/"], meta[name="d2l-session-id"]';

const LP_VERSIONS = ['1.43', '1.35'];
const LE_VERSIONS = ['1.70', '1.51'];
const MAX_BRIGHTSPACE_COURSES = 20;

async function fetchValence(
  fetchFn: AdapterFetch,
  family: 'lp' | 'le',
  versions: string[],
  suffix: string,
  signal?: AbortSignal
) {
  let lastRes: Awaited<ReturnType<typeof fetchAdapterJson>> = { ok: false, error: 'not fetched' };
  for (const ver of versions) {
    const res = await fetchAdapterJson(fetchFn, `/d2l/api/${family}/${ver}${suffix}`, { signal });
    if (res.ok || res.expired || res.status !== 404) {
      return { res, ver };
    }
    lastRes = res;
  }
  return { res: lastRes, ver: versions[0] };
}

export const brightspaceAdapter: LmsAdapter = {
  id: 'brightspace',
  name: 'Brightspace',
  supportsBackgroundHttp: true,
  defaultLandingPath: '/d2l/home',

  detect(origin: string, url?: string, doc?: Document): boolean {
    try {
      const parsed = new URL(url || origin);
      const host = parsed.hostname.toLowerCase();
      if (host.endsWith('.brightspace.com') || host.endsWith('.desire2learn.com') || host.startsWith('d2l.') || host.includes('.d2l.')) {
        return true;
      }
      if (/^\/d2l\/(?:home|le|lms|api)(?:\/|$)/i.test(parsed.pathname)) {
        return true;
      }
    } catch {}
    if (doc && typeof doc.querySelector === 'function') {
      try {
        if (doc.querySelector(BRIGHTSPACE_DOM_SELECTOR)) return true;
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

    const [whoOut, enrollOut] = await Promise.all([
      fetchValence(ctx.fetchFn, 'lp', LP_VERSIONS, '/users/whoami', ctx.signal),
      fetchValence(ctx.fetchFn, 'lp', LP_VERSIONS, '/enrollments/myenrollments/', ctx.signal)
    ]);

    if (whoOut.res.ok && whoOut.res.data && typeof whoOut.res.data === 'object') {
      const w = whoOut.res.data;
      userId = w.Identifier !== undefined ? String(w.Identifier) : undefined;
      const fullName = [w.FirstName, w.LastName].filter(Boolean).join(' ').trim();
      userProfile = {
        studentName: fullName || undefined,
        studentId: typeof w.UniqueName === 'string' && w.UniqueName.trim() ? w.UniqueName.trim() : userId
      };
      sources.session = 'ok';
    }

    if (!enrollOut.res.ok) {
      if (enrollOut.res.expired || (whoOut.res.ok === false && whoOut.res.expired)) {
        sources.session = 'expired';
      }
      sources.courses = { ok: false, count: 0, error: enrollOut.res.error };
      return {
        lmsId: 'brightspace',
        lmsName: 'Brightspace',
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
    const items: any[] = Array.isArray(enrollOut.res.data?.Items)
      ? enrollOut.res.data.Items
      : (Array.isArray(enrollOut.res.data) ? enrollOut.res.data : []);

    for (const item of items) {
      const org = item?.OrgUnit;
      if (!org || item?.Access?.IsActive === false) continue;
      if (org.Type?.Code && org.Type.Code !== 'Course Offering') continue;
      const cid = String(org.Id ?? '').trim();
      const rawName = String(org.Name || '').trim();
      const rawCode = String(org.Code || '').trim();
      if (!cid || !rawName) continue;
      const meta = buildCourseMeta(rawName, rawCode);
      courses.set(cid, meta);
      discoveredCourses.push({ courseName: meta.name, courseCode: meta.code, fromMembership: true });
    }
    sources.courses = { ok: true, count: courses.size };

    const leVer = LE_VERSIONS[0];
    const startIso = new Date(Date.now() - 14 * 86400 * 1000).toISOString();
    const endIso = new Date(Date.now() + 120 * 86400 * 1000).toISOString();

    // 1. User-wide Brightspace calendar events
    const calOut = await fetchValence(
      ctx.fetchFn,
      'le',
      LE_VERSIONS,
      `/calendar/events/myEvents/?startDateTime=${encodeURIComponent(startIso)}&endDateTime=${encodeURIComponent(endIso)}`,
      ctx.signal
    );
    const activeLeVer = calOut.res.ok ? calOut.ver : leVer;
    const seenTaskKeys = new Set<string>();

    if (calOut.res.ok && Array.isArray(calOut.res.data)) {
      for (const ev of calOut.res.data) {
        if (!ev || typeof ev !== 'object') continue;
        const title = String(ev.Title || '').trim();
        const dueDate = normalizeLearnedDate(ev.EndDateTime || ev.StartDateTime);
        if (!title || !dueDate) continue;
        const cid = String(ev.OrgUnitId ?? '').trim();
        const meta = (cid && courses.get(cid)) || buildCourseMeta(String(ev.OrgUnitName || 'General Course'));
        const key = `${cid}:${title.toLowerCase()}:${dueDate.slice(0, 10)}`;
        seenTaskKeys.add(key);
        const type = inferRecipeTaskType(title);
        directTasks.push({
          id: `d2l_cal_${cid || 'gen'}_${String(ev.CalendarEventId ?? title)}`,
          courseCode: meta.code,
          courseName: meta.name,
          title,
          description: stripHtmlText(ev.Description),
          dueDate,
          hasSpecificTime: /T\d{2}:\d{2}/.test(dueDate) && !dueDate.endsWith('T00:00:00.000Z'),
          type,
          priority: type === 'exam' || type === 'quiz' ? 'high' : 'medium',
          status: 'pending',
          sourceSnippet: 'Brightspace Calendar',
          confidence: 0.96,
          extractedBy: 'local',
          createdAt: scanNow,
          updatedAt: scanNow
        });
      }
      sources.stream = { ok: true };
    }

    // 2. Per-course Dropbox folders, Grades, News announcements, and Grading Scheme
    const courseEntries = Array.from(courses.entries()).slice(0, MAX_BRIGHTSPACE_COURSES);
    const courseIdsList = Array.from(courses.keys());
    const [detectedGradeScale] = await Promise.all([
      detectBrightspaceGradeScale(ctx.fetchFn, activeLeVer, courseIdsList, ctx.signal).catch(() => null),
      Promise.all(courseEntries.map(async ([cid, meta]) => {
      if (ctx.signal?.aborted) return;
      const encId = encodeURIComponent(cid);

      const [dropboxRes, gradesRes, newsRes] = await Promise.all([
        fetchAdapterJson(ctx.fetchFn, `/d2l/api/le/${activeLeVer}/${encId}/dropbox/folders/`, { signal: ctx.signal }),
        fetchAdapterJson(ctx.fetchFn, `/d2l/api/le/${activeLeVer}/${encId}/grades/values/myGradeValues/`, { signal: ctx.signal }),
        fetchAdapterJson(ctx.fetchFn, `/d2l/api/le/${activeLeVer}/${encId}/news/`, { signal: ctx.signal })
      ]);

      if (dropboxRes.ok && Array.isArray(dropboxRes.data)) {
        for (const f of dropboxRes.data) {
          if (!f || typeof f !== 'object') continue;
          const title = String(f.Name || '').trim();
          const dueDate = normalizeLearnedDate(f.DueDate);
          if (!title || !dueDate) continue;
          const key = `${cid}:${title.toLowerCase()}:${dueDate.slice(0, 10)}`;
          if (seenTaskKeys.has(key)) continue;
          seenTaskKeys.add(key);
          const type = inferRecipeTaskType(title);
          directTasks.push({
            id: `d2l_db_${cid}_${String(f.Id ?? title)}`,
            courseCode: meta.code,
            courseName: meta.name,
            title,
            description: stripHtmlText(f.CustomInstructions?.Html || f.CustomInstructions?.Text),
            dueDate,
            hasSpecificTime: /T\d{2}:\d{2}/.test(dueDate) && !dueDate.endsWith('T00:00:00.000Z'),
            type,
            priority: type === 'exam' || type === 'quiz' ? 'high' : 'medium',
            status: 'pending',
            sourceSnippet: 'Brightspace Assignments',
            confidence: 0.96,
            extractedBy: 'local',
            createdAt: scanNow,
            updatedAt: scanNow
          });
        }
      }

      if (gradesRes.ok && Array.isArray(gradesRes.data)) {
        sources.gradebook.ok++;
        for (const g of gradesRes.data) {
          if (!g || typeof g !== 'object') continue;
          const title = String(g.GradeObjectName || '').trim();
          if (!title) continue;
          const parsed = parseScoreAndMax(
            typeof g.PointsNumerator === 'number' ? g.PointsNumerator : g.DisplayedGrade,
            g.PointsDenominator
          );
          if (typeof parsed.score !== 'number') {
            skippedGrades.push(`${meta.name}: ${title}`);
            continue;
          }
          const gradedAt = normalizeLearnedDate(g.LastModified) || undefined;
          submissionUpdates.push({
            courseCode: meta.code,
            courseName: meta.name,
            title,
            submissionStatus: 'graded',
            score: parsed.score,
            maxScore: parsed.maxScore,
            scoreDisplay: parsed.scoreDisplay,
            sourceId: `d2l_gb_${cid}_${String(g.GradeObjectIdentifier ?? title)}`,
            gradedAt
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
        }
      } else {
        sources.gradebook.failed++;
        sources.gradebook.failedCourseIds.push(cid);
      }

      if (newsRes.ok && Array.isArray(newsRes.data)) {
        sources.announcements.ok++;
        for (const n of newsRes.data) {
          if (!n || typeof n !== 'object') continue;
          const title = String(n.Title || '').trim();
          const rawHtml = String(n.Body?.Html || n.Body?.Text || '').trim();
          const contentText = stripHtmlText(rawHtml);
          if (!title && !contentText) continue;
          courseAnnouncements.push({
            id: `d2l_news_${cid}_${String(n.Id ?? title)}`,
            courseCode: meta.code,
            courseName: meta.name,
            title: title || `${meta.name} Announcement`,
            postedAt: normalizeLearnedDate(n.StartDate || n.CreatedDate) || scanNow,
            contentText,
            contentHtml: rawHtml || title,
            sourceUrl: ctx.origin,
            scannedAt: scanNow
          });
        }
      } else {
        sources.announcements.failed++;
        sources.announcements.failedCourseIds.push(cid);
      }
    }))]);

    return {
      lmsId: 'brightspace',
      lmsName: 'Brightspace',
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
