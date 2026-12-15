import { resolveLmsAdapterWithDefault } from '../adapters/registry';
import {
  buildCourseMeta,
  fetchAdapterJson,
  fetchAdapterText,
  fetchPaginatedAdapterJson,
  stripHtmlText
} from '../adapters/adapterUtils';
import { inferRecipeTaskType } from '../adapters/recipeRunner';
import { analyzeCourseDocument, type CourseDraft } from '../core/courseDocument';
import { extractCoursesWithAi } from '../engine/aiCourseImport';
import type { CustomSyllabusComponent } from '../types';
import {
  discoverAndExtractBlackboardSyllabi,
  type DiscoverSyllabiOptions,
  type SyllabusScanResult
} from './syllabusScanner';
import { isOrientationOrSandboxCourse, type CourseMeta } from './blackboardApi';

function draftKey(draft: CourseDraft): string {
  const code = String(draft.courseCode || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (code) return `c:${code}`;
  return `n:${String(draft.courseName || '').toLowerCase().replace(/[^a-z0-9]/g, '')}`;
}

function finalizeDraft(base: CourseDraft, meta: CourseMeta): CourseDraft {
  return {
    ...base,
    courseCode: base.courseCode || meta.code || '',
    courseName: base.courseName || meta.name || meta.code || ''
  };
}

async function extractTextDraft(
  meta: CourseMeta,
  rawText: string,
  options: DiscoverSyllabiOptions
): Promise<CourseDraft | null> {
  const clean = String(rawText || '').trim();
  if (clean.length < 30) return null;
  const aiInput = `${meta.code ? `Course Code: ${meta.code}\n` : ''}${meta.name ? `Course Name: ${meta.name}\n` : ''}\n${clean}`.trim();
  const aiExtract = options.extractWithAi || extractCoursesWithAi;
  let extracted: CourseDraft[] = [];
  if (options.ai) {
    try {
      extracted = await aiExtract(aiInput, options.ai);
    } catch {}
  }
  if (extracted.length === 0 && options.allowLocalFallback !== false) {
    extracted = analyzeCourseDocument(aiInput).courses;
  }
  if (!extracted.length) return null;
  return finalizeDraft(extracted[0], meta);
}

function buildCanvasAssignmentGroupSyllabus(groups: any[]): CustomSyllabusComponent[] {
  if (!Array.isArray(groups)) return [];
  const components: CustomSyllabusComponent[] = [];
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (!g || typeof g !== 'object') continue;
    const weight = Number(g.group_weight);
    const name = String(g.name || '').trim();
    if (!name || !Number.isFinite(weight) || weight <= 0) continue;
    const type = inferRecipeTaskType(name);
    const itemsCount = Array.isArray(g.assignments) ? g.assignments.length : 0;
    const dropLowest = Math.max(0, Number(g.rules?.drop_lowest) || 0);
    const outOf = itemsCount > 0 ? itemsCount : undefined;
    const count = outOf ? Math.max(1, outOf - dropLowest) : undefined;
    components.push({
      id: `canvas_grp_${String(g.id ?? i + 1)}`,
      name: name.slice(0, 50),
      type,
      totalWeight: Math.round(weight * 100) / 100,
      ...(count ? { count } : {}),
      ...(outOf && count && outOf > count ? { outOf } : {}),
      ...(count ? { unitWeight: Math.round((weight / count) * 100) / 100 } : {})
    });
  }
  return components;
}

async function discoverCanvasSyllabi(options: DiscoverSyllabiOptions): Promise<SyllabusScanResult> {
  options.onProgress?.({ phase: 'courses', message: 'Reading Canvas courses, weights & schedules...' });
  const [coursesRes, dashRes] = await Promise.all([
    fetchPaginatedAdapterJson(
      options.fetchFn,
      '/api/v1/courses?enrollment_state=active&include[]=term&include[]=syllabus_body&per_page=100',
      options.origin,
      options.signal,
      3
    ),
    fetchAdapterJson(options.fetchFn, '/api/v1/dashboard/dashboard_cards', { signal: options.signal })
  ]);

  if (!coursesRes.ok) {
    return {
      ok: false,
      skippedReason: coursesRes.expired ? 'no-session' : 'no-courses',
      courses: [],
      scannedCourses: 0,
      matchedFiles: 0,
      failedCourses: 0,
      errors: [coursesRes.expired ? 'Sign in to Canvas first so syllabi can be read.' : coursesRes.error]
    };
  }

  const dashById = new Map<string, any>();
  if (dashRes.ok && Array.isArray(dashRes.data)) {
    for (const d of dashRes.data) {
      if (d?.id !== undefined) dashById.set(String(d.id), d);
    }
  }

  const list = coursesRes.items
    .filter(c => c && typeof c === 'object' && c.access_restricted_by_date !== true)
    .slice(0, options.maxCourses ?? 20);

  const discoveredDrafts: CourseDraft[] = [];
  const seenKeys = new Set<string>();
  const errors: string[] = [];
  let matchedFiles = 0;
  let failedCourses = 0;

  for (let i = 0; i < list.length; i++) {
    if (options.signal?.aborted) break;
    const c = list[i];
    const cid = String(c.id ?? '').trim();
    if (!cid) continue;
    const card = dashById.get(cid);
    const meta = buildCourseMeta(
      String(card?.originalName || c.original_name || card?.longName || c.name || c.course_code || cid),
      String(c.course_code || card?.courseCode || ''),
      [card?.longName, card?.shortName, c.original_name, c.name].filter((v): v is string => typeof v === 'string')
    );
    if (isOrientationOrSandboxCourse(meta.name, meta.code)) continue;

    options.onProgress?.({
      phase: 'extracting',
      message: `Checking ${meta.code || meta.name} (${i + 1}/${list.length})...`,
      current: i + 1,
      total: list.length
    });

    try {
      const encId = encodeURIComponent(cid);
      const [grpRes, pagesRes] = await Promise.all([
        fetchAdapterJson(options.fetchFn, `/api/v1/courses/${encId}/assignment_groups?include[]=assignments&per_page=100`, { signal: options.signal }),
        !c.syllabus_body
          ? fetchAdapterJson(options.fetchFn, `/api/v1/courses/${encId}/pages?per_page=30`, { signal: options.signal })
          : Promise.resolve({ ok: false as const, error: 'skipped' })
      ]);

      const groupSyllabus = grpRes.ok && Array.isArray(grpRes.data)
        ? buildCanvasAssignmentGroupSyllabus(grpRes.data)
        : [];

      let syllabusText = stripHtmlText(c.syllabus_body);
      if (syllabusText.length < 40 && pagesRes.ok && Array.isArray(pagesRes.data)) {
        const page = pagesRes.data.find((p: any) =>
          /\b(?:syllabus|outline|timetable|schedule|module\s*guide|handbook|assessment)\b/i.test(String(p?.title || ''))
        );
        if (page?.url) {
          const pageDetail = await fetchAdapterJson(options.fetchFn, `/api/v1/courses/${encId}/pages/${encodeURIComponent(String(page.url))}`, { signal: options.signal });
          if (pageDetail.ok && pageDetail.data?.body) {
            syllabusText = `${String(pageDetail.data.title || '')}\n${stripHtmlText(pageDetail.data.body)}`;
          }
        }
      }

      const textDraft = syllabusText ? await extractTextDraft(meta, syllabusText, options) : null;
      const mergedSyllabus = groupSyllabus.length > 0 ? groupSyllabus : (textDraft?.syllabus || []);
      const draft: CourseDraft = {
        courseCode: meta.code,
        courseName: meta.name,
        creditHours: textDraft?.creditHours,
        scheduleSlots: textDraft?.scheduleSlots || [],
        syllabus: mergedSyllabus
      };

      if (draft.syllabus.length > 0 || draft.scheduleSlots.length > 0 || draft.creditHours !== undefined) {
        matchedFiles++;
        const k = draftKey(draft);
        if (!seenKeys.has(k)) {
          seenKeys.add(k);
          discoveredDrafts.push(draft);
        }
      }
    } catch (err: any) {
      failedCourses++;
      errors.push(`${meta.name}: ${String(err?.message || err)}`);
    }
  }

  return {
    ok: true,
    courses: discoveredDrafts,
    scannedCourses: list.length,
    matchedFiles,
    failedCourses,
    errors
  };
}

async function discoverMoodleSyllabi(options: DiscoverSyllabiOptions): Promise<SyllabusScanResult> {
  options.onProgress?.({ phase: 'courses', message: 'Reading Moodle course outlines & gradebook weights...' });
  const dashRes = await fetchAdapterText(options.fetchFn, '/my/', { signal: options.signal });
  if (!dashRes.ok) {
    return {
      ok: false,
      skippedReason: dashRes.expired ? 'no-session' : 'no-courses',
      courses: [],
      scannedCourses: 0,
      matchedFiles: 0,
      failedCourses: 0,
      errors: [dashRes.expired ? 'Sign in to Moodle first.' : dashRes.error]
    };
  }

  const sessMatch = dashRes.html.match(/["']sesskey["']\s*:\s*["']([^"']+)["']/);
  const sesskey = sessMatch?.[1] || '';
  const courseEntries: Array<{ cid: string; meta: CourseMeta }> = [];

  if (sesskey) {
    const wsRes = await fetchAdapterJson(
      options.fetchFn,
      `/lib/ajax/service.php?sesskey=${encodeURIComponent(sesskey)}&info=core_course_get_enrolled_courses_by_timeline_classification`,
      {
        method: 'POST',
        signal: options.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([{
          index: 0,
          methodname: 'core_course_get_enrolled_courses_by_timeline_classification',
          args: { offset: 0, limit: 30, classification: 'all', sort: 'fullname' }
        }])
      }
    );
    const list = wsRes.ok && Array.isArray(wsRes.data) ? wsRes.data[0]?.data?.courses : null;
    if (Array.isArray(list)) {
      for (const c of list) {
        const cid = String(c?.id ?? '').trim();
        if (!cid) continue;
        courseEntries.push({ cid, meta: buildCourseMeta(String(c?.fullname || c?.displayname || ''), String(c?.shortname || '')) });
      }
    }
  }

  const drafts: CourseDraft[] = [];
  let matchedFiles = 0;
  let failedCourses = 0;
  const errors: string[] = [];

  for (let i = 0; i < Math.min(courseEntries.length, options.maxCourses ?? 15); i++) {
    if (options.signal?.aborted) break;
    const { cid, meta } = courseEntries[i];
    if (isOrientationOrSandboxCourse(meta.name, meta.code)) continue;
    options.onProgress?.({ phase: 'extracting', message: `Checking ${meta.name} (${i + 1}/${courseEntries.length})...`, current: i + 1, total: courseEntries.length });
    try {
      const encId = encodeURIComponent(cid);
      const [courseHtml, gradeHtml] = await Promise.all([
        fetchAdapterText(options.fetchFn, `/course/view.php?id=${encId}`, { signal: options.signal }),
        fetchAdapterText(options.fetchFn, `/grade/report/user/index.php?id=${encId}`, { signal: options.signal })
      ]);
      const weightComponents: CustomSyllabusComponent[] = [];
      if (gradeHtml.ok && gradeHtml.html.includes('column-weight')) {
        const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
        let rm: RegExpExecArray | null;
        while ((rm = rowRe.exec(gradeHtml.html)) !== null) {
          const row = rm[1];
          if (/course\s+total/i.test(row)) continue;
          const itemCell = row.match(/class=["'][^"']*column-itemname[^"']*["'][^>]*>([\s\S]*?)<\/t[hd]>/i);
          const wtCell = row.match(/class=["'][^"']*column-weight[^"']*["'][^>]*>([\s\S]*?)<\/td>/i);
          if (!itemCell || !wtCell) continue;
          const name = stripHtmlText(itemCell[1]).trim();
          const wtMatch = stripHtmlText(wtCell[1]).replace(/,/g, '.').match(/(\d+(?:\.\d+)?)\s*%/);
          const wt = wtMatch ? Number(wtMatch[1]) : NaN;
          if (name && Number.isFinite(wt) && wt > 0 && wt <= 100) {
            weightComponents.push({
              id: `moodle_wt_${weightComponents.length + 1}`,
              name: name.slice(0, 50),
              type: inferRecipeTaskType(name),
              totalWeight: Math.round(wt * 100) / 100
            });
          }
        }
      }
      const plain = courseHtml.ok ? stripHtmlText(courseHtml.html).slice(0, 6000) : '';
      const draft = plain ? await extractTextDraft(meta, plain, options) : null;
      const mergedSyllabus = weightComponents.length > 0 ? weightComponents : (draft?.syllabus || []);
      const combinedDraft: CourseDraft = {
        courseCode: meta.code,
        courseName: meta.name,
        creditHours: draft?.creditHours,
        scheduleSlots: draft?.scheduleSlots || [],
        syllabus: mergedSyllabus
      };
      if (combinedDraft.syllabus.length > 0 || combinedDraft.scheduleSlots.length > 0 || combinedDraft.creditHours !== undefined) {
        matchedFiles++;
        drafts.push(combinedDraft);
      }
    } catch (err: any) {
      failedCourses++;
      errors.push(`${meta.name}: ${String(err?.message || err)}`);
    }
  }

  return { ok: true, courses: drafts, scannedCourses: courseEntries.length, matchedFiles, failedCourses, errors };
}

async function discoverBrightspaceSyllabi(options: DiscoverSyllabiOptions): Promise<SyllabusScanResult> {
  options.onProgress?.({ phase: 'courses', message: 'Reading Brightspace grade categories & modules...' });
  let enrollRes: Awaited<ReturnType<typeof fetchAdapterJson>> = { ok: false, error: 'not read' };
  for (const ver of ['1.43', '1.40', '1.35']) {
    enrollRes = await fetchAdapterJson(options.fetchFn, `/d2l/api/lp/${ver}/enrollments/myenrollments/`, { signal: options.signal });
    if (enrollRes.ok || enrollRes.expired) break;
  }
  if (!enrollRes.ok) {
    return {
      ok: false,
      skippedReason: enrollRes.expired ? 'no-session' : 'no-courses',
      courses: [],
      scannedCourses: 0,
      matchedFiles: 0,
      failedCourses: 0,
      errors: [enrollRes.expired ? 'Sign in to Brightspace first.' : enrollRes.error]
    };
  }

  const items: any[] = Array.isArray(enrollRes.data?.Items) ? enrollRes.data.Items : (Array.isArray(enrollRes.data) ? enrollRes.data : []);
  const drafts: CourseDraft[] = [];
  let matchedFiles = 0;
  let activeLeVer = '1.70';
  for (const item of items.slice(0, options.maxCourses ?? 20)) {
    const org = item?.OrgUnit;
    if (!org || item?.Access?.IsActive === false) continue;
    if (org.Type?.Code && org.Type.Code !== 'Course Offering') continue;
    const cid = String(org.Id ?? '').trim();
    const meta = buildCourseMeta(String(org.Name || ''), String(org.Code || ''));
    if (!cid || isOrientationOrSandboxCourse(meta.name, meta.code)) continue;
    let catRes: Awaited<ReturnType<typeof fetchAdapterJson>> = { ok: false, error: 'not read' };
    for (const ver of [activeLeVer, '1.60', '1.50'].filter((v, i, a) => a.indexOf(v) === i)) {
      catRes = await fetchAdapterJson(options.fetchFn, `/d2l/api/le/${ver}/${encodeURIComponent(cid)}/grades/categories/`, { signal: options.signal });
      if (catRes.ok || catRes.expired) { activeLeVer = ver; break; }
    }
    const cats: any[] = catRes.ok && Array.isArray(catRes.data) ? catRes.data : [];
    const syllabus: CustomSyllabusComponent[] = cats
      .filter(c => Number(c?.Weight) > 0 && c?.Name)
      .map((c, idx) => ({
        id: `d2l_cat_${String(c.Id ?? idx + 1)}`,
        name: String(c.Name).trim().slice(0, 50),
        type: inferRecipeTaskType(String(c.Name)),
        totalWeight: Math.round(Number(c.Weight) * 100) / 100
      }));
    if (syllabus.length > 0) {
      matchedFiles++;
      drafts.push({ courseCode: meta.code, courseName: meta.name, scheduleSlots: [], syllabus });
    }
  }
  return { ok: true, courses: drafts, scannedCourses: items.length, matchedFiles, failedCourses: 0, errors: [] };
}

/**
 * Discovers course syllabi, grade distributions, and class timings from whichever LMS the
 * student is connected to (Blackboard, Canvas, Moodle, or Brightspace).
 */
export async function discoverAndExtractPortalSyllabi(options: DiscoverSyllabiOptions): Promise<SyllabusScanResult> {
  if (!options.origin) {
    return {
      ok: false,
      skippedReason: 'no-origin',
      courses: [],
      scannedCourses: 0,
      matchedFiles: 0,
      failedCourses: 0,
      errors: ['Open or configure your university LMS portal first.']
    };
  }
  const adapter = resolveLmsAdapterWithDefault(options.origin);
  if (adapter.id === 'canvas') return discoverCanvasSyllabi(options);
  if (adapter.id === 'moodle') return discoverMoodleSyllabi(options);
  if (adapter.id === 'brightspace') return discoverBrightspaceSyllabi(options);
  return discoverAndExtractBlackboardSyllabi(options);
}
