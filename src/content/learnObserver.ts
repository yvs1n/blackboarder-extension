import { discoverDomCandidates } from '../adapters/domLearner';
import {
  detectAnnouncementsCandidates,
  detectCoursesCandidates,
  detectDeadlinesCandidates,
  detectGradesCandidates,
  isNoiseEndpoint,
  type CapturedNetworkExchange,
  type LearnedCandidate
} from '../adapters/lmsLearner';

const MAX_CAPTURES = 30;
let learnActive = false;
let initialized = false;
const capturesByKey = new Map<string, CapturedNetworkExchange>();

export interface TabLearnSnapshot {
  active: boolean;
  origin: string;
  pathname: string;
  captureCount: number;
  capturedEndpoints: string[];
  candidates: {
    courses: LearnedCandidate<'courses'>[];
    deadlines: LearnedCandidate<'deadlines'>[];
    grades: LearnedCandidate<'grades'>[];
    announcements: LearnedCandidate<'announcements'>[];
  };
}

export function buildTabLearnSnapshot(confirmedCourseIds: string[] = []): TabLearnSnapshot {
  const captures = Array.from(capturesByKey.values());
  const domCands = discoverDomCandidates(document, window.location.pathname);

  const courses = [...detectCoursesCandidates(captures), ...domCands.courses]
    .sort((a, b) => b.confidence - a.confidence);

  // Use student-confirmed courseIds when passed, else seed from top course candidate so user gets immediate previews
  const effectiveCourseIds = confirmedCourseIds.length > 0
    ? confirmedCourseIds
    : (courses[0]?.extractedCourseIds || []);

  const deadlines = [...detectDeadlinesCandidates(captures, effectiveCourseIds), ...domCands.deadlines]
    .sort((a, b) => b.confidence - a.confidence);
  const grades = [...detectGradesCandidates(captures, effectiveCourseIds), ...domCands.grades]
    .sort((a, b) => b.confidence - a.confidence);
  const announcements = detectAnnouncementsCandidates(captures, effectiveCourseIds);

  return {
    active: learnActive,
    origin: window.location.origin,
    pathname: window.location.pathname,
    captureCount: captures.length,
    capturedEndpoints: captures.map(c => `${c.method} ${c.pathWithQuery}`),
    candidates: { courses, deadlines, grades, announcements }
  };
}

function recordCapture(raw: any): void {
  if (!learnActive || !raw || typeof raw !== 'object') return;
  const method = raw.method === 'POST' ? 'POST' : 'GET';
  const pathWithQuery = typeof raw.pathWithQuery === 'string' ? raw.pathWithQuery.trim() : '';
  if (!pathWithQuery || !pathWithQuery.startsWith('/') || isNoiseEndpoint(pathWithQuery)) return;
  if (raw.json === undefined || raw.json === null || typeof raw.json !== 'object') return;

  const key = `${method}:${pathWithQuery}`;
  capturesByKey.delete(key);
  capturesByKey.set(key, {
    method,
    pathWithQuery,
    ...(raw.body !== undefined ? { body: raw.body } : {}),
    json: raw.json,
    capturedAt: new Date().toISOString()
  });
  while (capturesByKey.size > MAX_CAPTURES) {
    const oldest = capturesByKey.keys().next().value;
    if (!oldest) break;
    capturesByKey.delete(oldest);
  }
}

/**
 * Attaches passive Learning Mode message bridge + runtime listener.
 * Dormant unless the student explicitly begins a "Learn This Portal" session.
 */
export function initLearnObserver(): void {
  if (initialized) return;
  initialized = true;

  window.addEventListener('message', (event: MessageEvent) => {
    if (!learnActive || event.source !== window || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (msg && msg.__courseboarderLearnCapture === true && msg.capture) {
      recordCapture(msg.capture);
    }
  });

  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
      chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (!message || typeof message.type !== 'string') return false;
        if (message.type === 'LEARN_PING') {
          sendResponse({ ok: true, active: learnActive, origin: window.location.origin });
          return false;
        }
        if (message.type === 'LEARN_START') {
          if (message.reset) capturesByKey.clear();
          learnActive = true;
          sendResponse({ ok: true, origin: window.location.origin });
          return false;
        }
        if (message.type === 'LEARN_GET_STATE') {
          const confirmedIds = Array.isArray(message.confirmedCourseIds)
            ? message.confirmedCourseIds.filter((x: unknown): x is string => typeof x === 'string')
            : [];
          sendResponse(buildTabLearnSnapshot(confirmedIds));
          return false;
        }
        if (message.type === 'LEARN_STOP') {
          learnActive = false;
          if (message.clear) capturesByKey.clear();
          sendResponse({ ok: true });
          return false;
        }
        return false;
      });
    }
  } catch {}
}
