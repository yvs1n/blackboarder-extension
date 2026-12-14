import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  blackboardAdapter,
  getAdapterById,
  getRegisteredAdapters,
  registerAdapter,
  resetRegisteredAdaptersForTests,
  resolveLmsAdapter,
  resolveLmsAdapterWithDefault,
  unregisterAdapter,
  saveSiteRecipe,
  getSiteRecipeForOrigin,
  deleteSiteRecipe,
  sanitizeSiteRecipe
} from '../../src/adapters';
import type { LmsAdapter, SiteRecipe } from '../../src/adapters';
import { runHttpPortalScan } from '../../src/background/httpScanner';
import { createScanOrchestrator, OrchestratorDeps } from '../../src/background/scanOrchestrator';
import type { ScanStatus } from '../../src/utils/storage/index';

function installMockChrome(initial: Record<string, any> = {}) {
  const store: Record<string, any> = { ...initial };
  (globalThis as any).chrome = {
    runtime: { id: 'test-ext', lastError: null },
    storage: {
      local: {
        get: vi.fn((keys: string | string[] | null, cb?: (res: Record<string, any>) => void) => {
          const out: Record<string, any> = {};
          const list = Array.isArray(keys) ? keys : (typeof keys === 'string' ? [keys] : Object.keys(store));
          for (const k of list) if (k in store) out[k] = store[k];
          if (typeof cb === 'function') cb(out);
          return Promise.resolve(out);
        }),
        set: vi.fn((obj: Record<string, any>, cb?: () => void) => {
          Object.assign(store, obj);
          if (typeof cb === 'function') cb();
          return Promise.resolve();
        }),
        remove: vi.fn((k: string | string[], cb?: () => void) => {
          const list = Array.isArray(k) ? k : [k];
          for (const item of list) delete store[item];
          if (typeof cb === 'function') cb();
          return Promise.resolve();
        })
      }
    }
  };
  return store;
}

describe('Universal LmsAdapter Registry, Runner & SiteRecipe Storage', () => {
  const originalChrome = (globalThis as any).chrome;

  beforeEach(() => {
    resetRegisteredAdaptersForTests();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    resetRegisteredAdaptersForTests();
    vi.unstubAllGlobals();
    if (originalChrome === undefined) delete (globalThis as any).chrome;
    else (globalThis as any).chrome = originalChrome;
  });

  it('resolves built-in LMS adapters and Blackboard signatures, leaving unknown portals null', () => {
    expect(resolveLmsAdapter('https://elearning.sharjah.ac.ae')).toBe(blackboardAdapter);
    expect(resolveLmsAdapter('https://custom.edu', 'https://custom.edu/ultra/stream')).toBe(blackboardAdapter);
    expect(resolveLmsAdapter('https://myuni.instructure.com')?.id).toBe('canvas');
    expect(resolveLmsAdapter('https://moodle.example.edu')?.id).toBe('moodle');
    expect(resolveLmsAdapter('https://myuni.brightspace.com')?.id).toBe('brightspace');
    expect(resolveLmsAdapter('https://unknown-portal.example.edu', 'https://unknown-portal.example.edu/dashboard')).toBeNull();
    expect(resolveLmsAdapterWithDefault('https://unknown-portal.example.edu')).toBe(blackboardAdapter);

    const mockDoc = { querySelector: (sel: string) => (sel.includes('#activity-stream') ? {} : null) } as unknown as Document;
    expect(blackboardAdapter.detect('https://portal.unknown.edu', 'https://portal.unknown.edu/home', mockDoc)).toBe(true);
  });

  it('registers custom adapters ahead of built-in adapters and supports lookup/removal', () => {
    const mockCustom: LmsAdapter = {
      id: 'custom-sakai',
      name: 'Mock Sakai',
      supportsBackgroundHttp: true,
      defaultLandingPath: '/portal',
      detect: (origin) => origin.includes('sakai.test.edu'),
      scanHttp: vi.fn() as any
    };

    registerAdapter(mockCustom);
    expect(getRegisteredAdapters().map(a => a.id)).toEqual(['custom-sakai', 'canvas', 'moodle', 'brightspace', 'blackboard']);
    expect(getAdapterById('custom-sakai')).toBe(mockCustom);
    expect(resolveLmsAdapter('https://sakai.test.edu')).toBe(mockCustom);

    expect(unregisterAdapter('custom-sakai')).toBe(true);
    expect(getAdapterById('custom-sakai')).toBeNull();
  });

  it('runs a custom LmsAdapter end-to-end through runHttpPortalScan -> runScanPipeline with zero Blackboard API calls', async () => {
    const store = installMockChrome({
      bbs_user_courses: [],
      bbs_tasks: [],
      bbs_profile: { universityId: 'other', updatedAt: '2026-12-01T00:00:00.000Z' }
    });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const due = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    const mockAdapter: LmsAdapter = {
      id: 'mock-canvas',
      name: 'Mock Canvas',
      supportsBackgroundHttp: true,
      defaultLandingPath: '/calendar',
      detect: (origin) => origin.includes('canvas.test.edu'),
      async scanHttp(_ctx) {
        return {
          lmsId: 'mock-canvas',
          lmsName: 'Mock Canvas',
          userId: 'u-99',
          userProfile: { studentName: 'Nadia Ali', studentId: '20260099' },
          sources: {
            session: 'ok',
            courses: { ok: true, count: 1 },
            stream: { ok: true },
            announcements: { ok: 1, failed: 0, failedCourseIds: [] },
            gradebook: { ok: 1, failed: 0, failedCourseIds: [] }
          },
          courses: new Map([['c1', { code: 'MATH201', name: 'Calculus II' }]]),
          courseIds: ['c1'],
          discoveredCourses: [{ courseName: 'Calculus II', courseCode: 'MATH201' }],
          streamAnnouncements: [],
          courseAnnouncements: [],
          directTasks: [{
            id: 'mc_t1',
            courseCode: 'MATH201',
            courseName: 'Calculus II',
            title: 'Homework 3',
            description: 'Chapter 5 problems',
            sourceSnippet: 'Canvas API',
            dueDate: due,
            hasSpecificTime: true,
            type: 'assignment',
            priority: 'medium',
            status: 'pending',
            extractedBy: 'local',
            confidence: 1,
            createdAt: '2026-12-10T00:00:00.000Z',
            updatedAt: '2026-12-10T00:00:00.000Z'
          }],
          submissionUpdates: [],
          gradebookReport: [],
          skippedGrades: []
        };
      }
    };
    registerAdapter(mockAdapter);

    const res = await runHttpPortalScan({
      origin: 'https://canvas.test.edu/courses',
      refreshExam: false,
      run: { interactive: true, reported: false }
    });

    expect(res.ok).toBe(true);
    expect(res.lmsId).toBe('mock-canvas');
    expect(res.newCount).toBe(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(store.bbs_tasks.map((t: any) => t.id)).toContain('mc_t1');
    expect(store.bbs_profile?.studentName).toBe('Nadia Ali');
  });

  it('uses adapter defaultLandingPath in ScanOrchestrator tab fallback for non-Blackboard adapters', async () => {
    const domAdapter: LmsAdapter = {
      id: 'dom-only',
      name: 'PortalX',
      supportsBackgroundHttp: false,
      defaultLandingPath: '/portal/home',
      detect: (origin) => origin.includes('portalx.test.edu'),
      scanHttp: vi.fn() as any
    };
    registerAdapter(domAdapter);

    const createdUrls: string[] = [];
    let status: ScanStatus | null = null;
    const deps: OrchestratorDeps = {
      runHttp: vi.fn(async () => ({ ok: false, needsFallback: true, fallbackReason: 'unreachable' as const, via: 'http' as const, lmsId: 'dom-only' })),
      resolveOrigin: async () => 'https://portalx.test.edu',
      getExtraSites: async () => ['https://portalx.test.edu'],
      tabs: {
        query: async () => [],
        create: async p => {
          createdUrls.push(p.url);
          return { id: 55, url: p.url, status: 'complete' };
        },
        get: async id => ({ id, url: 'https://portalx.test.edu/portal/home', status: 'complete' }),
        remove: async () => {},
        sendMessage: async (_id, msg) => {
          if (msg.type === 'PING_SCANNER') return { ok: true, loginPage: false };
          return { ok: true, newCount: 1, message: 'Done' };
        }
      },
      inject: async () => {},
      contentScriptMatches: () => [],
      getScanStatus: async () => status,
      setScanStatus: async s => { status = { ...s, updatedAt: new Date().toISOString() }; },
      stampScanStarted: async () => {},
      now: () => Date.now(),
      sleep: async () => {},
      loadTimeoutMs: 5000,
      scanTimeoutMs: 5000
    };

    const res = await createScanOrchestrator(deps).requestScan({ interactive: true });
    expect(res.ok).toBe(true);
    expect(createdUrls).toEqual(['https://portalx.test.edu/portal/home']);
  });

  it('validates and stores declarative SiteRecipe entries safely (rejects insecure/external paths)', async () => {
    installMockChrome();

    // Rejects HTTP & external absolute URLs
    expect(sanitizeSiteRecipe({ host: 'http://insecure.edu', courses: { mode: 'json_api', pathTemplate: '/c', map: { idField: 'id', nameField: 'name' } } })).toBeNull();
    expect(sanitizeSiteRecipe({ host: 'lms.good.edu', courses: { mode: 'json_api', pathTemplate: 'https://evil.com/api', map: { idField: 'id', nameField: 'name' } } })).toBeNull();

    const validRecipe: SiteRecipe = {
      schemaVersion: 1,
      id: 'recipe_lms.good.edu',
      host: 'lms.good.edu',
      name: 'Good University LMS',
      kind: 'json_api',
      courses: {
        mode: 'json_api',
        method: 'GET',
        pathTemplate: '/api/v1/student/courses',
        itemsPath: 'data.items',
        map: { idField: 'id', nameField: 'title', codeField: 'code' }
      },
      grades: {
        mode: 'json_api',
        method: 'GET',
        pathTemplate: '/api/v1/courses/{courseId}/grades',
        itemsPath: 'grades',
        map: { idField: 'gradeId', titleField: 'name', scoreField: 'score', maxScoreField: 'outOf' }
      },
      confirmedByUser: true,
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z'
    };

    const saved = await saveSiteRecipe(validRecipe);
    expect(saved?.host).toBe('lms.good.edu');
    const fetched = await getSiteRecipeForOrigin('https://lms.good.edu/dashboard');
    expect(fetched?.grades?.pathTemplate).toBe('/api/v1/courses/{courseId}/grades');
    expect(await deleteSiteRecipe('lms.good.edu')).toBe(true);
    expect(await getSiteRecipeForOrigin('lms.good.edu')).toBeNull();
  });
});
