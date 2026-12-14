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

export function buildCourseMeta(rawName: string, rawCode?: string): CourseMeta {
  const combined = `${rawCode || ''} ${rawName || ''}`.trim();
  const parsed = parseCourseDetails(combined || rawName);
  const fallbackName = (rawName || rawCode || 'General Course').trim();
  const name = parsed.name && parsed.name !== 'General Course' ? parsed.name : fallbackName;
  const cleanCode = (rawCode || '').trim().toUpperCase();
  const code = parsed.code && parsed.code !== 'UOS' ? parsed.code : cleanCode;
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
