import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  brightspaceAdapter,
  canvasAdapter,
  moodleAdapter,
  resetRegisteredAdaptersForTests,
  resolveLmsAdapter,
  syncLoadedRecipesToRegistry
} from '../../src/adapters';
import type { SiteRecipe } from '../../src/adapters';
import { runHttpPortalScan } from '../../src/background/httpScanner';
import { getUniversity, GLOBAL_SCALE_PRESETS } from '../../src/core/universities';
import { sanitizeProfile } from '../../src/core/studentProfile';
import { buildGpaSummary } from '../../src/utils/marks/gpa';
import { saveDetectedGradeScale } from '../../src/utils/storage/profile';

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

describe('Tier 1 Built-in LMS Adapters (Canvas, Moodle, Brightspace) & Global Scales', () => {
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

  it('CanvasAdapter detects URLs/DOM, paginates courses safely, scans assignments/grades/announcements end-to-end, and handles 401', async () => {
    expect(canvasAdapter.detect('https://stanford.instructure.com')).toBe(true);
    expect(canvasAdapter.detect('https://canvas.university.edu')).toBe(true);
    expect(canvasAdapter.detect('https://portal.uni.edu', 'https://portal.uni.edu/courses/42/assignments')).toBe(true);
    const mockCanvasDoc = { querySelector: (sel: string) => (sel.includes('.ic-DashboardCard') ? {} : null) } as unknown as Document;
    expect(canvasAdapter.detect('https://portal.uni.edu', 'https://portal.uni.edu/dashboard', mockCanvasDoc)).toBe(true);

    const store = installMockChrome({
      bbs_user_courses: [],
      bbs_tasks: [],
      bbs_profile: { universityId: 'global-us-4', updatedAt: '2026-12-01T00:00:00.000Z' }
    });

    const futureDue = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const u = new URL(String(input), 'https://demo.instructure.com');
      const full = `${u.pathname}${u.search}`;

      if (u.pathname === '/api/v1/users/self/profile') {
        return new Response(JSON.stringify({ id: 77, name: 'Tariq Hassan', sis_user_id: 'U998877', primary_email: 'tariq@uni.edu' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      if (full === '/api/v1/courses?enrollment_state=active&include[]=term&per_page=100') {
        return new Response(
          JSON.stringify([{ id: 101, name: 'CS 101 Data Structures', course_code: 'CS101' }, { id: 999, name: 'Locked', access_restricted_by_date: true }]),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              Link: '<https://demo.instructure.com/api/v1/courses?page=2&per_page=100>; rel="next"'
            }
          }
        );
      }
      if (full === '/api/v1/courses?page=2&per_page=100') {
        return new Response(JSON.stringify([{ id: 102, name: 'MATH 204 Linear Algebra', course_code: 'MATH204' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json', Link: '<https://evil.example/api>; rel="next"' }
        });
      }
      if (u.pathname === '/api/v1/courses/101/assignments') {
        return new Response(JSON.stringify([
          {
            id: 501,
            name: 'Binary Tree Lab 1',
            due_at: futureDue,
            points_possible: 20,
            description: '<p>Implement AVL tree rotation</p>',
            submission: { workflow_state: 'graded', score: 18, graded_at: '2026-12-13T10:00:00Z' }
          },
          {
            id: 502,
            name: 'Homework 2',
            due_at: futureDue,
            points_possible: 10,
            submission: { workflow_state: 'submitted', submitted_at: '2026-12-14T02:00:00Z' }
          }
        ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (u.pathname === '/api/v1/courses/102/assignments') {
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (u.pathname.endsWith('/discussion_topics')) {
        return new Response(JSON.stringify([
          {
            id: 801,
            title: 'Midterm Room Announcement',
            message: '<p>CS101 Midterm is on Jan 15, 2027 at 10:00 AM in Hall C3.</p>',
            posted_at: '2026-12-12T08:00:00Z',
            author: { display_name: 'Dr. Noor' },
            html_url: 'https://demo.instructure.com/courses/101/discussion_topics/801'
          }
        ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await runHttpPortalScan({ origin: 'https://demo.instructure.com/courses', refreshExam: false });
    expect(res.ok).toBe(true);
    expect(res.lmsId).toBe('canvas');
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('evil.example'), expect.anything());
    expect(store.bbs_profile?.studentName).toBe('Tariq Hassan');
    expect(store.bbs_user_courses.some((c: any) => c.courseCode === 'CS101')).toBe(true);
    expect(store.bbs_user_courses.some((c: any) => c.courseCode === 'MATH204')).toBe(true);
    const labTask = store.bbs_tasks.find((t: any) => t.title === 'Binary Tree Lab 1');
    expect(labTask).toBeTruthy();
    expect(labTask.score).toBe(18);
    expect(labTask.maxScore).toBe(20);
    const hwTask = store.bbs_tasks.find((t: any) => t.title === 'Homework 2');
    expect(hwTask?.submissionStatus).toBe('submitted');
    expect(hwTask?.score).toBeUndefined();

    // Expired session
    const expiredSnap = await canvasAdapter.scanHttp({
      origin: 'https://demo.instructure.com',
      fetchFn: async () => new Response('Unauthorized', { status: 401 })
    });
    expect(expiredSnap.sources.session).toBe('expired');
  });

  it('MoodleAdapter reads sesskey, AJAX courses/events, HTML user-grade table, HTML fallback, and login redirect', async () => {
    expect(moodleAdapter.detect('https://moodle.university.edu')).toBe(true);
    expect(moodleAdapter.detect('https://learn.uni.edu', 'https://learn.uni.edu/my/courses.php')).toBe(true);

    const futureUnix = Math.floor(Date.now() / 1000) + 5 * 86400;
    const snap = await moodleAdapter.scanHttp({
      origin: 'https://moodle.university.edu',
      fetchFn: async (path: string) => {
        if (path === '/my/') {
          return new Response(
            `<html><script>M.cfg={"sesskey":"abcXYZ123","fullname":"Salma Omar"};</script><body><span class="usertext">Salma Omar</span></body></html>`,
            { status: 200, headers: { 'Content-Type': 'text/html' } }
          );
        }
        if (path.includes('core_course_get_enrolled_courses_by_timeline_classification')) {
          return new Response(JSON.stringify([{ error: false, data: { courses: [{ id: 12, fullname: 'PHYS105 Mechanics', shortname: 'PHYS105' }] } }]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        if (path.includes('core_calendar_get_action_events_by_timesort')) {
          return new Response(JSON.stringify([{
            error: false,
            data: { events: [{ id: 91, name: 'Quiz 2 Due', timesort: futureUnix, modulename: 'quiz', course: { id: 12, fullname: 'PHYS105 Mechanics', shortname: 'PHYS105' } }] }
          }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (path.includes('/grade/report/user/index.php?id=12')) {
          return new Response(`
            <table class="user-grade"><tbody>
              <tr><th class="column-itemname">Lab 1 Report</th><td class="column-grade">17.5</td><td class="column-range">0–20</td><td class="column-percentage">87.5 %</td></tr>
              <tr><th class="column-itemname">Course total</th><td class="column-grade">87.5</td><td class="column-range">0–100</td></tr>
            </tbody></table>`, { status: 200, headers: { 'Content-Type': 'text/html' } });
        }
        return new Response('Not found', { status: 404 });
      }
    });

    expect(snap.sources.session).toBe('ok');
    expect(snap.userProfile?.studentName).toBe('Salma Omar');
    expect(snap.courses.get('12')?.code).toBe('PHYS105');
    expect(snap.directTasks[0]?.title).toBe('Quiz 2 Due');
    expect(snap.directTasks[0]?.type).toBe('quiz');
    expect(snap.submissionUpdates).toHaveLength(1);
    expect(snap.submissionUpdates[0].score).toBe(17.5);
    expect(snap.submissionUpdates[0].maxScore).toBe(20);

    // HTML course link fallback & login expiration check
    const htmlFallbackSnap = await moodleAdapter.scanHttp({
      origin: 'https://moodle.university.edu',
      fetchFn: async (path: string) => {
        if (path === '/my/') {
          return new Response(`<html><body><a href="/course/view.php?id=55">BIO201 Cell Biology</a></body></html>`, {
            status: 200,
            headers: { 'Content-Type': 'text/html' }
          });
        }
        return new Response('', { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
    });
    expect(htmlFallbackSnap.courses.get('55')?.code).toBe('BIO201');

    const loginSnap = await moodleAdapter.scanHttp({
      origin: 'https://moodle.university.edu',
      fetchFn: async () => new Response('<form id="login" action="/login/index.php"></form>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' }
      })
    });
    expect(loginSnap.sources.session).toBe('expired');
  });

  it('BrightspaceAdapter detects D2L portals, negotiates Valence versions, and reads enrollments/deadlines/grades/news', async () => {
    expect(brightspaceAdapter.detect('https://uni.brightspace.com')).toBe(true);
    expect(brightspaceAdapter.detect('https://d2l.uni.edu/d2l/home')).toBe(true);

    const futureDue = new Date(Date.now() + 2 * 86400 * 1000).toISOString();
    const snap = await brightspaceAdapter.scanHttp({
      origin: 'https://uni.brightspace.com',
      fetchFn: async (path: string) => {
        if (path.includes('/lp/1.43/')) return new Response('Not found', { status: 404 });
        if (path === '/d2l/api/lp/1.35/users/whoami') {
          return new Response(JSON.stringify({ Identifier: '501', FirstName: 'Lina', LastName: 'Kareem', UniqueName: 'lkareem' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        if (path === '/d2l/api/lp/1.35/enrollments/myenrollments/') {
          return new Response(JSON.stringify({
            Items: [
              { Access: { IsActive: true }, OrgUnit: { Id: 3001, Code: 'ENG102', Name: 'Academic Writing', Type: { Code: 'Course Offering' } } },
              { Access: { IsActive: true }, OrgUnit: { Id: 1, Code: 'ORG', Name: 'University Root', Type: { Code: 'Organization' } } }
            ]
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (path.startsWith('/d2l/api/le/1.70/calendar/events/myEvents/')) {
          return new Response(JSON.stringify([{ CalendarEventId: 10, OrgUnitId: 3001, Title: 'Essay Outline', EndDateTime: futureDue }]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        if (path === '/d2l/api/le/1.70/3001/dropbox/folders/') {
          return new Response(JSON.stringify([{ Id: 88, Name: 'Final Essay', DueDate: futureDue }]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        if (path === '/d2l/api/le/1.70/3001/grades/values/myGradeValues/') {
          return new Response(JSON.stringify([{ GradeObjectIdentifier: 'g9', GradeObjectName: 'Essay Outline', PointsNumerator: 9, PointsDenominator: 10 }]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        if (path === '/d2l/api/le/1.70/3001/news/') {
          return new Response(JSON.stringify([{ Id: 7, Title: 'Peer Review Friday', Body: { Html: '<p>Bring two copies</p>' }, StartDate: '2026-12-13T09:00:00Z' }]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        return new Response('{}', { status: 404 });
      }
    });

    expect(snap.sources.session).toBe('ok');
    expect(snap.userProfile?.studentName).toBe('Lina Kareem');
    expect(snap.courses.size).toBe(1);
    expect(snap.courses.get('3001')?.code).toBe('ENG102');
    expect(snap.directTasks.map(t => t.title)).toEqual(['Essay Outline', 'Final Essay']);
    expect(snap.submissionUpdates[0].score).toBe(9);
    expect(snap.submissionUpdates[0].maxScore).toBe(10);
    expect(snap.courseAnnouncements[0]?.contentText).toBe('Bring two copies');
  });

  it('gives user-trained SiteRecipes priority over built-in Canvas/Moodle/Brightspace adapters on the same origin', async () => {
    const overrideRecipe: SiteRecipe = {
      schemaVersion: 1,
      id: 'recipe_custom.instructure.com',
      host: 'custom.instructure.com',
      name: 'Custom Override',
      kind: 'json_api',
      courses: { mode: 'json_api', method: 'GET', pathTemplate: '/custom/courses', map: { idField: 'id', nameField: 'name' } },
      confirmedByUser: true,
      createdAt: '2026-12-14T00:00:00Z',
      updatedAt: '2026-12-14T00:00:00Z'
    };

    await syncLoadedRecipesToRegistry([overrideRecipe]);
    expect(resolveLmsAdapter('https://custom.instructure.com')?.id).toBe('recipe:custom.instructure.com');
    expect(resolveLmsAdapter('https://other.instructure.com')?.id).toBe('canvas');
  });

  it('provides global grading scale presets (US, Canada, UK Honours, ECTS, Australia) with accurate GPA calculation', () => {
    for (const g of GLOBAL_SCALE_PRESETS) {
      const mins = g.gradeScale.map(r => r.min);
      expect([...mins].sort((a, b) => b - a)).toEqual(mins);
      expect(mins[mins.length - 1]).toBe(0);
      expect(g.gradeScale[0].points).toBeGreaterThanOrEqual(4);
      expect(g.gradeScale[0].points).toBeLessThanOrEqual(100);
      expect(sanitizeProfile({ universityId: g.id, updatedAt: '2026-12-14T00:00:00Z' })?.universityId).toBe(g.id);
    }

    const us = getUniversity('global-us-4');
    const ca = getUniversity('global-canada-4');
    const uk = getUniversity('global-uk-honours');
    const ects = getUniversity('global-europe-ects');
    const au = getUniversity('global-australia-4');

    expect([us, ca, uk, ects, au].every(u => u.id !== 'other')).toBe(true);
    const syllabi = [{ courseName: 'History', courseCodePattern: /history/i, creditHours: 3, components: [] }];
    const task = (score: number): any => ({ id: 't1', title: 'Exam', type: 'exam', courseName: 'History', weight: 100, submissionStatus: 'graded', score, maxScore: 100 });

    expect(buildGpaSummary([task(72)], syllabi, uk.gradeScale).courses[0].letter).toBe('1st');
    expect(buildGpaSummary([task(72)], syllabi, uk.gradeScale).gpa).toBe(4.0);
    expect(buildGpaSummary([task(86)], syllabi, ca.gradeScale).gpa).toBe(3.9);
    expect(buildGpaSummary([task(91)], syllabi, us.gradeScale).courses[0].letter).toBe('A-');
    expect(buildGpaSummary([task(55)], syllabi, ects.gradeScale).courses[0].letter).toBe('E');
    expect(buildGpaSummary([task(86)], syllabi, au.gradeScale).courses[0].letter).toBe('HD');
  });

  it('auto-detects grading schemes from Canvas & Brightspace without overwriting custom user scales', async () => {
    const canvasSnap = await canvasAdapter.scanHttp({
      origin: 'https://gaf.instructure.com',
      fetchFn: async (path: string) => {
        if (path === '/api/v1/users/self/profile') {
          return new Response(JSON.stringify({ id: 5, name: 'Omar Adel' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (path.startsWith('/api/v1/courses?')) {
          return new Response(
            JSON.stringify([{
              id: 201,
              name: 'UK Honours Software',
              course_code: 'SW101',
              grading_scheme: [['1st', 0.7], ['2:1', 0.6], ['2:2', 0.5], ['3rd', 0.4], ['F', 0]]
            }]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
    });
    expect(canvasSnap.detectedGradeScale?.map(r => r.letter)).toEqual(['1st', '2:1', '2:2', '3rd', 'F']);
    expect(canvasSnap.detectedGradeScale?.[0].min).toBe(70);

    const bsSnap = await brightspaceAdapter.scanHttp({
      origin: 'https://d2l.example.edu',
      fetchFn: async (path: string) => {
        if (path.includes('/users/whoami')) return new Response(JSON.stringify({ Identifier: '9', UniqueName: 'nada' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        if (path.includes('/enrollments/myenrollments')) {
          return new Response(JSON.stringify({ Items: [{ OrgUnit: { Id: 88, Name: 'Math', Code: 'M101', Type: { Code: 'Course Offering' } }, Access: { IsActive: true } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (path.includes('/grades/schemes/')) {
          return new Response(JSON.stringify([{
            Id: 1,
            Name: 'Uni Scheme',
            Ranges: [{ Symbol: 'A', PercentStart: 92 }, { Symbol: 'B', PercentStart: 82 }, { Symbol: 'C', PercentStart: 72 }, { Symbol: 'F', PercentStart: 0 }]
          }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
    });
    expect(bsSnap.detectedGradeScale?.[0].letter).toBe('A');
    expect(bsSnap.detectedGradeScale?.[0].min).toBe(92);

    const store = installMockChrome({
      bbs_profile: { universityId: 'other', updatedAt: '2026-12-10T00:00:00.000Z' }
    });
    expect(await saveDetectedGradeScale(canvasSnap.detectedGradeScale, 'gaf.instructure.com', 'canvas')).toBe(true);
    expect(store.bbs_profile?.gradeScaleSource).toBe('detected');

    store.bbs_profile = {
      universityId: 'other',
      gradeScale: [{ letter: 'A', min: 95, points: 4 }, { letter: 'B', min: 85, points: 3 }, { letter: 'F', min: 0, points: 0 }],
      gradeScaleSource: 'custom',
      updatedAt: '2026-12-14T00:00:00.000Z'
    };
    expect(await saveDetectedGradeScale(canvasSnap.detectedGradeScale, 'gaf.instructure.com', 'canvas')).toBe(false);
    expect(store.bbs_profile.gradeScale[0].min).toBe(95);
  });
});
