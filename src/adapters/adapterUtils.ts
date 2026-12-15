import { parseCourseDetails } from '../core/courseHelper';
import type { CourseMeta, ScanSourceOutcomes } from '../scan/blackboardApi';
import type { AdapterFetch } from './types';

export function stripHtmlText(html?: unknown): string {
  const raw = String(html ?? '');
  if (!raw) return '';
  return raw
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when a string looks like just a numeric course ID, section code, or generic placeholder without descriptive words. */
export function looksLikeCourseIdOrCodeOnly(raw?: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return true;
  if (/^(?:general\s+course|untitled(?:\s+course)?|course\s*[#:\-_]?\d*|uos)$/i.test(s)) return true;
  if (/^\d+$/.test(s)) return true;
  if (/^(?:\d?[A-Z]{2,6}\s*[-_]?\s*\d{3,5}[A-Z]?|\d{4,9})(?:[\s_-]+\d{2,6}){0,3}$/i.test(s)) return true;
  return !/[A-Za-z\u0600-\u06FF]{3,}\s+[A-Za-z\u0600-\u06FF]{2,}/.test(s) && /[\d_-]{3,}/.test(s);
}

/** Normalizes an LMS course name + optional code, preferring human-readable names over bare numeric IDs/module codes. */
export function buildCourseMeta(rawName: string, rawCode?: string, extraCandidates: string[] = []): CourseMeta {
  const cleanCodeInput = (rawCode || '').replace(/\s+/g, ' ').trim();
  const candidates = [...extraCandidates, rawName, rawCode]
    .map(v => String(v || '').trim())
    .filter(Boolean);

  let bestCode = cleanCodeInput.toUpperCase();
  let bestHumanName = '';
  let bestFallback = '';

  for (const cand of candidates) {
    const parsed = parseCourseDetails(cand);
    if (parsed.code && parsed.code !== 'UOS') {
      if (!bestCode || looksLikeCourseIdOrCodeOnly(bestCode) || parsed.code.length < bestCode.length) {
        bestCode = parsed.code;
      }
    }
    const candidateName = parsed.name && parsed.name !== 'General Course' && !/^Course\s+/i.test(parsed.name)
      ? parsed.name
      : cand;
    if (!bestFallback) bestFallback = candidateName;
    if (!looksLikeCourseIdOrCodeOnly(candidateName)) {
      if (!bestHumanName || candidateName.length > bestHumanName.length) {
        bestHumanName = candidateName;
      }
    }
  }

  const combined = `${cleanCodeInput} ${rawName || ''}`.trim();
  const parsedCombined = combined ? parseCourseDetails(combined) : { code: '', name: '' };
  if (parsedCombined.code && parsedCombined.code !== 'UOS' && (!bestCode || /^\d+$/.test(bestCode))) {
    bestCode = parsedCombined.code;
  }

  const combinedName = parsedCombined.name && parsedCombined.name !== 'General Course' && !/^Course\s+/i.test(parsedCombined.name)
    ? parsedCombined.name
    : '';
  const name = bestHumanName || (combinedName && !looksLikeCourseIdOrCodeOnly(combinedName) ? combinedName : '') || bestFallback || cleanCodeInput || 'General Course';
  const code = bestCode || cleanCodeInput.toUpperCase();
  return { code, name };
}

export function createDefaultSources(): ScanSourceOutcomes {
  return {
    session: 'unreachable',
    courses: { ok: false, count: 0, error: 'not read' },
    stream: { ok: true },
    announcements: { ok: 0, failed: 0, failedCourseIds: [] },
    gradebook: { ok: 0, failed: 0, failedCourseIds: [] }
  };
}

export async function fetchAdapterJson(
  fetchFn: AdapterFetch,
  path: string,
  init?: RequestInit
): Promise<{ ok: true; data: any; headers?: Headers } | { ok: false; expired?: boolean; status?: number; error: string }> {
  let res: Response;
  try {
    res = await fetchFn(path, init);
  } catch (err) {
    if ((err as any)?.name === 'AbortError') throw err;
    return { ok: false, error: `network: ${String((err as any)?.message || err)}` };
  }
  if (res.status === 401 || res.status === 403) {
    return { ok: false, expired: true, status: res.status, error: `HTTP ${res.status}` };
  }
  if (!res.ok) {
    return { ok: false, status: res.status, error: `HTTP ${res.status}` };
  }
  const ctype = (res.headers?.get('content-type') || '').toLowerCase();
  if (ctype && !ctype.includes('json')) {
    return { ok: false, expired: true, status: res.status, error: 'sign-in redirect' };
  }
  try {
    return { ok: true, data: await res.json(), headers: res.headers };
  } catch {
    return { ok: false, status: res.status, error: 'invalid JSON' };
  }
}

export async function fetchAdapterText(
  fetchFn: AdapterFetch,
  path: string,
  init?: RequestInit
): Promise<{ ok: true; html: string; url?: string } | { ok: false; expired?: boolean; status?: number; error: string }> {
  let res: Response;
  try {
    res = await fetchFn(path, init);
  } catch (err) {
    if ((err as any)?.name === 'AbortError') throw err;
    return { ok: false, error: `network: ${String((err as any)?.message || err)}` };
  }
  if (res.status === 401 || res.status === 403) {
    return { ok: false, expired: true, status: res.status, error: `HTTP ${res.status}` };
  }
  if (!res.ok) {
    return { ok: false, status: res.status, error: `HTTP ${res.status}` };
  }
  try {
    const html = await res.text();
    const resUrl = typeof res.url === 'string' ? res.url : '';
    if (/\/login\/index\.php|\/login\?|id="login"/i.test(resUrl + html.slice(0, 2500)) && !html.includes('sesskey')) {
      return { ok: false, expired: true, status: res.status, error: 'sign-in page' };
    }
    return { ok: true, html, url: resUrl || undefined };
  } catch {
    return { ok: false, status: res.status, error: 'unreadable response' };
  }
}

function isValidTimeZone(tz?: string): tz is string {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

/** Projects a Date instant's wall-clock year/month/day/hour/min/sec in `timeZone` onto a local Date so calendar days match the LMS UI. */
export function projectInstantInTimeZone(instant: Date, timeZone?: string): Date {
  if (!isValidTimeZone(timeZone)) return instant;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).formatToParts(instant);
    const get = (k: Intl.DateTimeFormatPartTypes) => Number(parts.find(p => p.type === k)?.value || NaN);
    const y = get('year');
    const m = get('month');
    const d = get('day');
    const hhRaw = get('hour');
    const hh = hhRaw === 24 ? 0 : hhRaw;
    const mm = get('minute');
    const ss = get('second');
    if ([y, m, d, hh, mm, ss].some(n => !Number.isFinite(n))) return instant;
    return new Date(y, m - 1, d, hh, mm, ss, 0);
  } catch {
    return instant;
  }
}

/**
 * Normalizes Unix epochs, date-only strings (`YYYY-MM-DD`, `DD/MM/YYYY`), and timezone-aware ISO dates
 * into valid ISO strings whose local calendar day matches what the LMS displays.
 */
export function normalizePortalDate(raw: unknown, opts?: { timeZone?: string; defaultEndOfDay?: boolean }): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 0 && raw < 1e11 ? raw * 1000 : raw;
    const d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return projectInstantInTimeZone(d, opts?.timeZone).toISOString();
  }
  const s = String(raw).trim();
  if (!s) return '';
  if (/^\d{10,13}$/.test(s)) {
    const num = Number(s);
    const ms = s.length === 10 ? num * 1000 : num;
    const d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return projectInstantInTimeZone(d, opts?.timeZone).toISOString();
  }

  // Date-only ISO ("2026-12-18"): construct in local time so negative UTC offsets never shift it a day early
  const isoDateOnly = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoDateOnly) {
    const y = Number(isoDateOnly[1]);
    const m = Number(isoDateOnly[2]) - 1;
    const d = Number(isoDateOnly[3]);
    const hh = opts?.defaultEndOfDay ? 23 : 0;
    const mm = opts?.defaultEndOfDay ? 59 : 0;
    const dt = new Date(y, m, d, hh, mm, 0, 0);
    return isNaN(dt.getTime()) ? '' : dt.toISOString();
  }

  // Numeric DD/MM/YYYY or MM/DD/YYYY (supports UK/Egypt DD/MM/YYYY when day > 12 or international default)
  const slashMatch = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    let y = Number(slashMatch[3]);
    if (y < 100) y += 2000;
    let day = p1;
    let month = p2 - 1;
    if (p2 > 12 && p1 >= 1 && p1 <= 12) {
      month = p1 - 1;
      day = p2;
    }
    let hh = slashMatch[4] ? Number(slashMatch[4]) : (opts?.defaultEndOfDay ? 23 : 0);
    const mm = slashMatch[5] ? Number(slashMatch[5]) : (opts?.defaultEndOfDay ? 59 : 0);
    const ss = slashMatch[6] ? Number(slashMatch[6]) : 0;
    const ap = (slashMatch[7] || '').toLowerCase();
    if (ap === 'pm' && hh < 12) hh += 12;
    if (ap === 'am' && hh === 12) hh = 0;
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      const dt = new Date(y, month, day, hh, mm, ss, 0);
      return isNaN(dt.getTime()) ? '' : dt.toISOString();
    }
  }

  // ISO midnight UTC without explicit portal time zone ("2026-12-18T00:00:00Z"): preserve calendar day locally
  if (!opts?.timeZone) {
    const utcMidnight = s.match(/^(\d{4})-(\d{2})-(\d{2})T00:00:00(?:\.000)?Z$/);
    if (utcMidnight) {
      const dt = new Date(Number(utcMidnight[1]), Number(utcMidnight[2]) - 1, Number(utcMidnight[3]), 0, 0, 0, 0);
      return isNaN(dt.getTime()) ? '' : dt.toISOString();
    }
  }

  const d = new Date(s);
  if (isNaN(d.getTime())) return '';
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s) && opts?.timeZone) {
    return projectInstantInTimeZone(d, opts.timeZone).toISOString();
  }
  return d.toISOString();
}

/** Extracts a same-origin `Link: <url>; rel="next"` path from paginated REST responses (e.g. Canvas API). */
export function parseNextLinkPath(linkHeader: string | null | undefined, expectedOrigin: string): string | null {
  if (!linkHeader) return null;
  for (const seg of String(linkHeader).split(',')) {
    const m = seg.match(/<([^>]+)>\s*;\s*[^;]*rel\s*=\s*"?next"?/i);
    if (!m) continue;
    try {
      const u = new URL(m[1], expectedOrigin);
      if (expectedOrigin && u.origin !== new URL(expectedOrigin).origin) return null;
      return `${u.pathname}${u.search}`;
    } catch {
      return null;
    }
  }
  return null;
}

/** Fetches paginated JSON array pages following same-origin `Link: rel="next"` headers. */
export async function fetchPaginatedAdapterJson(
  fetchFn: AdapterFetch,
  initialPath: string,
  expectedOrigin: string,
  signal?: AbortSignal,
  maxPages = 5
): Promise<{ ok: true; items: any[] } | { ok: false; expired?: boolean; status?: number; error: string }> {
  const first = await fetchAdapterJson(fetchFn, initialPath, { signal });
  if (!first.ok) return first;
  const collected = Array.isArray(first.data) ? [...first.data] : [];
  let nextPath = parseNextLinkPath(first.headers?.get('Link'), expectedOrigin);
  for (let page = 1; page < maxPages && nextPath && !signal?.aborted; page++) {
    const nextRes = await fetchAdapterJson(fetchFn, nextPath, { signal });
    if (!nextRes.ok || !Array.isArray(nextRes.data)) break;
    collected.push(...nextRes.data);
    nextPath = parseNextLinkPath(nextRes.headers?.get('Link'), expectedOrigin);
  }
  return { ok: true, items: collected };
}
