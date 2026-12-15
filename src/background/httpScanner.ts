import { getSettings, getLastScanCheckpoint, getUserCourses, autoRegisterDiscoveredCourses, setScanStatus } from '../utils/storage/index';
import { GRADEBOOK_REPORT_KEY } from '../utils/marks/gradebook';
import { SESSION_STATUS_KEY } from '../utils/extension/sessionStatus';
import { getProfile, saveProfile, detectUniversityFromHost, saveDetectedGradeScale } from '../utils/storage/profile';
import { profileUniversity } from '../core/studentProfile';
import { getExtraSites, isLikelyBlackboardUrl } from '../utils/extension/blackboardSites';
import { refreshExamSchedule, examRefreshNote } from './examRefresh';
import { BbFetch, ScanSourceOutcomes, isGenericPlaceholderName } from '../scan/blackboardApi';
import { runScanPipeline, emptyCheckpoint } from '../scan/scanPipeline';
import { decideFallback, FallbackReason, UNREACHABLE_MESSAGE, signInMessageFor, unreachableMessageFor } from '../scan/scanFallback';
import { needsXsrf, readBlackboardXsrf, XSRF_HEADER } from '../utils/extension/blackboardXsrf';
import { resolveLmsAdapter, resolveLmsAdapterWithDefault } from '../adapters/registry';
import { syncLoadedRecipesToRegistry } from '../adapters/recipeAdapter';
import type { LmsId } from '../adapters/types';

async function findOpenPortalOrigin(): Promise<string | null> {
  try {
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) return null;
    const tabs = await chrome.tabs.query({}).catch(() => []);
    for (const tab of tabs) {
      if (!tab.url) continue;
      let tabOrigin = '';
      try { tabOrigin = new URL(tab.url).origin; } catch {}
      if (!tabOrigin) continue;
      if (isLikelyBlackboardUrl(tab.url) || resolveLmsAdapter(tabOrigin, tab.url)) {
        return tabOrigin;
      }
    }
  } catch {}
  return null;
}

export async function resolvePortalOrigin(preferredOrigin?: string): Promise<string> {
  try {
    let cleanPreferred = '';
    if (preferredOrigin) {
      try {
        const parsed = new URL(preferredOrigin);
        const orig = parsed.origin;
        if (isLikelyBlackboardUrl(preferredOrigin) || resolveLmsAdapter(orig, preferredOrigin)) {
          cleanPreferred = orig;
        }
      } catch {}
    }
    const profile = await getProfile().catch(() => null);
    const uni = profileUniversity(profile);
    const extra: string[] = await getExtraSites().catch(() => [] as string[]);

    if (cleanPreferred && (!profile || !uni.blackboardUrl || extra.includes(cleanPreferred) || uni.domains.some(d => {
      const host = new URL(cleanPreferred).hostname.toLowerCase();
      return host === d || host.endsWith(`.${d}`);
    }))) {
      return cleanPreferred;
    }
    if (profile && uni.blackboardUrl) {
      return new URL(uni.blackboardUrl).origin;
    }
    if (extra.length > 0) {
      return new URL(extra[0]).origin;
    }
    const openOrigin = await findOpenPortalOrigin();
    if (openOrigin) {
      return openOrigin;
    }
    // Never default a non-UAE/global scale profile to University of Sharjah when no site is configured or open.
    if (profile && !uni.blackboardUrl) {
      return '';
    }
    if (uni.blackboardUrl) {
      return new URL(uni.blackboardUrl).origin;
    }
  } catch {}
  return 'https://elearning.sharjah.ac.ae';
}

export const resolveBlackboardOrigin = resolvePortalOrigin;

/**
 * fetch() for a Blackboard path from the service worker: the university origin, with the
 * student's cookies, and the XSRF token on POSTs (read once per scan).
 */
export function serviceWorkerFetch(
  origin: string,
  readXsrf: (origin: string) => Promise<string | null> = readBlackboardXsrf,
  signal?: AbortSignal
): BbFetch {
  const headers: Record<string, string> = {
    Accept: 'application/json, text/plain, */*',
    'X-Requested-With': 'XMLHttpRequest'
  };
  let xsrf: Promise<string | null> | null = null;
  return async (path: string, init?: RequestInit) => {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const extra: Record<string, string> = {};
    if (needsXsrf(init)) {
      xsrf ??= readXsrf(origin);
      const token = await xsrf;
      if (token) extra[XSRF_HEADER] = token;
    }
    return fetch(new URL(path, origin).href, {
      ...init,
      signal: init?.signal || signal,
      credentials: 'include',
      headers: { ...headers, ...extra, ...(init?.headers as Record<string, string> || {}) }
    });
  };
}

export interface ScanResult {
  ok: boolean;
  newCount?: number;
  message?: string;
  /** What each part of the HTTP read did. */
  sources?: ScanSourceOutcomes;
  /** Set when the HTTP read was not enough and the tab scanner should run (nothing was saved). */
  needsFallback?: boolean;
  fallbackReason?: FallbackReason | null;
  /** Which scanner produced the result. */
  via?: 'http' | 'tab';
  /** LMS adapter that executed the scan. */
  lmsId?: LmsId;
}

/** The visible-or-quiet state of a scan; `interactive` can turn true while it runs (see ScanGate). */
export interface ScanRunState {
  interactive: boolean;
  reported: boolean;
}

export interface HttpScanOptions {
  fullRescan?: boolean;
  /** Read the exam schedule afterwards. Never for automatic scans. */
  refreshExam?: boolean;
  /** Preferred Blackboard origin from an active or asking tab. */
  origin?: string;
  run?: ScanRunState;
  onSync?: () => Promise<any>;
  signal?: AbortSignal;
}

let httpScanRunning = false;

/**
 * Runs an LMS portal scan directly over HTTP from the service worker using the resolved
 * LmsAdapter (Blackboard by default, or Canvas/Moodle/custom portal adapters) and student cookies.
 * Falls back cleanly to the tab scanner when the portal does not answer over HTTP.
 */
export async function runHttpPortalScan(options: HttpScanOptions = {}): Promise<ScanResult> {
  const fullRescan = Boolean(options.fullRescan);
  const run: ScanRunState = options.run || { interactive: true, reported: false };
  if (options.signal?.aborted) {
    return { ok: false, message: 'Scan cancelled.', via: 'http' };
  }
  if (httpScanRunning) {
    return { ok: true, message: 'Scan already in progress.', via: 'http' };
  }
  httpScanRunning = true;

  const status = async (s: Parameters<typeof setScanStatus>[0]) => {
    if (!run.interactive) return;
    if (s.state !== 'running') run.reported = true;
    await setScanStatus(s);
  };

  try {
    await syncLoadedRecipesToRegistry().catch(() => {});
    await getUserCourses().catch(() => {});
    const origin = await resolvePortalOrigin(options.origin);
    if (!origin) {
      await status({ state: 'running', message: 'Looking for your university portal...' });
      await chrome.storage.local.set({
        [SESSION_STATUS_KEY]: { expired: false, checkedAt: new Date().toISOString() }
      }).catch(() => {});
      const msg = 'Add your university portal address in Settings > General, or open your portal tab and click Scan.';
      await status({ state: 'error', message: msg });
      return { ok: false, needsFallback: false, message: msg, via: 'http' };
    }

    const adapter = resolveLmsAdapterWithDefault(origin, options.origin || origin);
    await status({
      state: 'running',
      message: fullRescan ? `Full re-scan: reading ${adapter.name}...` : `Reading ${adapter.name}...`
    });

    if (!adapter.supportsBackgroundHttp) {
      const msg = unreachableMessageFor(adapter.name);
      return { ok: false, message: msg, needsFallback: true, fallbackReason: 'unreachable', via: 'http', lmsId: adapter.id };
    }

    const xsrfReader = adapter.id === 'blackboard' ? readBlackboardXsrf : async () => null;
    const httpFetch = serviceWorkerFetch(origin, xsrfReader, options.signal);
    const snap = await adapter.scanHttp({
      origin,
      fetchFn: httpFetch,
      signal: options.signal,
      fullRescan
    });
    const { sources } = snap;

    if (options.signal?.aborted) {
      console.info('[HTTP Scanner] Scan cancelled by user.');
      await status({ state: 'done', message: 'Scan cancelled.' });
      return { ok: false, message: 'Scan cancelled.', via: 'http', lmsId: adapter.id };
    }

    // Tell the popup whether the session is alive, so it can show a banner when it is not
    if (sources.session !== 'unreachable') {
      await chrome.storage.local.set({
        [SESSION_STATUS_KEY]: { expired: sources.session === 'expired', checkedAt: new Date().toISOString() }
      }).catch(() => {});
    }

    const decision = (adapter.decideFallback || decideFallback)(sources);
    if (decision.reason === 'expired') {
      const signInMsg = signInMessageFor(adapter.name);
      await status({ state: 'error', message: signInMsg });
      return { ok: false, message: signInMsg, sources, fallbackReason: 'expired', via: 'http', lmsId: adapter.id };
    }
    const emptyNonBbHttp =
      adapter.id !== 'blackboard' &&
      snap.courseIds.length === 0 &&
      snap.streamAnnouncements.length === 0 &&
      snap.courseAnnouncements.length === 0 &&
      snap.directTasks.length === 0 &&
      snap.submissionUpdates.length === 0;
    if (decision.fallback || emptyNonBbHttp) {
      const unreachableMsg = unreachableMessageFor(adapter.name);
      console.info(`[HTTP Scanner] ${adapter.name} returned no HTTP data (${decision.reason || 'empty'}); falling back to tab DOM scan.`);
      return {
        ok: false,
        message: unreachableMsg,
        sources,
        needsFallback: true,
        fallbackReason: decision.reason || 'no-data',
        via: 'http',
        lmsId: adapter.id
      };
    }

    // New courses take any color exposed by the LMS (courses already set up keep theirs)
    if (snap.discoveredCourses && snap.discoveredCourses.length > 0) {
      await autoRegisterDiscoveredCourses(snap.discoveredCourses).catch(() => {});
    }

    // Save student profile identity + detected LMS type from active scan
    const detectedLms = (String(adapter.id).startsWith('recipe:') ? 'custom' : adapter.id) as
      'blackboard' | 'canvas' | 'moodle' | 'brightspace' | 'custom';
    try {
      const currentProf = await getProfile();
      const hasNewName = Boolean(
        snap.userProfile?.studentName &&
        !isGenericPlaceholderName(snap.userProfile.studentName) &&
        (currentProf?.studentName !== snap.userProfile.studentName || isGenericPlaceholderName(currentProf?.studentName || ''))
      );
      const hasNewId = Boolean(snap.userProfile?.studentId && currentProf?.studentId !== snap.userProfile.studentId);
      const hasNewLms = currentProf?.detectedLmsType !== detectedLms;
      if (currentProf && (hasNewName || hasNewId || hasNewLms)) {
        await saveProfile({
          ...currentProf,
          detectedLmsType: detectedLms,
          studentName: hasNewName ? snap.userProfile!.studentName : currentProf.studentName,
          studentId: snap.userProfile?.studentId || currentProf.studentId,
          studentEmail: snap.userProfile?.studentEmail || currentProf.studentEmail
        });
      } else if (!currentProf && (snap.userProfile?.studentName || snap.userProfile?.studentId || detectedLms !== 'blackboard')) {
        const uniId = (await detectUniversityFromHost(new URL(origin).hostname)) || 'other';
        await saveProfile({
          universityId: uniId,
          detectedLmsType: detectedLms,
          studentName: (snap.userProfile?.studentName && !isGenericPlaceholderName(snap.userProfile.studentName))
            ? snap.userProfile.studentName
            : undefined,
          studentId: snap.userProfile?.studentId,
          studentEmail: snap.userProfile?.studentEmail
        });
      }
    } catch {}

    if (snap.detectedGradeScale && snap.detectedGradeScale.length >= 3) {
      await saveDetectedGradeScale(snap.detectedGradeScale, new URL(origin).hostname, detectedLms).catch(() => false);
    }

    // What each gradebook held on the last scan, kept on this device only, to explain a missing mark
    try {
      await chrome.storage.local.set({ [GRADEBOOK_REPORT_KEY]: { readAt: new Date().toISOString(), rows: snap.gradebookReport } });
    } catch {}

    if (options.signal?.aborted) {
      console.info('[HTTP Scanner] Scan cancelled by user.');
      await status({ state: 'done', message: 'Scan cancelled.' });
      return { ok: false, message: 'Scan cancelled.', via: 'http', lmsId: adapter.id };
    }

    const result = await runScanPipeline({
      streamAnnouncements: snap.streamAnnouncements,
      courseAnnouncements: snap.courseAnnouncements,
      directTasks: snap.directTasks,
      submissionUpdates: snap.submissionUpdates,
      discoveredCourses: snap.discoveredCourses,
      gradebook: { courses: snap.courseIds.length, coursesRead: sources.gradebook.ok, skipped: snap.skippedGrades },
      sources,
      checkpoint: fullRescan ? emptyCheckpoint() : await getLastScanCheckpoint(),
      fullRescan,
      isInteractive: () => run.interactive,
      lmsName: adapter.name,
      signal: options.signal
    });

    if (options.signal?.aborted) {
      console.info('[HTTP Scanner] Scan cancelled by user.');
      await status({ state: 'done', message: 'Scan cancelled.' });
      return { ok: false, message: 'Scan cancelled.', via: 'http', lmsId: adapter.id };
    }

    let finalMessage = result.message;
    let finalNewCount = result.newCount;
    if (options.refreshExam && !options.signal?.aborted) {
      await status({ state: 'running', message: `${result.message} Reading your exam schedule...` });
      const examRes = await refreshExamSchedule(fullRescan).catch(() => null);
      if (options.signal?.aborted) {
        return { ok: false, message: 'Scan cancelled.', via: 'http', lmsId: adapter.id };
      }
      finalNewCount += examRes?.state === 'read' ? examRes.added || 0 : 0;
      finalMessage += examRefreshNote(examRes);
    }

    if (options.signal?.aborted) {
      return { ok: false, message: 'Scan cancelled.', via: 'http', lmsId: adapter.id };
    }

    await status({
      state: result.identified === false ? 'error' : 'done',
      message: finalMessage,
      newCount: finalNewCount
    });

    const settings = await getSettings();
    if (settings.autoSyncOnScan !== false && options.onSync && !options.signal?.aborted) {
      await options.onSync().catch(() => {});
    }

    return { ok: true, newCount: finalNewCount, message: finalMessage, sources, via: 'http', lmsId: adapter.id };
  } catch (err: any) {
    if (err?.name === 'AbortError' || options.signal?.aborted) {
      console.info('[HTTP Scanner] Scan cancelled by user.');
      await status({ state: 'done', message: 'Scan cancelled.' });
      return { ok: false, message: 'Scan cancelled.', via: 'http' };
    }
    console.error('[HTTP Scanner] Error during HTTP scan:', err);
    await status({ state: 'error', message: UNREACHABLE_MESSAGE });
    return { ok: false, message: UNREACHABLE_MESSAGE, via: 'http' };
  } finally {
    httpScanRunning = false;
  }
}

export const runHttpBlackboardScan = runHttpPortalScan;
