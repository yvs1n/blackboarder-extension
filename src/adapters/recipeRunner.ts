import type { Announcement, DeadlineTask, TaskSubmissionUpdate, TaskType } from '../types';
import type { CourseMeta, ScanSourceOutcomes } from '../scan/blackboardApi';
import type { GradebookReportRow } from '../utils/marks/gradebook';
import { parseCourseDetails } from '../core/courseHelper';
import type { AdapterFetch, AdapterHttpContext, AdapterScanSnapshot, SiteRecipe } from './types';

function normalizeLearnedCourseCode(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const parsed = parseCourseDetails(trimmed);
  if (parsed.code && parsed.code !== 'UOS') return parsed.code;
  const compact = trimmed.replace(/\s+/g, '');
  return /^[A-Za-z0-9_-]{2,20}$/.test(compact) ? compact.toUpperCase() : '';
}

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_COURSE_FANOUT = 30;

/** Safely walks a dot/bracket field path (e.g. `data.items` or `grading[0].score`). */
export function readPathValue(obj: unknown, fieldPath?: string): unknown {
  if (!fieldPath) return obj;
  const trimmed = fieldPath.trim();
  if (!trimmed || trimmed === '$root' || trimmed === '.') return obj;
  if (obj === null || typeof obj !== 'object') return undefined;

  // Fast direct property hit first (handles keys containing dots cleanly)
  if (!Array.isArray(obj) && Object.prototype.hasOwnProperty.call(obj, trimmed) && !BLOCKED_KEYS.has(trimmed)) {
    return (obj as Record<string, unknown>)[trimmed];
  }

  const segments = trimmed
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .map(s => s.trim())
    .filter(Boolean);

  let cur: unknown = obj;
  for (const seg of segments) {
    if (BLOCKED_KEYS.has(seg) || cur === null || cur === undefined || typeof cur !== 'object') {
      return undefined;
    }
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return undefined;
      cur = cur[idx];
    } else {
      const rec = cur as Record<string, unknown>;
      if (!Object.prototype.hasOwnProperty.call(rec, seg)) return undefined;
      cur = rec[seg];
    }
  }
  return cur;
}

export function extractJsonItems(rawJson: unknown, itemsPath?: string): Record<string, unknown>[] {
  const target = itemsPath ? readPathValue(rawJson, itemsPath) : rawJson;
  if (Array.isArray(target)) {
    return target.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x));
  }
  if (!itemsPath && rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson)) {
    for (const v of Object.values(rawJson as Record<string, unknown>)) {
      if (Array.isArray(v) && v.length > 0 && typeof v[0] === 'object' && !Array.isArray(v[0])) {
        return v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x));
      }
    }
  }
  return [];
}

export function interpolateCoursePath(pathTemplate: string, courseId: string): string {
  const replaced = pathTemplate.replace(/\{courseId\}/g, encodeURIComponent(courseId));
  return replaced.startsWith('/') ? replaced : `/${replaced}`;
}

export function normalizeLearnedDate(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 0 && raw < 1e11 ? raw * 1000 : raw;
    const d = new Date(ms);
    return isNaN(d.getTime()) ? '' : d.toISOString();
  }
  const s = String(raw).trim();
  if (!s) return '';
  if (/^\d{10,13}$/.test(s)) {
    const num = Number(s);
    const ms = s.length === 10 ? num * 1000 : num;
    const d = new Date(ms);
    return isNaN(d.getTime()) ? '' : d.toISOString();
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? '' : d.toISOString();
}

export function inferRecipeTaskType(title: string): TaskType {
  const low = (title || '').toLowerCase();
  if (/\b(?:quiz|mcq|short\s*test)\b|كويز/i.test(low)) return 'quiz';
  if (/\b(?:exam|mid[\s_-]*term|final|test)\b|امتحان|اختبار/i.test(low)) return 'exam';
  if (/\b(?:project|capstone|presentation)\b|مشروع/i.test(low)) return 'project';
  if (/\b(?:lab|report|experiment)\b|مختبر|تقرير/i.test(low)) return 'lab';
  return 'assignment';
}

export function parseScoreAndMax(rawScore: unknown, rawMax?: unknown): {
  score?: number;
  maxScore?: number;
  scoreDisplay?: string;
} {
  let maxScore = typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0
    ? rawMax
    : (typeof rawMax === 'string' && /^\s*\d+(?:\.\d+)?\s*$/.test(rawMax) ? parseFloat(rawMax) : undefined);

  if (typeof rawScore === 'number' && Number.isFinite(rawScore)) {
    return {
      score: rawScore,
      ...(maxScore ? { maxScore, scoreDisplay: `${rawScore}/${maxScore}` } : { scoreDisplay: `${rawScore} pts` })
    };
  }
  const text = String(rawScore ?? '').trim();
  if (!text) return {};
  const fracMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:\/|out\s+of)\s*(\d+(?:\.\d+)?)/i);
  if (fracMatch) {
    const sc = parseFloat(fracMatch[1]);
    const mx = maxScore || parseFloat(fracMatch[2]);
    return { score: sc, ...(mx > 0 ? { maxScore: mx, scoreDisplay: `${sc}/${mx}` } : { scoreDisplay: `${sc} pts` }) };
  }
  const pctMatch = text.match(/^(-?\d+(?:\.\d+)?)\s*%$/);
  if (pctMatch) {
    const sc = parseFloat(pctMatch[1]);
    const mx = maxScore || 100;
    return { score: sc, maxScore: mx, scoreDisplay: `${sc}/${mx}` };
  }
  const numMatch = text.match(/^(-?\d+(?:\.\d+)?)$/);
  if (numMatch) {
    const sc = parseFloat(numMatch[1]);
    return {
      score: sc,
      ...(maxScore ? { maxScore, scoreDisplay: `${sc}/${maxScore}` } : { scoreDisplay: `${sc} pts` })
    };
  }
  return {};
}

async function fetchRecipeJson(
  fetchFn: AdapterFetch,
  path: string,
  method: 'GET' | 'POST' = 'GET',
  body?: unknown
): Promise<{ ok: true; data: unknown } | { ok: false; expired?: boolean; error: string }> {
  let res: Response;
  try {
    const init: RequestInit = { method };
    if (method === 'POST' && body !== undefined) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(body);
    }
    res = await fetchFn(path, init);
  } catch (err) {
    if ((err as any)?.name === 'AbortError') throw err;
    return { ok: false, error: `network: ${String((err as any)?.message || err)}` };
  }
  if (res.status === 401 || res.status === 403) {
    return { ok: false, expired: true, error: `HTTP ${res.status}` };
  }
  if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
  const ctype = (res.headers?.get('content-type') || '').toLowerCase();
  if (ctype && !ctype.includes('json')) {
    return { ok: false, expired: true, error: 'sign-in redirect' };
  }
  try {
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, error: 'invalid JSON' };
  }
}

function stableItemId(prefix: string, host: string, rawId: unknown, fallbackSeed: string): string {
  const idPart = String(rawId ?? '').trim();
  const base = idPart || fallbackSeed;
  const clean = base.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
  return `${prefix}_${host}_${clean || 'item'}`;
}

function resolveCourseMeta(
  item: Record<string, unknown>,
  courseIdField: string | undefined,
  courseNameField: string | undefined,
  courses: Map<string, CourseMeta>,
  fallbackCid?: string,
  fallbackMeta?: CourseMeta
): CourseMeta {
  const cid = String(readPathValue(item, courseIdField) ?? fallbackCid ?? '').trim();
  if (cid && courses.has(cid)) return courses.get(cid)!;
  if (fallbackMeta) return fallbackMeta;
  const rawName = String(readPathValue(item, courseNameField) ?? '').trim();
  if (rawName) {
    const parsed = parseCourseDetails(rawName);
    return {
      name: parsed.name !== 'General Course' ? parsed.name : rawName,
      code: parsed.code !== 'UOS' ? parsed.code : normalizeLearnedCourseCode(rawName) || ''
    };
  }
  return { name: 'General Course', code: '' };
}

/** Executes a declarative JSON SiteRecipe against the portal using `ctx.fetchFn`. */
export async function executeRecipeHttp(recipe: SiteRecipe, ctx: AdapterHttpContext): Promise<AdapterScanSnapshot> {
  const sources: ScanSourceOutcomes = {
    session: 'unreachable',
    courses: { ok: false, count: 0, error: 'not configured' },
    stream: { ok: true },
    announcements: { ok: 0, failed: 0, failedCourseIds: [] },
    gradebook: { ok: 0, failed: 0, failedCourseIds: [] }
  };
  const courses = new Map<string, CourseMeta>();
  const discoveredCourses: Array<{ courseName: string; courseCode?: string; color?: string; fromMembership?: boolean }> = [];
  const directTasks: DeadlineTask[] = [];
  const courseAnnouncements: Announcement[] = [];
  const submissionUpdates: TaskSubmissionUpdate[] = [];
  const gradebookReport: GradebookReportRow[] = [];
  const skippedGrades: string[] = [];

  const markSession = (expired?: boolean) => {
    if (expired && sources.session !== 'ok') sources.session = 'expired';
  };

  // 1. Read Courses
  if (recipe.courses && recipe.courses.mode === 'json_api' && recipe.courses.pathTemplate) {
    const res = await fetchRecipeJson(ctx.fetchFn, recipe.courses.pathTemplate, recipe.courses.method, recipe.courses.body);
    if (res.ok) {
      sources.session = 'ok';
      const rows = extractJsonItems(res.data, recipe.courses.itemsPath);
      const map = recipe.courses.map;
      for (const row of rows) {
        const rawId = String(readPathValue(row, map.idField) ?? '').trim();
        const rawName = String(readPathValue(row, map.nameField) ?? '').trim();
        if (!rawId || !rawName) continue;
        const rawCode = map.codeField ? String(readPathValue(row, map.codeField) ?? '').trim() : '';
        const parsed = parseCourseDetails(`${rawCode} ${rawName}`.trim());
        const meta: CourseMeta = {
          name: parsed.name !== 'General Course' ? parsed.name : rawName,
          code: normalizeLearnedCourseCode(rawCode) || (parsed.code !== 'UOS' ? parsed.code : rawCode || rawId)
        };
        courses.set(rawId, meta);
        const colorVal = map.colorField ? String(readPathValue(row, map.colorField) ?? '').trim() : '';
        discoveredCourses.push({
          courseName: meta.name,
          courseCode: meta.code,
          fromMembership: true,
          ...(/^#[0-9a-f]{3,8}$/i.test(colorVal) ? { color: colorVal } : {})
        });
      }
      sources.courses = { ok: true, count: courses.size };
    } else {
      markSession(res.expired);
      sources.courses = { ok: false, count: 0, error: res.error };
      if (res.expired) {
        return {
          lmsId: `recipe:${recipe.host}`,
          lmsName: recipe.name,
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
    }
  }

  const courseEntries = Array.from(courses.entries()).slice(0, MAX_COURSE_FANOUT);
  const scanNow = new Date().toISOString();

  // Helper to fetch either per-course `{courseId}` endpoints or one portal-wide endpoint
  const fetchEndpointSet = async (
    spec: { pathTemplate?: string; method?: 'GET' | 'POST'; body?: unknown; itemsPath?: string } | undefined
  ): Promise<Array<{ courseId?: string; courseMeta?: CourseMeta; ok: boolean; expired?: boolean; rows: Record<string, unknown>[] }>> => {
    if (!spec?.pathTemplate) return [];
    const usesCourseTemplate = spec.pathTemplate.includes('{courseId}');
    const targets = usesCourseTemplate
      ? courseEntries.map(([cid, meta]) => ({ cid, meta, path: interpolateCoursePath(spec.pathTemplate!, cid) }))
      : [{ cid: undefined as string | undefined, meta: undefined as CourseMeta | undefined, path: spec.pathTemplate }];

    return Promise.all(targets.map(async (t) => {
      if (ctx.signal?.aborted) return { courseId: t.cid, courseMeta: t.meta, ok: false, rows: [] };
      const r = await fetchRecipeJson(ctx.fetchFn, t.path, spec.method, spec.body);
      if (!r.ok) {
        markSession(r.expired);
        return { courseId: t.cid, courseMeta: t.meta, ok: false, expired: r.expired, rows: [] };
      }
      sources.session = 'ok';
      return { courseId: t.cid, courseMeta: t.meta, ok: true, rows: extractJsonItems(r.data, spec.itemsPath) };
    }));
  };

  // 2. Deadlines / Assignments / Exams
  if (recipe.deadlines?.mode === 'json_api') {
    const batches = await fetchEndpointSet(recipe.deadlines);
    const map = recipe.deadlines.map;
    let anyOk = false;
    for (const batch of batches) {
      if (!batch.ok) continue;
      anyOk = true;
      for (const row of batch.rows) {
        const title = String(readPathValue(row, map.titleField) ?? '').trim();
        const dueDate = normalizeLearnedDate(readPathValue(row, map.dueDateField));
        if (!title || !dueDate) continue;
        const meta = resolveCourseMeta(row, map.courseIdField, map.courseNameField, courses, batch.courseId, batch.courseMeta);
        const type = inferRecipeTaskType(title);
        const ptsRaw = map.pointsField ? readPathValue(row, map.pointsField) : undefined;
        const ptsNum = typeof ptsRaw === 'number' ? ptsRaw : Number(ptsRaw);
        const rawDesc = map.descriptionField ? String(readPathValue(row, map.descriptionField) ?? '').trim() : '';
        directTasks.push({
          id: stableItemId('rcp_d', recipe.host, readPathValue(row, map.idField), `${meta.code}_${title}_${dueDate.slice(0, 10)}`),
          courseCode: meta.code,
          courseName: meta.name,
          title,
          description: rawDesc,
          dueDate,
          hasSpecificTime: /T\d{2}:\d{2}/.test(dueDate) && !dueDate.endsWith('T00:00:00.000Z'),
          type,
          priority: type === 'exam' || type === 'quiz' ? 'high' : 'medium',
          status: 'pending',
          ...(Number.isFinite(ptsNum) && ptsNum > 0 ? { maxScore: ptsNum } : {}),
          sourceSnippet: `${recipe.name} API`,
          confidence: 0.95,
          extractedBy: 'local',
          createdAt: scanNow,
          updatedAt: scanNow
        });
      }
    }
    sources.stream = batches.length > 0 && !anyOk ? { ok: false, error: 'deadlines unavailable' } : { ok: true };
  }

  // 3. Announcements (parsed cleanly through Courseboarder's bilingual deadline engine)
  if (recipe.announcements?.mode === 'json_api') {
    const batches = await fetchEndpointSet(recipe.announcements);
    const map = recipe.announcements.map;
    for (const batch of batches) {
      if (!batch.ok) {
        sources.announcements.failed++;
        if (batch.courseId) sources.announcements.failedCourseIds.push(batch.courseId);
        continue;
      }
      sources.announcements.ok++;
      for (const row of batch.rows) {
        const title = String(readPathValue(row, map.titleField) ?? '').trim();
        const body = map.bodyField ? String(readPathValue(row, map.bodyField) ?? '').trim() : '';
        if (!title && !body) continue;
        const postedAt = normalizeLearnedDate(readPathValue(row, map.dateField)) || scanNow;
        const meta = resolveCourseMeta(row, map.courseIdField, map.courseNameField, courses, batch.courseId, batch.courseMeta);
        courseAnnouncements.push({
          id: stableItemId('rcp_a', recipe.host, readPathValue(row, map.idField), `${meta.code}_${title}_${postedAt}`),
          courseCode: meta.code,
          courseName: meta.name,
          title: title || `${meta.name} Announcement`,
          contentText: body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
          contentHtml: body || title,
          postedAt,
          sourceUrl: ctx.origin,
          scannedAt: scanNow
        });
      }
    }
  }

  // 4. Grades / Marks
  if (recipe.grades?.mode === 'json_api') {
    const batches = await fetchEndpointSet(recipe.grades);
    const map = recipe.grades.map;
    for (const batch of batches) {
      if (!batch.ok) {
        sources.gradebook.failed++;
        if (batch.courseId) sources.gradebook.failedCourseIds.push(batch.courseId);
        continue;
      }
      sources.gradebook.ok++;
      for (const row of batch.rows) {
        const title = String(readPathValue(row, map.titleField) ?? '').trim();
        if (!title) continue;
        const rawScore = readPathValue(row, map.scoreField);
        const rawMax = map.maxScoreField ? readPathValue(row, map.maxScoreField) : undefined;
        const parsedScore = parseScoreAndMax(rawScore, rawMax);
        const meta = resolveCourseMeta(row, map.courseIdField, map.courseNameField, courses, batch.courseId, batch.courseMeta);
        if (typeof parsedScore.score !== 'number') {
          skippedGrades.push(`${meta.name}: ${title}`);
          continue;
        }
        const sourceKey = stableItemId('gb', recipe.host, readPathValue(row, map.idField), `${meta.code}_${title}`);
        const gradedAt = normalizeLearnedDate(readPathValue(row, map.gradedAtField)) || undefined;
        const dueDate = normalizeLearnedDate(readPathValue(row, map.dueDateField)) || undefined;
        submissionUpdates.push({
          courseCode: meta.code,
          courseName: meta.name,
          title,
          submissionStatus: 'graded',
          score: parsedScore.score,
          maxScore: parsedScore.maxScore,
          scoreDisplay: parsedScore.scoreDisplay,
          sourceId: sourceKey,
          gradedAt,
          dueDate
        });
        gradebookReport.push({
          course: meta.name,
          column: title,
          status: 'graded',
          score: parsedScore.score,
          possible: parsedScore.maxScore,
          gradedAt,
          note: 'graded'
        });
      }
    }
  }

  return {
    lmsId: `recipe:${recipe.host}`,
    lmsName: recipe.name,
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
