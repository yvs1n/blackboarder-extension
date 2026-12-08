import { Announcement, DeadlineTask, TaskSubmissionUpdate } from '../types';
import { parseCourseDetails, sanitizeDoctorAnnouncementText } from '../core/courseHelper';
import { parseUltraStreamEntries } from '../utils/tasks/streamParser';
import { gradebookToUpdates, gradebookReport, GradebookColumn, GradebookGrade, GradebookReportRow } from '../utils/marks/gradebook';
import { isSessionExpiredResponse } from '../utils/extension/sessionStatus';

/**
 * The Blackboard REST calls both scanners make. Each one takes the fetch to use: the service
 * worker sends absolute URLs on the university origin with credentials, the Blackboard tab uses
 * bbFetch (Rule 1). Every call says whether it worked instead of swallowing the failure, so a
 * scan that read nothing never reports "up to date".
 */

export type BbFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface ApiFailure {
  ok: false;
  status?: number;
  error: string;
}

export type ApiResult<T> = ({ ok: true } & T) | ApiFailure;

export interface CourseMeta {
  name: string;
  code: string;
}

export type SessionState = 'ok' | 'expired' | 'unreachable';

/** What each part of the HTTP read did, for the scan message and the fallback decision. */
export interface ScanSourceOutcomes {
  session: SessionState;
  courses: { ok: boolean; count: number; status?: number; error?: string };
  stream: { ok: boolean; status?: number; error?: string };
  announcements: { ok: number; failed: number; failedCourseIds: string[] };
  gradebook: { ok: number; failed: number; failedCourseIds: string[] };
}

export const ULTRA_STREAM_PATH = '/learn/api/v1/streams/ultra';
export const ULTRA_STREAM_BODY = JSON.stringify({ providers: {}, forOverview: false, retrieveOnly: true, flushCache: false });
const MAX_EXTRA_PAGES = 10;

export function isOrientationOrSandboxCourse(name?: string, externalId?: string): boolean {
  const n = String(name || '');
  const ext = String(externalId || '');
  return /orientation|sandbox|mock[_\s-]*exam/i.test(ext) ||
    /orientation|library\s+essentials|your\s+complete\s+student\s+guide|توجيه|تهيئة/i.test(n);
}

export function extractCodeFromExternalId(externalId?: string): string {
  const s = String(externalId || '').trim();
  const m = s.match(/^(\d{4})\s*(\d{3})(?:[_\s-]|$)/) || s.match(/^([A-Za-z]{2,6}[-\s_]?\d{3,5}[A-Za-z]?)(?:[_\s-]|$)/);
  if (!m) return '';
  return m[2] ? `${m[1]} ${m[2]}` : m[1].replace(/[\s_-]+/g, '').toUpperCase();
}

/** Announcement HTML to text without a DOM (the service worker has none, and the tab never parses Blackboard HTML into its page). */
export function stripHtmlToText(html: string): string {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|li|div|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&ndash;|&mdash;|&minus;/gi, '-')
    .replace(/&hellip;/gi, '...')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]*\n+[ \t]*/g, '\n')
    .trim();
}

/** Course name and code from Blackboard's name and external id (for example "1440133_21_2610"). */
export function courseMetaFromBlackboard(rawName: string, externalId?: string): CourseMeta {
  const name = String(rawName || '').trim();
  const extCode = extractCodeFromExternalId(externalId);
  const parsed = parseCourseDetails(`${extCode} ${name}`.trim());
  return {
    name: parsed.name !== 'General Course' ? parsed.name : name,
    code: extCode || (parsed.code !== 'UOS' ? parsed.code : '')
  };
}

const failure = (error: string, status?: number): ApiFailure => (status === undefined ? { ok: false, error } : { ok: false, status, error });

/** One JSON request. A refused request, a sign-in page instead of JSON, or a network error is a failure. */
export async function readJson(fetchFn: BbFetch, path: string, init?: RequestInit): Promise<ApiResult<{ data: any }>> {
  let res: Response;
  try {
    res = await fetchFn(path, init);
  } catch (err) {
    if ((err as any)?.name === 'AbortError') throw err;
    return failure(`network: ${String((err as any)?.message || err)}`);
  }
  if (!res.ok) return failure(`HTTP ${res.status}`, res.status);
  const type = (res.headers?.get('content-type') || '').toLowerCase();
  if (type && !type.includes('json')) return failure('not JSON', res.status);
  try {
    return { ok: true, data: await res.json() };
  } catch {
    return failure('not JSON', res.status);
  }
}

/** Every page of a list (Blackboard pages long lists through paging.nextPage). Only a refused first page is a failure. */
export async function fetchAllPages(fetchFn: BbFetch, path: string, maxExtraPages: number = MAX_EXTRA_PAGES): Promise<ApiResult<{ results: any[] }>> {
  const first = await readJson(fetchFn, path);
  if (!first.ok) return first;
  if (!Array.isArray(first.data?.results)) return failure('no results list');
  const results = [...first.data.results];
  let next: string | undefined = first.data?.paging?.nextPage;
  for (let page = 0; next && page < maxExtraPages; page++) {
    const more = await readJson(fetchFn, next);
    if (!more.ok || !Array.isArray(more.data?.results)) break;
    results.push(...more.data.results);
    next = more.data?.paging?.nextPage;
  }
  return { ok: true, results };
}

export function isGenericPlaceholderName(name: string): boolean {
  const lower = (name || '').trim().toLowerCase();
  return !lower || lower === 'student' || lower === 'user' || lower === 'طالب' || lower === 'مستخدم' || lower === 'unknown' || lower === 'student name' || lower === 'اسم الطالب';
}

/** Extracts a human-readable student full name from any Blackboard user object. */
export function extractUserName(obj: any): string | undefined {
  if (!obj || typeof obj !== 'object') return undefined;

  // 1. Direct formatted name properties
  for (const prop of ['displayName', 'formattedName', 'fullName', 'display_name']) {
    if (typeof obj[prop] === 'string' && obj[prop].trim()) {
      const val = obj[prop].trim();
      if (!isGenericPlaceholderName(val)) return val;
    }
  }

  // 2. obj.name (string or structured object)
  const n = obj.name;
  if (typeof n === 'string' && n.trim()) {
    const val = n.trim();
    if (!isGenericPlaceholderName(val)) return val;
  } else if (n && typeof n === 'object') {
    if (typeof n.display === 'string' && n.display.trim()) {
      const val = n.display.trim();
      if (!isGenericPlaceholderName(val)) return val;
    }
    const parts = [n.given, n.middle, n.family]
      .filter(p => typeof p === 'string' && p.trim())
      .map(p => p.trim());
    if (parts.length > 0) {
      const val = parts.join(' ');
      if (!isGenericPlaceholderName(val)) return val;
    }
  }

  // 3. Root given/family properties
  const given = obj.givenName || obj.firstName;
  const family = obj.familyName || obj.lastName;
  if (given || family) {
    const parts = [given, obj.middleName, family]
      .filter(p => typeof p === 'string' && p.trim())
      .map(p => p.trim());
    if (parts.length > 0) {
      const val = parts.join(' ');
      if (!isGenericPlaceholderName(val)) return val;
    }
  }

  // 4. Nested user or actor object
  if (obj.user && typeof obj.user === 'object') {
    const nested = extractUserName(obj.user);
    if (nested) return nested;
  }
  if (obj.actor && typeof obj.actor === 'object') {
    const nested = extractUserName(obj.actor);
    if (nested) return nested;
  }
  return undefined;
}

export interface SessionInfo {
  state: SessionState;
  userId: string;
  studentName?: string;
  studentId?: string;
  studentEmail?: string;
  status?: number;
  error?: string;
}

/** users/me: ok with the user id and student info, expired (signed out), or unreachable (network error or an answer that is neither). */
export async function fetchSession(fetchFn: BbFetch): Promise<SessionInfo> {
  let res: Response;
  try {
    res = await fetchFn('/learn/api/v1/users/me');
  } catch (err) {
    if ((err as any)?.name === 'AbortError') throw err;
    return { state: 'unreachable', userId: '', error: `network: ${String((err as any)?.message || err)}` };
  }
  if (isSessionExpiredResponse(res.status, res.headers?.get('content-type') ?? null)) {
    return { state: 'expired', userId: '', status: res.status };
  }
  if (!res.ok) return { state: 'unreachable', userId: '', status: res.status, error: `HTTP ${res.status}` };
  try {
    const data = await res.json();
    const id = data?.id;
    if (typeof id === 'string' && id) {
      let studentName: string | undefined = extractUserName(data);
      let studentId: string | undefined;
      let studentEmail: string | undefined;

      const extractIdentifiers = (obj: any) => {
        if (!obj || typeof obj !== 'object') return;
        if (!studentId) {
          if (typeof obj.studentId === 'string' && obj.studentId.trim()) {
            studentId = obj.studentId.trim();
          } else if (typeof obj.userName === 'string' && obj.userName.trim()) {
            studentId = obj.userName.trim();
          } else if (typeof obj.externalId === 'string' && obj.externalId.trim()) {
            studentId = obj.externalId.trim();
          }
        }
        if (!studentEmail) {
          if (obj.contact && typeof obj.contact.email === 'string' && obj.contact.email.trim()) {
            studentEmail = obj.contact.email.trim();
          } else if (typeof obj.email === 'string' && obj.email.trim()) {
            studentEmail = obj.email.trim();
          }
        }
      };

      extractIdentifiers(data);

      // If student name wasn't in /learn/api/v1/users/me, query the public REST API endpoints
      if (!studentName) {
        for (const path of [
          '/learn/api/public/v1/users/me',
          `/learn/api/public/v1/users/${encodeURIComponent(id)}`,
          `/learn/api/v1/users/${encodeURIComponent(id)}`
        ]) {
          try {
            const pubRes = await fetchFn(path);
            if (pubRes.ok) {
              const pubData = await pubRes.json().catch(() => null);
              if (pubData) {
                studentName = extractUserName(pubData);
                extractIdentifiers(pubData);
                if (studentName) break;
              }
            }
          } catch (e) {
            if ((e as any)?.name === 'AbortError') throw e;
          }
        }
      }

      return { state: 'ok', userId: id, studentName, studentId, studentEmail, status: res.status };
    }
  } catch {}
  return { state: 'unreachable', userId: '', status: res.status, error: 'no user id' };
}

/** The courses the student is enrolled in, every page of them. Orientation and sandbox courses are left out. */
export async function fetchEnrolledCourses(fetchFn: BbFetch): Promise<ApiResult<{ courses: Map<string, CourseMeta>; skipped: Set<string> }>> {
  const list = await fetchAllPages(fetchFn, '/learn/api/public/v1/users/me/courses?expand=course');
  if (!list.ok) return list;
  const courses = new Map<string, CourseMeta>();
  const skipped = new Set<string>();
  for (const item of list.results) {
    const cid = item?.courseId;
    if (typeof cid !== 'string' || !cid.startsWith('_')) continue;
    const rawName = typeof item.course?.name === 'string' ? item.course.name.trim() : '';
    const extId = String(item.course?.courseId || item.course?.externalId || '');
    if (isOrientationOrSandboxCourse(rawName, extId)) {
      skipped.add(cid);
      courses.delete(cid);
      continue;
    }
    courses.set(cid, courseMetaFromBlackboard(rawName, extId));
  }
  return { ok: true, courses, skipped };
}

/** One course's announcements with their full bodies: the public API first, then the internal one Ultra uses (the public one can refuse students). */
export async function fetchCourseAnnouncements(
  fetchFn: BbFetch,
  courseId: string,
  meta: CourseMeta | undefined,
  origin: string
): Promise<ApiResult<{ announcements: Announcement[] }>> {
  if (isOrientationOrSandboxCourse(meta?.name, meta?.code)) {
    return { ok: true, announcements: [] };
  }
  let last: ApiFailure = failure('not read');
  for (const base of ['/learn/api/public/v1', '/learn/api/v1']) {
    const res = await fetchAllPages(fetchFn, `${base}/courses/${encodeURIComponent(courseId)}/announcements`);
    if (!res.ok) {
      last = res;
      continue;
    }
    const code = meta?.code && meta.code !== 'UOS' ? meta.code : '';
    const name = meta?.name && meta.name.toLowerCase() !== 'uos' ? meta.name : 'General Course';
    const scannedAt = new Date().toISOString();
    const announcements = res.results.map((item: any, idx: number): Announcement => {
      // Public API: body is an HTML string. Internal API: { displayText, rawText }.
      const annTitle = String(item?.title || item?.subject || '').trim();
      const bodyHtml = typeof item?.body === 'string'
        ? item.body
        : (item?.body?.displayText || item?.body?.rawText || item?.body?.text || '');
      const cleanBody = sanitizeDoctorAnnouncementText(stripHtmlToText(bodyHtml), name, code, annTitle);
      const text = cleanBody.length > 5
        ? cleanBody
        : ([annTitle, cleanBody].filter(Boolean).join('\n').trim());
      return {
        id: `ann_api_${item?.id || idx}`,
        courseCode: code,
        courseName: name,
        title: annTitle || `Announcement ${idx + 1}`,
        postedAt: item?.created || item?.availability?.duration?.start || item?.modified || scannedAt,
        contentText: text,
        contentHtml: bodyHtml,
        sourceUrl: `${origin.replace(/\/+$/, '')}/ultra/courses/${courseId}/outline`,
        scannedAt
      };
    }).filter((a: Announcement) => Boolean(a.contentText && a.contentText.length > 5) || Boolean(a.title && a.title.length > 3));
    return { ok: true, announcements };
  }
  return last;
}

/** Adds the course names the stream response carries for ids the enrolment list did not give. */
function addStreamCourses(payload: any, courses: Map<string, CourseMeta>): Map<string, CourseMeta> {
  const extra = payload?.sv_extras?.sx_courses;
  if (!Array.isArray(extra)) return courses;
  const out = new Map(courses);
  for (const c of extra) {
    const cid = c?.id;
    if (typeof cid !== 'string' || !cid.startsWith('_') || out.has(cid)) continue;
    const name = typeof c.name === 'string' ? c.name : '';
    if (!name || isOrientationOrSandboxCourse(name, c.courseId)) continue;
    out.set(cid, courseMetaFromBlackboard(name, c.courseId));
  }
  return out;
}

/** The Ultra activity stream: due dates, announcements, submissions and grade cards. */
export async function fetchUltraStream(
  fetchFn: BbFetch,
  courses: Map<string, CourseMeta>,
  origin: string
): Promise<ApiResult<{ directTasks: DeadlineTask[]; announcements: Announcement[]; submissionUpdates: TaskSubmissionUpdate[]; users?: Map<string, string> }>> {
  const res = await readJson(fetchFn, ULTRA_STREAM_PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: ULTRA_STREAM_BODY
  });
  if (!res.ok) return res;
  const users = new Map<string, string>();
  if (Array.isArray(res.data?.sv_extras?.sx_users)) {
    for (const u of res.data.sv_extras.sx_users) {
      if (typeof u?.id === 'string' && u.id) {
        const name = extractUserName(u);
        if (name) users.set(u.id, name);
      }
    }
  }
  return { ok: true, users, ...parseUltraStreamEntries(res.data, addStreamCourses(res.data, courses), origin) };
}

async function fetchCourseGradebookV2Fallback(
  fetchFn: BbFetch,
  cid: string,
  userId: string
): Promise<{ cols: GradebookColumn[]; grades: GradebookGrade[] } | null> {
  const colsRes = await fetchAllPages(fetchFn, `/learn/api/public/v2/courses/${cid}/gradebook/columns?limit=200`);
  if (!colsRes.ok || !colsRes.results.length) return null;
  const cols: GradebookColumn[] = colsRes.results.map((c: any) => ({
    id: String(c.id || ''),
    columnName: c.name || c.columnName || c.effectiveColumnName || '',
    possible: typeof c.score?.possible === 'number' ? c.score.possible : c.possible,
    calculationType: c.grading?.type === 'CALCULATED' ? 'TOTAL' : c.calculationType,
    scoreProviderHandle: c.contentId ? 'resource/x-bb-assessment' : c.scoreProviderHandle,
    visible: c.availability?.available !== 'No' && c.visible !== false,
    gradesReleased: c.grading?.gradesReleased !== false && c.gradesReleased !== false,
    dueDate: c.grading?.due || c.dueDate,
    created: c.created,
    position: typeof c.position === 'number' ? c.position : undefined,
    externalGrade: c.externalGrade
  }));
  const nonCalc = cols.filter(c => c.id && c.visible !== false && (!c.calculationType || c.calculationType === 'NON_CALCULATED') && !(c.scoreProviderHandle || '').includes('attendance'));
  const uid = encodeURIComponent(userId);
  const grades: GradebookGrade[] = [];
  for (let i = 0; i < nonCalc.length && i < 40; i++) {
    const col = nonCalc[i];
    const gRes = await readJson(fetchFn, `/learn/api/public/v2/courses/${cid}/gradebook/columns/${encodeURIComponent(col.id)}/users/${uid}`);
    if (gRes.ok && gRes.data && typeof gRes.data === 'object') {
      const g = gRes.data as any;
      grades.push({
        columnId: col.id,
        status: g.status,
        pointsPossible: col.possible,
        effectiveScore: typeof g.score === 'number' ? g.score : g.effectiveScore,
        displayGrade: g.displayGrade || (typeof g.text === 'string' || typeof g.score === 'number' ? { score: g.score, text: g.text } : null),
        isExempt: Boolean(g.exempt || g.isExempt),
        gradedDate: g.modified || g.gradedDate || g.created
      });
    }
  }
  return { cols, grades };
}

/**
 * Reads the student's marks from one course gradebook, the same requests Ultra's Grades page
 * makes: columns (names, max points) and the student's grades.
 */
export async function fetchCourseGradebook(
  fetchFn: BbFetch,
  courseId: string,
  userId: string,
  meta: CourseMeta | undefined,
  skippedGrades: string[]
): Promise<ApiResult<{ updates: TaskSubmissionUpdate[]; report: GradebookReportRow[] }>> {
  if (isOrientationOrSandboxCourse(meta?.name, meta?.code)) {
    return { ok: true, updates: [], report: [] };
  }
  const cid = encodeURIComponent(courseId);
  const [cols, gradesRes] = await Promise.all([
    fetchAllPages(fetchFn, `/learn/api/v1/courses/${cid}/gradebook/columns?includeInvisible=false&limit=200`),
    fetchAllPages(fetchFn, `/learn/api/v1/courses/${cid}/gradebook/grades?limit=200&userId=${encodeURIComponent(userId)}`)
  ]);
  const label = meta?.name || courseId;
  let colResults: GradebookColumn[] = cols.ok ? cols.results : [];
  let gradeResults: GradebookGrade[] = gradesRes.ok ? gradesRes.results : [];

  // Fallback 1: if v1 grades returned empty/failed while columns exist, try v1 grades without userId query
  if ((!gradesRes.ok || gradeResults.length === 0) && (!cols.ok || colResults.length > 0)) {
    const noUserGrades = await fetchAllPages(fetchFn, `/learn/api/v1/courses/${cid}/gradebook/grades?limit=200`);
    if (noUserGrades.ok && noUserGrades.results.length > gradeResults.length) {
      gradeResults = noUserGrades.results;
    }
  }

  // Fallback 2: if v1 columns or grades failed or returned empty, try Blackboard public REST v2 gradebook endpoints
  if (!cols.ok || (!gradesRes.ok && gradeResults.length === 0) || (colResults.length === 0 && gradeResults.length === 0)) {
    const v2 = await fetchCourseGradebookV2Fallback(fetchFn, cid, userId);
    if (v2 && v2.cols.length > 0 && (v2.grades.length > 0 || colResults.length === 0)) {
      if (colResults.length === 0) colResults = v2.cols;
      if (gradeResults.length === 0) gradeResults = v2.grades;
    }
  }

  if (!cols.ok && colResults.length === 0) {
    const bad = !cols.ok ? cols : (gradesRes as ApiFailure);
    return { ...bad, error: `gradebook not readable (${bad.error})` };
  }
  if (!gradesRes.ok && gradeResults.length === 0) {
    const bad = gradesRes as ApiFailure;
    return { ...bad, error: `gradebook not readable (${bad.error})` };
  }

  const updates = gradebookToUpdates(colResults, gradeResults, {
    courseName: meta?.name && meta.name !== 'General Course' ? meta.name : undefined,
    courseCode: meta?.code || ''
  }, skippedGrades);
  return { ok: true, updates, report: gradebookReport(colResults, gradeResults, label) };
}

/**
 * The courses to read: the enrolment list, plus course ids the page links to (their link text
 * names a course the list did not name). Orientation and sandbox courses are left out.
 */
export function mergeCourseMaps(
  enrolled: ApiResult<{ courses: Map<string, CourseMeta>; skipped: Set<string> }> | null,
  pageCourses?: Map<string, CourseMeta>,
  pageSkipped?: Set<string>
): Map<string, CourseMeta> {
  const courses = new Map<string, CourseMeta>();
  const skipped = new Set<string>(pageSkipped || []);
  if (enrolled?.ok) {
    enrolled.courses.forEach((meta, cid) => {
      if (isOrientationOrSandboxCourse(meta.name, meta.code)) {
        skipped.add(cid);
        return;
      }
      courses.set(cid, meta);
    });
    enrolled.skipped.forEach(cid => skipped.add(cid));
  }
  pageCourses?.forEach((meta, cid) => {
    if (isOrientationOrSandboxCourse(meta.name, meta.code)) {
      skipped.add(cid);
      return;
    }
    const known = courses.get(cid);
    if (!known) courses.set(cid, meta);
    else if (!known.name && meta.name) courses.set(cid, { name: meta.name, code: known.code || meta.code });
  });
  skipped.forEach(cid => courses.delete(cid));
  return courses;
}

export interface BlackboardApiRead {
  userId: string;
  userProfile?: {
    studentName?: string;
    studentId?: string;
    studentEmail?: string;
  };
  sources: ScanSourceOutcomes;
  /** Course id to name and code: the enrolment list, then names found on the page. */
  courses: Map<string, CourseMeta>;
  courseIds: string[];
  stream: { directTasks: DeadlineTask[]; announcements: Announcement[]; submissionUpdates: TaskSubmissionUpdate[] };
  courseAnnouncements: Announcement[];
  gradebookUpdates: TaskSubmissionUpdate[];
  gradebookReport: GradebookReportRow[];
  skippedGrades: string[];
}

export interface ReadBlackboardOptions {
  origin: string;
  /** Course ids and names found on the page (tab scanner only). Enrolment names win. */
  pageCourses?: Map<string, CourseMeta>;
  /** Course ids the page showed as orientation or sandbox courses. */
  pageSkipped?: Set<string>;
  /** An enrolment read already started by the caller, so it is not made twice. */
  enrolled?: Promise<ApiResult<{ courses: Map<string, CourseMeta>; skipped: Set<string> }>>;
  signal?: AbortSignal;
}

/**
 * Reads everything the scan needs over HTTP: the session, the course list, the stream, each
 * course's announcements and gradebook. Signed out or unreachable stops after users/me.
 */
export async function readBlackboardApi(fetchFn: BbFetch, options: ReadBlackboardOptions): Promise<BlackboardApiRead> {
  const sources: ScanSourceOutcomes = {
    session: 'unreachable',
    courses: { ok: false, count: 0, error: 'not read' },
    stream: { ok: false, error: 'not read' },
    announcements: { ok: 0, failed: 0, failedCourseIds: [] },
    gradebook: { ok: 0, failed: 0, failedCourseIds: [] }
  };
  const empty: BlackboardApiRead = {
    userId: '',
    sources,
    courses: new Map(),
    courseIds: [],
    stream: { directTasks: [], announcements: [], submissionUpdates: [] },
    courseAnnouncements: [],
    gradebookUpdates: [],
    gradebookReport: [],
    skippedGrades: []
  };

  if (options.signal?.aborted) return empty;

  const session = await fetchSession(fetchFn);
  sources.session = session.state;
  if (session.state !== 'ok' || options.signal?.aborted) return empty;

  const enrolled = await (options.enrolled || fetchEnrolledCourses(fetchFn)).catch(err => failure(String(err)));
  sources.courses = enrolled.ok
    ? { ok: true, count: enrolled.courses.size }
    : { ok: false, count: 0, status: enrolled.status, error: enrolled.error };
  const courses = mergeCourseMaps(enrolled, options.pageCourses, options.pageSkipped);
  const courseIds = Array.from(courses.keys());

  if (options.signal?.aborted) return empty;

  const skippedGrades: string[] = [];
  const [stream, annLists, gradebooks] = await Promise.all([
    fetchUltraStream(fetchFn, courses, options.origin),
    Promise.all(courseIds.map(cid => fetchCourseAnnouncements(fetchFn, cid, courses.get(cid), options.origin))),
    Promise.all(courseIds.map(cid => {
      const meta = courses.get(cid);
      if (isOrientationOrSandboxCourse(meta?.name)) return Promise.resolve(null);
      return fetchCourseGradebook(fetchFn, cid, session.userId, meta, skippedGrades);
    }))
  ]);

  sources.stream = stream.ok ? { ok: true } : { ok: false, status: stream.status, error: stream.error };
  const courseAnnouncements: Announcement[] = [];
  annLists.forEach((r, i) => {
    if (r.ok) {
      sources.announcements.ok++;
      courseAnnouncements.push(...r.announcements);
    } else {
      sources.announcements.failed++;
      sources.announcements.failedCourseIds.push(courseIds[i]);
    }
  });
  const gradebookUpdates: TaskSubmissionUpdate[] = [];
  const report: GradebookReportRow[] = [];
  gradebooks.forEach((r, i) => {
    if (!r) return;
    if (r.ok) {
      sources.gradebook.ok++;
      gradebookUpdates.push(...r.updates);
      report.push(...r.report);
    } else {
      sources.gradebook.failed++;
      sources.gradebook.failedCourseIds.push(courseIds[i]);
      report.push({ course: courses.get(courseIds[i])?.name || courseIds[i], column: '', note: 'gradebook not readable' });
    }
  });

  let studentName = session.studentName;
  if (!studentName && stream.ok && stream.users && session.userId && stream.users.has(session.userId)) {
    studentName = stream.users.get(session.userId);
  }

  return {
    userId: session.userId,
    userProfile: studentName || session.studentId ? {
      studentName,
      studentId: session.studentId,
      studentEmail: session.studentEmail
    } : undefined,
    sources,
    courses,
    courseIds,
    stream: stream.ok
      ? { directTasks: stream.directTasks, announcements: stream.announcements, submissionUpdates: stream.submissionUpdates }
      : empty.stream,
    courseAnnouncements,
    gradebookUpdates,
    gradebookReport: report,
    skippedGrades
  };
}
