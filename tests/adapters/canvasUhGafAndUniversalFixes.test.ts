// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { DeadlineTask } from '../../src/types';
import {
  canvasAdapter,
  brightspaceAdapter,
  moodleAdapter,
  resetRegisteredAdaptersForTests
} from '../../src/adapters';
import { buildCourseMeta, looksLikeCourseIdOrCodeOnly, normalizePortalDate } from '../../src/adapters/adapterUtils';
import { hasValidAcademicCourseCode, parseCourseDetails } from '../../src/core/courseHelper';
import { buildCalibrationCourseDrafts, renderCalibrationCourseCardHtml } from '../../src/core/calibrationWizard';
import { compileCoursePattern, userCoursesToSyllabi } from '../../src/core/userCourses';
import { discoverAndExtractPortalSyllabi } from '../../src/scan/portalSyllabusDiscovery';
import { runScanPipeline, emptyCheckpoint } from '../../src/scan/scanPipeline';
import { buildMarksSummary } from '../../src/utils/marks/marks';
import { buildGpaSummary } from '../../src/utils/marks/gpa';
import { applySubmissionUpdates } from '../../src/utils/marks/gradebook';
import { autoRegisterDiscoveredCourses } from '../../src/utils/storage/coursesStorage';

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

describe('UH-GAF Canvas, International Codes, Dates, Marks & Universal Calibration Fixes', () => {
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

  it('parses UK level-prefixed module codes (4COM1042) and hyphenated course names without turning them into raw IDs', () => {
    expect(hasValidAcademicCourseCode('4COM1042')).toBe(true);
    expect(hasValidAcademicCourseCode('4COM1042-0901-2026')).toBe(true);
    expect(looksLikeCourseIdOrCodeOnly('4COM1042-0901-2026')).toBe(true);
    expect(looksLikeCourseIdOrCodeOnly('Object-Oriented Programming')).toBe(false);

    const parsed = parseCourseDetails('4COM1042-0901-2026 Object-Oriented Programming');
    expect(parsed.code).toBe('4COM1042');
    expect(parsed.name).toBe('Object-Oriented Programming');

    // Enriches code-only API course names using Dashboard Card long/original titles
    const meta = buildCourseMeta('4COM1042-0901-2026', '4COM1042', ['Introduction to Programming & Design']);
    expect(meta.code).toBe('4COM1042');
    expect(meta.name).toBe('Introduction to Programming & Design');

    // Section-suffixed codes compile patterns matching stripped base codes cleanly
    const pattern = compileCoursePattern({
      id: 'c_uh',
      courseCode: '4COM1042-0901-2026',
      courseName: 'Software Engineering',
      colorHex: '#2563eb',
      aliases: [],
      scheduleSlots: [],
      syllabus: []
    });
    expect(pattern.test('4COM1042 Coursework 1')).toBe(true);
  });

  it('keeps Canvas portal wall-clock calendar dates (Europe/London 23:59Z) on the exact displayed calendar day and prevents UTC midnight shifts', () => {
    // 23:59:59Z in Europe/London on Dec 18 would normally roll to Dec 19 in Egypt (UTC+2);
    // normalizePortalDate projects the portal's displayed wall-clock day/time onto local calendar time.
    const iso = normalizePortalDate('2026-12-18T23:59:59Z', { timeZone: 'Europe/London' });
    const d = new Date(iso);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(11);
    expect(d.getDate()).toBe(18);
    expect(d.getHours()).toBe(23);
    expect(d.getMinutes()).toBe(59);

    // Date-only and UK DD/MM/YYYY inputs never fail or shift backward
    const dateOnly = new Date(normalizePortalDate('2026-11-20', { defaultEndOfDay: true }));
    expect(dateOnly.getFullYear()).toBe(2026);
    expect(dateOnly.getMonth()).toBe(10);
    expect(dateOnly.getDate()).toBe(20);

    const ukSlash = new Date(normalizePortalDate('18/12/2026 14:30'));
    expect(ukSlash.getFullYear()).toBe(2026);
    expect(ukSlash.getMonth()).toBe(11);
    expect(ukSlash.getDate()).toBe(18);
    expect(ukSlash.getHours()).toBe(14);
  });

  it('recovers real Canvas course names from dashboard_cards/HTML, loads marks from students/submissions and /grades HTML, and renders Marks tab', async () => {
    const store = installMockChrome({
      bbs_user_courses: [
        {
          id: 'course_legacy_id',
          courseCode: '4COM1042-0901-2026',
          courseName: '4COM1042-0901-2026',
          colorHex: '#2563eb',
          aliases: [],
          scheduleSlots: [],
          syllabus: []
        }
      ],
      bbs_tasks: [
        {
          id: 'canvas_a_401_901',
          courseCode: '4COM1042',
          courseName: '4COM1042-0901-2026',
          title: 'Coursework 1',
          description: '',
          dueDate: '2026-12-21T01:59:59.000Z',
          hasSpecificTime: true,
          timeSource: 'explicit',
          type: 'assignment',
          priority: 'medium',
          status: 'pending',
          sourceSnippet: 'Canvas Assignments',
          confidence: 0.98,
          extractedBy: 'local',
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z'
        }
      ],
      bbs_profile: { universityId: 'global-uk-honours', updatedAt: '2026-12-01T00:00:00.000Z' }
    });

    const snap = await canvasAdapter.scanHttp({
      origin: 'https://gaf.instructure.com',
      fetchFn: async (path: string) => {
        if (path === '/api/v1/users/self/profile') {
          return new Response(JSON.stringify({ id: 9, name: 'Omar Khaled', time_zone: 'Europe/London' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        if (path.startsWith('/api/v1/courses?enrollment_state=active')) {
          return new Response(JSON.stringify([
            { id: 401, name: '4COM1042-0901-2026', course_code: '4COM1042-0901-2026', time_zone: 'Europe/London' },
            { id: 402, name: '402', course_code: '5COM2001', time_zone: 'Europe/London' }
          ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (path === '/api/v1/dashboard/dashboard_cards') {
          return new Response(JSON.stringify([
            { id: 401, originalName: 'Human-Computer Interaction', longName: '4COM1042 Human-Computer Interaction', courseCode: '4COM1042' }
          ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (path === '/courses/402') {
          return new Response(
            '<html><head><title>Algorithms & Data Structures: Home</title></head><body><a href="/courses/402"><span class="ellipsible">Algorithms &amp; Data Structures</span></a></body></html>',
            { status: 200, headers: { 'Content-Type': 'text/html' } }
          );
        }
        if (path.includes('/courses/401/assignments')) {
          return new Response(JSON.stringify([
            {
              id: 901,
              name: 'Coursework 1',
              due_at: '2026-12-18T23:59:59Z',
              all_dates: [{ base: false, due_at: '2026-12-22T23:59:59Z' }],
              points_possible: 25
            }
          ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        // Submission omitted from /assignments above, returned on /students/submissions as a percentage grade
        if (path.includes('/courses/401/students/submissions')) {
          return new Response(JSON.stringify([
            {
              assignment_id: 901,
              workflow_state: 'complete',
              entered_score: 21,
              grade: '84%',
              graded_at: '2026-12-15T12:00:00Z',
              assignment: { id: 901, name: 'Coursework 1', points_possible: 25, due_at: '2026-12-22T23:59:59Z' }
            }
          ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (path.includes('/courses/402/assignments') || path.includes('/courses/402/students/submissions')) {
          return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        // Course 402 restricts REST grades -> falls back cleanly to /courses/402/grades HTML table
        if (path === '/courses/402/grades') {
          return new Response(`
            <table id="grades_summary">
              <tr id="submission_77" class="student_assignment assignment_graded">
                <th class="title"><a href="/courses/402/assignments/77">Midterm Practical Exam</a></th>
                <td class="due">15 Dec by 23:59</td>
                <td class="assignment_score"><span class="grade">36</span> / 40</td>
              </tr>
            </table>`, { status: 200, headers: { 'Content-Type': 'text/html' } });
        }
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
    });

    // Course 401 healed from dashboard card; Course 402 healed from HTML breadcrumb
    expect(snap.courses.get('401')?.name).toBe('Human-Computer Interaction');
    expect(snap.courses.get('401')?.code).toBe('4COM1042');
    expect(snap.courses.get('402')?.name).toBe('Algorithms & Data Structures');
    expect(snap.courses.get('402')?.code).toBe('5COM2001');

    // Effective override due date Dec 22 honored (no Cairo shift onto Dec 23)
    const cw1 = snap.directTasks.find(t => t.id === 'canvas_a_401_901')!;
    const cwDue = new Date(cw1.dueDate);
    expect(cwDue.getMonth()).toBe(11);
    expect(cwDue.getDate()).toBe(22);

    // Register courses upgrades legacy placeholder course name
    const upgradedCourses = await autoRegisterDiscoveredCourses(snap.discoveredCourses || []);
    expect(upgradedCourses.find(c => c.id === 'course_legacy_id')?.courseName).toBe('Human-Computer Interaction');

    // Run full scan pipeline -> heals stored dueDate, applies submission mark & HTML fallback mark
    await runScanPipeline({
      streamAnnouncements: [],
      courseAnnouncements: snap.courseAnnouncements,
      directTasks: snap.directTasks,
      submissionUpdates: snap.submissionUpdates,
      discoveredCourses: snap.discoveredCourses,
      gradebook: {
        expired: false,
        courses: snap.courses.size,
        coursesRead: snap.sources.gradebook.ok,
        skipped: snap.skippedGrades
      },
      checkpoint: emptyCheckpoint(),
      fullRescan: true,
      isInteractive: () => false,
      lmsName: 'Canvas'
    });

    const savedTasks = store.bbs_tasks as DeadlineTask[];
    const savedCw = savedTasks.find((t: DeadlineTask) => t.id === 'canvas_a_401_901')!;
    expect(new Date(savedCw.dueDate).getDate()).toBe(22);
    expect(savedCw.submissionStatus).toBe('graded');
    expect(savedCw.score).toBe(21);
    expect(savedCw.maxScore).toBe(25);

    // Explicit exam mark in the future is NOT dropped when directly linked from LMS submission
    const midTask = savedTasks.find((t: DeadlineTask) => /Midterm Practical Exam/i.test(t.title))!;
    expect(midTask).toBeTruthy();
    expect(midTask.score).toBe(36);
    expect(midTask.maxScore).toBe(40);

    // Both courses render cleanly in Marks tab & GPA calculation
    const syllabi = userCoursesToSyllabi(store.bbs_user_courses);
    const marks = buildMarksSummary(savedTasks, syllabi);
    expect(marks.gradedCount).toBe(2);
    const gpa = buildGpaSummary(savedTasks, syllabi);
    expect(gpa.courses.some(c => c.courseName === 'Human-Computer Interaction' && c.percent === 84)).toBe(true);
  });

  it('discovers Canvas assignment_groups weights and syllabus_body class timings universally during calibration', async () => {
    const res = await discoverAndExtractPortalSyllabi({
      origin: 'https://gaf.instructure.com',
      ai: null,
      allowLocalFallback: true,
      fetchFn: async (path: string) => {
        if (path.startsWith('/api/v1/courses?enrollment_state=active')) {
          return new Response(JSON.stringify([
            {
              id: 401,
              name: '4COM1042-0901-2026',
              course_code: '4COM1042',
              syllabus_body: '<p>4COM1042 Software Engineering</p><p>Credit Hours: 3</p><p>Mon Wed 10:00 - 11:30 B2-204</p>'
            }
          ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (path === '/api/v1/dashboard/dashboard_cards') {
          return new Response(JSON.stringify([
            { id: 401, originalName: 'Software Engineering', courseCode: '4COM1042' }
          ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (path.includes('/assignment_groups')) {
          return new Response(JSON.stringify([
            {
              id: 1,
              name: 'Quizzes',
              group_weight: 20,
              rules: { drop_lowest: 1 },
              assignments: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }]
            },
            { id: 2, name: 'Final Project', group_weight: 80, assignments: [{ id: 6 }] }
          ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
    });

    expect(res.ok).toBe(true);
    expect(res.courses).toHaveLength(1);
    expect(res.courses[0].courseName).toBe('Software Engineering');
    expect(res.courses[0].scheduleSlots).toHaveLength(1);
    expect(res.courses[0].syllabus[0]).toMatchObject({ name: 'Quizzes', totalWeight: 20, count: 4, outOf: 5 });

    // Calibration UI renders "Detected" when timings & breakdown exist, vs "Confirm timings" when missing
    const drafts = buildCalibrationCourseDrafts(
      [{ id: 'c1', courseCode: '4COM1042', courseName: '4COM1042', colorHex: '#2563eb', aliases: [], scheduleSlots: [], syllabus: [] }],
      res.courses
    );
    const verifiedHtml = renderCalibrationCourseCardHtml(drafts[0], 0, 'en');
    expect(verifiedHtml).toContain('Detected');
    const unverifiedHtml = renderCalibrationCourseCardHtml(
      { id: 'c2', courseCode: '5COM2001', courseName: 'Networks', colorHex: '#2563eb', aliases: [], scheduleSlots: [], syllabus: [] },
      0,
      'en'
    );
    expect(unverifiedHtml).toContain('Confirm timings');
    expect(unverifiedHtml).toContain('Confirm distribution');
  });

  it('handles Moodle, Brightspace, and direct early exam marks cleanly without dropping valid grades', () => {
    const examTasks: DeadlineTask[] = [
      {
        id: 'd2l_db_3001_88',
        courseCode: 'ENG102',
        courseName: 'Academic Writing',
        title: 'Final Essay Exam',
        description: '',
        dueDate: new Date(Date.now() + 7 * 86400 * 1000).toISOString(),
        hasSpecificTime: true,
        type: 'exam' as const,
        priority: 'high' as const,
        status: 'pending' as const,
        sourceSnippet: 'Brightspace',
        confidence: 0.96,
        extractedBy: 'local' as const,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z'
      }
    ];
    const changed = applySubmissionUpdates(examTasks, [
      {
        courseCode: 'ENG102',
        courseName: 'Academic Writing',
        title: 'Final Essay Exam',
        submissionStatus: 'graded',
        score: 45,
        maxScore: 50,
        sourceId: 'd2l_gb_3001_g9'
      }
    ]);
    expect(changed).toBe(1);
    expect(examTasks[0].score).toBe(45);
    expect(moodleAdapter.id).toBe('moodle');
    expect(brightspaceAdapter.id).toBe('brightspace');
  });
});
