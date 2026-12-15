import type { DeadlineTask, TaskSubmissionUpdate } from '../types';
import type { CourseMeta } from '../scan/blackboardApi';
import type { GradebookReportRow } from '../utils/marks/gradebook';
import { decideFallback } from '../scan/scanFallback';
import { inferRecipeTaskType, normalizeLearnedDate, parseScoreAndMax } from './recipeRunner';
import { buildCourseMeta, createDefaultSources, fetchAdapterJson, fetchAdapterText, stripHtmlText } from './adapterUtils';
import { detectMoodleGradeScale } from './gradeSchemeReader';
import type { AdapterHttpContext, AdapterScanSnapshot, LmsAdapter } from './types';

const MOODLE_DOM_SELECTOR =
  'body[id^="page-my-"], body[id^="page-course-"], body[id^="page-mod-"], .block_myoverview, a[href*="/lib/ajax/service.php"], [data-region="course-content"]';

const MAX_MOODLE_GRADE_COURSES = 16;

export function extractMoodleSesskey(html: string): string {
  if (!html) return '';
  const cfgMatch = html.match(/["']sesskey["']\s*:\s*["']([A-Za-z0-9_-]{6,})["']/);
  if (cfgMatch) return cfgMatch[1];
  const inputMatch = html.match(/name=["']sesskey["'][^>]*value=["']([A-Za-z0-9_-]{6,})["']/i);
  if (inputMatch) return inputMatch[1];
  const queryMatch = html.match(/sesskey=([A-Za-z0-9_-]{6,})/);
  return queryMatch ? queryMatch[1] : '';
}

function parseMoodleHtmlCourses(html: string): Array<{ id: string; name: string; code?: string }> {
  const found: Array<{ id: string; name: string; code?: string }> = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href=["'][^"']*\/course\/view\.php\?id=(\d+)[^"']*["'][^>]*>([\s\S]{2,140}?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const id = m[1];
    const text = stripHtmlText(m[2]);
    if (!text || text.length < 3 || /^(?:course|view|enter)$/i.test(text) || seen.has(id)) continue;
    seen.add(id);
    found.push({ id, name: text });
  }
  return found;
}

function extractMoodleRangeMax(rangeText: string): number | undefined {
  const m = rangeText.match(/(?:–|-|to)\s*(\d+(?:\.\d+)?)/i);
  if (!m) return undefined;
  const max = parseFloat(m[1]);
  return Number.isFinite(max) && max > 0 ? max : undefined;
}

export function parseMoodleUserGradeTable(
  html: string,
  meta: CourseMeta,
  courseId: string
): { updates: TaskSubmissionUpdate[]; report: GradebookReportRow[] } {
  const updates: TaskSubmissionUpdate[] = [];
  const report: GradebookReportRow[] = [];
  if (!html || !html.includes('user-grade')) return { updates, report };

  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(html)) !== null) {
    const rowHtml = rowMatch[1];
    if (!rowHtml || /class=["'][^"']*category/i.test(rowMatch[0]) || /course\s+total/i.test(rowHtml)) continue;
    const itemMatch = rowHtml.match(/class=["'][^"']*column-itemname[^"']*["'][^>]*>([\s\S]*?)<\/t[hd]>/i);
    const gradeMatch = rowHtml.match(/class=["'][^"']*column-grade[^"']*["'][^>]*>([\s\S]*?)<\/td>/i);
    const rangeMatch = rowHtml.match(/class=["'][^"']*column-range[^"']*["'][^>]*>([\s\S]*?)<\/td>/i);
    const pctMatch = rowHtml.match(/class=["'][^"']*column-percentage[^"']*["'][^>]*>([\s\S]*?)<\/td>/i);
    if (!itemMatch || !gradeMatch) continue;

    const title = stripHtmlText(itemMatch[1]);
    const gradeStr = stripHtmlText(gradeMatch[1]);
    if (!title || !gradeStr || gradeStr === '-' || /not\s*graded/i.test(gradeStr)) continue;

    const rangeMax = rangeMatch ? extractMoodleRangeMax(stripHtmlText(rangeMatch[1])) : undefined;
    let parsed = parseScoreAndMax(gradeStr.replace(/(\d),(\d)/g, '$1.$2'), rangeMax);
    if (typeof parsed.score !== 'number' && pctMatch) {
      parsed = parseScoreAndMax(stripHtmlText(pctMatch[1]).replace(/(\d),(\d)/g, '$1.$2'), 100);
    }
    if (typeof parsed.score !== 'number') continue;

    updates.push({
      courseCode: meta.code,
      courseName: meta.name,
      title,
      submissionStatus: 'graded',
      score: parsed.score,
      maxScore: parsed.maxScore,
      scoreDisplay: parsed.scoreDisplay,
      sourceId: `moodle_gb_${courseId}_${title.replace(/[^A-Za-z0-9]/g, '_').slice(0, 48)}`
    });
    report.push({
      course: meta.name,
      column: title,
      status: 'graded',
      score: parsed.score,
      possible: parsed.maxScore,
      note: 'graded'
    });
  }
  return { updates, report };
}

export const moodleAdapter: LmsAdapter = {
  id: 'moodle',
  name: 'Moodle',
  supportsBackgroundHttp: true,
  defaultLandingPath: '/my/',

  detect(origin: string, url?: string, doc?: Document): boolean {
    try {
      const parsed = new URL(url || origin);
      const host = parsed.hostname.toLowerCase();
      if (host.startsWith('moodle.') || host.includes('.moodle.') || host.endsWith('.moodlecloud.com')) {
        return true;
      }
      if (/^\/(?:my\/courses\.php|course\/view\.php|mod\/(?:assign|quiz)\/|grade\/report\/(?:user|overview)\/|lib\/ajax\/service\.php)/i.test(parsed.pathname)) {
        return true;
      }
    } catch {}
    if (doc && typeof doc.querySelector === 'function') {
      try {
        if (doc.querySelector(MOODLE_DOM_SELECTOR)) return true;
      } catch {}
    }
    return false;
  },

  async scanHttp(ctx: AdapterHttpContext): Promise<AdapterScanSnapshot> {
    const sources = createDefaultSources();
    const courses = new Map<string, CourseMeta>();
    const discoveredCourses: Array<{ courseName: string; courseCode?: string; color?: string; fromMembership?: boolean }> = [];
    const directTasks: DeadlineTask[] = [];
    const submissionUpdates: TaskSubmissionUpdate[] = [];
    const gradebookReport: GradebookReportRow[] = [];
    const skippedGrades: string[] = [];
    const scanNow = new Date().toISOString();

    let sesskey = '';
    let dashboardHtml = '';
    let userProfile: AdapterScanSnapshot['userProfile'] | undefined;

    if (typeof document !== 'undefined') {
      try {
        sesskey = extractMoodleSesskey(document.documentElement?.innerHTML || '');
      } catch {}
    }

    const dashRes = await fetchAdapterText(ctx.fetchFn, '/my/', { signal: ctx.signal });
    if (!dashRes.ok) {
      if (dashRes.expired) sources.session = 'expired';
      return {
        lmsId: 'moodle',
        lmsName: 'Moodle',
        sources,
        courses,
        courseIds: [],
        discoveredCourses,
        streamAnnouncements: [],
        courseAnnouncements: [],
        directTasks,
        submissionUpdates,
        gradebookReport,
        skippedGrades
      };
    }

    sources.session = 'ok';
    dashboardHtml = dashRes.html;
    if (!sesskey) sesskey = extractMoodleSesskey(dashboardHtml);

    const nameMatch =
      dashboardHtml.match(/["']fullname["']\s*:\s*["']([^"']{2,80})["']/) ||
      dashboardHtml.match(/<span[^>]*class=["'][^"']*usertext[^"']*["'][^>]*>([^<]{2,80})<\/span>/i);
    if (nameMatch) {
      userProfile = { studentName: stripHtmlText(nameMatch[1]) };
    }

    // 1. Enrolled courses via Moodle Web Service AJAX (else HTML link scrape fallback)
    if (sesskey && !ctx.signal?.aborted) {
      const wsCoursesRes = await fetchAdapterJson(
        ctx.fetchFn,
        `/lib/ajax/service.php?sesskey=${encodeURIComponent(sesskey)}&info=core_course_get_enrolled_courses_by_timeline_classification`,
        {
          method: 'POST',
          signal: ctx.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify([{
            index: 0,
            methodname: 'core_course_get_enrolled_courses_by_timeline_classification',
            args: { offset: 0, limit: 50, classification: 'all', sort: 'fullname' }
          }])
        }
      );

      if (wsCoursesRes.ok && Array.isArray(wsCoursesRes.data) && !wsCoursesRes.data[0]?.error) {
        const list = wsCoursesRes.data[0]?.data?.courses;
        if (Array.isArray(list)) {
          for (const c of list) {
            const cid = String(c?.id ?? '').trim();
            const rawName = String(c?.fullname || c?.displayname || '').trim();
            const rawCode = String(c?.shortname || '').trim();
            if (!cid || !rawName) continue;
            const meta = buildCourseMeta(rawName, rawCode);
            courses.set(cid, meta);
            discoveredCourses.push({ courseName: meta.name, courseCode: meta.code, fromMembership: true });
          }
          sources.courses = { ok: true, count: courses.size };
        }
      }
    }

    if (!sources.courses.ok) {
      const htmlCourses = parseMoodleHtmlCourses(dashboardHtml);
      for (const c of htmlCourses) {
        const meta = buildCourseMeta(c.name, c.code);
        courses.set(c.id, meta);
        discoveredCourses.push({ courseName: meta.name, courseCode: meta.code, fromMembership: true });
      }
      sources.courses = { ok: courses.size > 0, count: courses.size };
    }

    // 2. Upcoming action events via Moodle AJAX timeline
    if (sesskey && !ctx.signal?.aborted) {
      const fromUnix = Math.floor(Date.now() / 1000) - 14 * 86400;
      const evRes = await fetchAdapterJson(
        ctx.fetchFn,
        `/lib/ajax/service.php?sesskey=${encodeURIComponent(sesskey)}&info=core_calendar_get_action_events_by_timesort`,
        {
          method: 'POST',
          signal: ctx.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify([{
            index: 0,
            methodname: 'core_calendar_get_action_events_by_timesort',
            args: { limitnum: 50, timesortfrom: fromUnix }
          }])
        }
      );

      if (evRes.ok && Array.isArray(evRes.data) && !evRes.data[0]?.error) {
        const events = evRes.data[0]?.data?.events;
        if (Array.isArray(events)) {
          for (const ev of events) {
            if (!ev || typeof ev !== 'object') continue;
            const title = String(ev.name || ev.activityname || '').trim();
            const dueDate = normalizeLearnedDate(ev.timesort ?? ev.timestart);
            if (!title || !dueDate) continue;
            const cid = String(ev.course?.id ?? '').trim();
            const meta = (cid && courses.get(cid))
              || buildCourseMeta(String(ev.course?.fullname || ''), String(ev.course?.shortname || ''));
            const type = inferRecipeTaskType(`${title} ${ev.modulename || ''}`);
            directTasks.push({
              id: `moodle_ev_${cid || 'gen'}_${String(ev.id ?? title)}`,
              courseCode: meta.code,
              courseName: meta.name,
              title,
              description: stripHtmlText(ev.description),
              dueDate,
              hasSpecificTime: true,
              type,
              priority: type === 'exam' || type === 'quiz' ? 'high' : 'medium',
              status: 'pending',
              sourceSnippet: 'Moodle Calendar',
              confidence: 0.96,
              extractedBy: 'local',
              createdAt: scanNow,
              updatedAt: scanNow
            });
          }
          sources.stream = { ok: true };
        }
      }
    }

    // 3. Per-course HTML grade report extraction + optional grading letter scheme
    const courseEntries = Array.from(courses.entries()).slice(0, MAX_MOODLE_GRADE_COURSES);
    const courseIdsList = Array.from(courses.keys());
    let detectedGradeScale = null;
    if (courseEntries.length > 0 && !ctx.signal?.aborted) {
      [detectedGradeScale] = await Promise.all([
        detectMoodleGradeScale(ctx.fetchFn, courseIdsList, ctx.signal).catch(() => null),
        Promise.all(courseEntries.map(async ([cid, meta]) => {
          if (ctx.signal?.aborted) return;
          const gRes = await fetchAdapterText(ctx.fetchFn, `/grade/report/user/index.php?id=${encodeURIComponent(cid)}`, { signal: ctx.signal });
          if (!gRes.ok) {
            sources.gradebook.failed++;
            sources.gradebook.failedCourseIds.push(cid);
            return;
          }
          sources.gradebook.ok++;
          const parsed = parseMoodleUserGradeTable(gRes.html, meta, cid);
          submissionUpdates.push(...parsed.updates);
          gradebookReport.push(...parsed.report);
        }))
      ]);
    }

    return {
      lmsId: 'moodle',
      lmsName: 'Moodle',
      userProfile,
      sources,
      courses,
      courseIds: courseIdsList,
      discoveredCourses,
      ...(detectedGradeScale ? { detectedGradeScale } : {}),
      streamAnnouncements: [],
      courseAnnouncements: [],
      directTasks,
      submissionUpdates,
      gradebookReport,
      skippedGrades
    };
  },

  decideFallback
};
