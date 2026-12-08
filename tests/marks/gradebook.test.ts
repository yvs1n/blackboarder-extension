import { describe, it, expect } from 'vitest';
import { gradebookToUpdates, applySubmissionUpdates, purgeSyntheticGradebookTasks, isSyntheticGradebookTask, GradebookColumn, GradebookGrade } from '../../src/utils/marks/gradebook';
import { buildMarksSummary, formatScore } from '../../src/utils/marks/marks';
import { evaluateTaskVisibility } from '../../src/rulebook';
import { parseUltraStreamEntries, coreTitle } from '../../src/utils/tasks/streamParser';
import type { DeadlineTask } from '../../src/types';

// Trimmed from Ultra's /learn/api/v1/courses/_87240_1/gradebook/columns and .../grades (English, Oct 2026)
const columns: GradebookColumn[] = [
  { id: '_1902479_1', columnName: 'Attendance', effectiveColumnName: 'Attendance', scoreProviderHandle: 'resource/x-bb-attendance', visible: true, gradesReleased: true, calculationType: 'NON_CALCULATED', possible: 100 },
  { id: '_1919643_1', columnName: 'Topic of a paragraph', effectiveColumnName: 'Topic of a paragraph', scoreProviderHandle: 'resource/x-bb-assessment', visible: true, gradesReleased: true, calculationType: 'NON_CALCULATED', possible: 2 },
  { id: '_1923809_1', columnName: 'Quiz 1', effectiveColumnName: 'Quiz 1', scoreProviderHandle: 'resource/x-bb-assessment', visible: true, gradesReleased: true, calculationType: 'NON_CALCULATED', possible: 5 },
  { id: '_1928045_1', columnName: 'EAP Midterm Exam', effectiveColumnName: 'EAP Midterm Exam', scoreProviderHandle: 'resource/x-bb-assessment', visible: true, gradesReleased: true, calculationType: 'NON_CALCULATED', possible: 20 },
  { id: '_1928745_1', columnName: 'Quiz 2', effectiveColumnName: 'Quiz 2', scoreProviderHandle: 'resource/x-bb-assessment', visible: true, gradesReleased: true, calculationType: 'NON_CALCULATED', possible: 5 }
];
const grades: GradebookGrade[] = [
  { columnId: '_1902479_1', status: 'GRADED', pointsPossible: 100, displayGrade: { score: 84.61538 }, effectiveScore: 84.61538 },
  { columnId: '_1928745_1', status: 'GRADED', pointsPossible: 5, displayGrade: { score: 5 }, effectiveScore: 5 },
  { columnId: '_1923809_1', status: 'GRADED', pointsPossible: 5, displayGrade: { score: 4.5 }, effectiveScore: 4.5 },
  { columnId: '_1928045_1', status: 'GRADED', pointsPossible: 20, displayGrade: { score: 20 }, effectiveScore: 20 },
  { columnId: '_1919643_1', status: 'NEEDS_GRADING', pointsPossible: 2 }
];
const english = { courseName: 'English for Academic Purposes', courseCode: '0202 112' };

function task(id: string, title: string, courseName: string, courseCode = ''): DeadlineTask {
  return { id, title, courseName, courseCode, type: 'quiz', status: 'pending', dueDate: '2026-10-01T10:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z' } as DeadlineTask;
}

describe('reading marks from the Blackboard gradebook', () => {
  it('turns released grades into marks and skips attendance', () => {
    const ups = gradebookToUpdates(columns, grades, english);
    const graded = ups.filter(u => u.submissionStatus === 'graded');
    expect(graded.map(u => u.title).sort()).toEqual(['EAP Midterm Exam', 'Quiz 1', 'Quiz 2']);
    expect(graded.find(u => u.title === 'Quiz 1')?.scoreDisplay).toBe('4.5 / 5 (90%)');
    expect(ups.find(u => u.title === 'Topic of a paragraph')?.submissionStatus).toBe('submitted');
  });

  it('skips hidden, unreleased and calculated (total) columns', () => {
    const cols: GradebookColumn[] = [
      { id: 'a', columnName: 'Hidden', visible: false, possible: 5 },
      { id: 'b', columnName: 'Not released', gradesReleased: false, possible: 5 },
      { id: 'c', columnName: 'Total', calculationType: 'TOTAL', possible: 100 }
    ];
    const gs = ['a', 'b', 'c'].map(columnId => ({ columnId, status: 'GRADED', displayGrade: { score: 1 } }));
    expect(gradebookToUpdates(cols, gs, english)).toEqual([]);
  });

  it('puts each mark on the right course\'s task', () => {
    const tasks = [
      task('eap-q1', 'Quiz 1', 'English for Academic Purposes'),
      task('eap-mid', 'Midterm', 'English for Academic Purposes', 'UOS'),
      task('calc-q1', 'Quiz 1', 'Calculus I for Engineering'),
      task('calc-mid', 'Midterm', 'Calculus I for Engineering')
    ];
    const changed = applySubmissionUpdates(tasks, gradebookToUpdates(columns, grades, english));
    expect(changed).toBe(2);
    expect(tasks.find(t => t.id === 'eap-q1')?.scoreDisplay).toBe('4.5 / 5 (90%)');
    expect(tasks.find(t => t.id === 'eap-mid')?.scoreDisplay).toBe('20 / 20 (100%)');
    expect(tasks.find(t => t.id === 'calc-q1')?.score).toBeUndefined();
    expect(tasks.find(t => t.id === 'calc-mid')?.score).toBeUndefined();
  });

  it('leaves a task alone when its mark has not changed, so scans do not cause needless syncs', () => {
    const tasks = [task('eap-q1', 'Quiz 1', 'English for Academic Purposes')];
    const ups = gradebookToUpdates(columns, grades, english);
    applySubmissionUpdates(tasks, ups);
    const stamp = tasks[0].updatedAt;
    expect(applySubmissionUpdates(tasks, ups)).toBe(0);
    expect(tasks[0].updatedAt).toBe(stamp);
  });
});

describe('gradebook names that differ from task titles', () => {
  const lab = { courseName: 'Physics 1 Lab', courseCode: '1430 116' };
  const col = (id: string, name: string, possible: number): GradebookColumn => ({ id, columnName: name, possible, calculationType: 'NON_CALCULATED' });
  const graded = (id: string, score: number, possible: number): GradebookGrade => ({ columnId: id, status: 'GRADED', pointsPossible: possible, displayGrade: { score } });

  it('decodes "&amp;" so the Physics homework matches its task', () => {
    const ups = gradebookToUpdates([col('a', 'HW2_Phys.1_Cgaps 3 &amp; 4_Fall 2026-2027', 20)], [graded('a', 19.9, 20)], { courseName: 'Physics 1', courseCode: '1430 115' });
    expect(ups[0].title).toBe('HW2_Phys.1_Cgaps 3 & 4_Fall 2026-2027');
    const tasks = [task('hw2', 'HW2_Phys.1_Cgaps 3 & 4_Fall 2026-2027', 'Physics 1')];
    expect(applySubmissionUpdates(tasks, ups)).toBe(1);
    expect(tasks[0].score).toBe(19.9);
    expect(tasks[0].maxScore).toBe(20);
  });

  it('matches lab reports and "2nd Quiz" by their identifying words within the same course', () => {
    const tasks = [
      task('ff', 'Free Fall Exp. - Lab Report', 'Physics 1 Lab', '1430 116'),
      task('md', 'Measuring Density - Lab Report', 'Physics 1 Lab', '1430 116'),
      task('q2', 'Quiz 2', 'Physics 1 Lab'),
      task('calc-q2', 'Quiz 2', 'Calculus I for Engineering')
    ];
    const ups = gradebookToUpdates(
      [col('a', "Free Fall Exp. Student's Lab Report", 10), col('b', "Measuring Density, Student's Lab. Report", 10), col('c', '2nd Quiz (Vector &amp; Free Fall)', 10)],
      [graded('a', 10, 10), graded('b', 0, 10), graded('c', 6.5, 10)],
      lab
    );
    expect(applySubmissionUpdates(tasks, ups)).toBe(3);
    expect(tasks.find(t => t.id === 'ff')?.score).toBe(10);
    expect(tasks.find(t => t.id === 'md')?.score).toBe(0);
    expect(tasks.find(t => t.id === 'q2')?.score).toBe(6.5);
    expect(tasks.find(t => t.id === 'calc-q2')?.score).toBeUndefined();
  });

  it('keeps an already-graded displayGrade score even when a later attempt puts status in NEEDS_GRADING', () => {
    const cols: GradebookColumn[] = [
      { id: '_100_1', columnName: "Projectile Motion student's Lab. Report", possible: 10, calculationType: 'NON_CALCULATED', visible: true, gradesReleased: true }
    ];
    const gs: GradebookGrade[] = [
      { columnId: '_100_1', status: 'NEEDS_GRADING', pointsPossible: 10, displayGrade: { score: 9 }, effectiveScore: 9 }
    ];
    const ups = gradebookToUpdates(cols, gs, lab);
    expect(ups).toHaveLength(1);
    expect(ups[0].submissionStatus).toBe('graded');
    expect(ups[0].score).toBe(9);
  });

  it('parses Ultra stream HTTP JSON entries into direct tasks, announcements, and grade updates', () => {
    const courses = new Map([
      ['_85276_1', { name: 'Physics 1 Lab', code: '1430 116' }],
      ['_87186_1', { name: 'Islamic Culture', code: '0104 100' }],
      ['_84448_1', { name: 'Student Hands-On Orientation', code: '' }]
    ]);
    const payload = {
      sv_streamEntries: [
        {
          providerId: 'bb-nautilus',
          se_courseId: '_85276_1',
          itemSpecificData: {
            title: 'Work-Kinetic Energy Theorem Lab. Report',
            notificationDetails: {
              dueDate: '2026-10-31T19:59:00.000Z',
              eventType: 'AS:DUE'
            }
          }
        },
        {
          providerId: 'bb-announcement',
          se_courseId: '_87186_1',
          se_id: '_555_1',
          itemSpecificData: {
            title: 'Quiz 2 Date',
            notificationDetails: {
              announcementTitle: 'Quiz 2 Date',
              announcementBody: '<p>Quiz 2 will be held on November 5.</p>',
              startDate: '2026-10-25T10:00:00.000Z'
            }
          }
        },
        {
          providerId: 'bb_mygrades',
          se_courseId: '_85276_1',
          se_rhs: 'gradable_item_id=_1903728_1',
          itemSpecificData: {
            title: 'Vectors Exp. Lab Report',
            gradeDetails: {
              displayGradeScore: 8.5,
              pointsPossible: 10,
              calculationType: 'NON_CALCULATED',
              lastGradedDate: '2026-10-20T12:00:00.000Z'
            }
          }
        },
        {
          providerId: 'bb_mygrades',
          se_courseId: '_84448_1',
          itemSpecificData: {
            title: 'Blackboard Orientation Knowledge Check',
            gradeDetails: {
              displayGradeScore: 100,
              pointsPossible: 100,
              calculationType: 'NON_CALCULATED'
            }
          }
        }
      ]
    };
    const res = parseUltraStreamEntries(payload, courses, 'https://elearning.sharjah.ac.ae');
    expect(res.directTasks).toHaveLength(1);
    expect(res.directTasks[0].title).toBe('Work-Kinetic Energy Theorem Lab. Report');
    expect(res.announcements).toHaveLength(1);
    expect(res.announcements[0].title).toBe('Quiz 2 Date');
    expect(res.submissionUpdates).toHaveLength(1);
    expect(res.submissionUpdates[0].title).toBe('Vectors Exp. Lab Report');
    expect(res.submissionUpdates[0].score).toBe(8.5);
  });
});

describe('purgeSyntheticGradebookTasks: purge fake deadlines and deduplicate marks', () => {
  const english = { courseName: 'English for Academic Purposes', courseCode: '0202 112' };

  it('purges synthetic gradebook tasks and transfers marks to matching real tasks', () => {
    const tasks = [
      {
        id: 'ann_midterm_1',
        title: 'Midterm',
        courseName: english.courseName,
        courseCode: english.courseCode,
        type: 'exam' as const,
        status: 'pending' as const,
        dueDate: '2026-10-26T17:00:00.000Z'
      } as DeadlineTask,
      {
        id: 'gbcol_0202112__1928045_1',
        title: 'EAP Midterm Exam',
        courseName: english.courseName,
        courseCode: english.courseCode,
        type: 'exam' as const,
        hasSpecificTime: false,
        extractedBy: 'local' as const,
        status: 'completed' as const,
        submissionStatus: 'graded' as const,
        score: 20,
        maxScore: 20,
        scoreDisplay: '20 / 20 (100%)',
        gradeSourceId: 'gb:_1928045_1',
        createdAt: '2026-10-28T08:00:00.000Z',
        dueDate: '2026-10-28T00:00:00.000Z'
      } as DeadlineTask,
      {
        id: 'stream_assignment_1',
        title: 'Online Assignment 1',
        courseName: english.courseName,
        courseCode: english.courseCode,
        hasSpecificTime: true,
        extractedBy: 'local' as const,
        status: 'pending' as const,
        dueDate: '2026-11-05T23:59:00.000Z'
      } as DeadlineTask
    ];

    const { cleaned, purgedIds } = purgeSyntheticGradebookTasks(tasks);
    expect(purgedIds).toEqual(['gbcol_0202112__1928045_1']);
    expect(cleaned).toHaveLength(2);

    // The real midterm received the 20/20 grade transferred from the synthetic task
    const realMid = cleaned.find(t => t.id === 'ann_midterm_1')!;
    expect(realMid.submissionStatus).toBe('graded');
    expect(realMid.score).toBe(20);
    expect(realMid.maxScore).toBe(20);
    expect(realMid.scoreDisplay).toBe('20 / 20 (100%)');
    expect(realMid.gradeSourceId).toBe('gb:_1928045_1');
    expect(realMid.status).toBe('completed');

    // Real stream task is preserved
    const realCol = cleaned.find(t => t.id === 'stream_assignment_1')!;
    expect(realCol).toBeDefined();
  });

  it('purges all 21 synthetic completed tasks scheduled on 2026-10-28', () => {
    const tasks: DeadlineTask[] = [];
    for (let i = 1; i <= 21; i++) {
      tasks.push({
        id: `gbcol_course_${i}`,
        title: `Assessment Item ${i}`,
        courseName: 'Test Course',
        courseCode: '1000',
        type: 'assignment',
        hasSpecificTime: true,
        extractedBy: 'local',
        status: 'completed',
        submissionStatus: 'graded',
        score: 10,
        maxScore: 10,
        scoreDisplay: '10 / 10',
        gradeSourceId: `gb:_${i}_1`,
        createdAt: '2026-10-28T08:00:00.000Z',
        dueDate: '2026-10-28T09:00:00.000Z'
      } as DeadlineTask);
    }
    // Plus one real announcement task scheduled on 2026-10-29
    tasks.push({
      id: 'ann_real_1',
      title: 'Real Project Due',
      courseName: 'Test Course',
      courseCode: '1000',
      type: 'project',
      hasSpecificTime: true,
      extractedBy: 'local',
      status: 'pending',
      dueDate: '2026-10-29T12:00:00.000Z'
    } as DeadlineTask);

    const { cleaned, purgedIds } = purgeSyntheticGradebookTasks(tasks);
    expect(purgedIds).toHaveLength(21);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0].id).toBe('ann_real_1');
  });
  it('preserves legitimate unannounced gradebook marks and does not purge them', () => {
    const unannounced = {
      id: 'gbcol_test_123',
      title: 'In-Class Quiz 3',
      courseName: 'Test Course',
      courseCode: '1000',
      type: 'quiz' as const,
      hasSpecificTime: false,
      extractedBy: 'local' as const,
      status: 'completed' as const,
      submissionStatus: 'graded' as const,
      score: 9,
      maxScore: 10,
      scoreDisplay: '9 / 10',
      gradeSourceId: 'gb:_123_1',
      sourceSnippet: 'gradebook',
      dueDate: ''
    } as DeadlineTask;

    const { cleaned, purgedIds } = purgeSyntheticGradebookTasks([unannounced]);
    expect(purgedIds).toHaveLength(0);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0].id).toBe('gbcol_test_123');
    expect(cleaned[0].score).toBe(9);
  });

  it('normalizes Arabic ordinals and delivery qualifiers dynamically', () => {
    expect(coreTitle('الواجب الأول')).toBe('assignment1');
    expect(coreTitle('الواجب 1')).toBe('assignment1');
        expect(coreTitle('Online Quiz 1')).toBe('quiz1');
    expect(coreTitle('Quiz 1')).toBe('quiz1');
    expect(coreTitle('In-Class Midterm Exam')).toBe('midterm');
    expect(coreTitle('الامتحان النصفي')).toBe('midterm');
    expect(coreTitle('الامتحان النهائي')).toBe('final');
  });

  it('isSyntheticGradebookTask returns false for unannounced gradebook marks and items with fallback titles', () => {
    const unannounced = {
      id: 'gbcol_0401201_p1',
      title: 'Participation',
      courseName: 'Computer Programming',
      courseCode: '0401201',
      type: 'assignment',
      hasSpecificTime: false,
      extractedBy: 'local',
      status: 'completed',
      submissionStatus: 'graded',
      score: 10,
      maxScore: 10,
      scoreDisplay: '10 / 10 (100%)',
      gradeSourceId: 'gb:_1902479_1',
      sourceSnippet: 'gradebook',
      dueDate: ''
    } as DeadlineTask;

    const item1 = {
      id: 'gbcol_item1',
      title: 'Graded Item',
      courseName: 'Physics 1',
      dueDate: '',
      sourceSnippet: 'gradebook',
      submissionStatus: 'graded',
      score: 5,
      maxScore: 5
    } as DeadlineTask;

    const item2 = {
      id: 'gbcol_item2',
      title: 'Quiz 1 Grade',
      courseName: 'Physics 1',
      dueDate: '',
      sourceSnippet: 'gradebook',
      submissionStatus: 'graded',
      score: 4.5,
      maxScore: 5
    } as DeadlineTask;

    expect(isSyntheticGradebookTask(unannounced)).toBe(false);
    expect(isSyntheticGradebookTask(item1)).toBe(false);
    expect(isSyntheticGradebookTask(item2)).toBe(false);
  });

  it('isSyntheticGradebookTask distinguishes distinct exams in the same or different courses', () => {
    const annMid1 = {
      id: 'ann_mid1',
      title: 'Midterm 1',
      courseName: 'Computer Programming',
      courseCode: '0401201',
      type: 'exam',
      status: 'pending',
      dueDate: '2026-11-01T10:00:00.000Z'
    } as DeadlineTask;

    const gbMid2 = {
      id: 'gbcol_mid2',
      title: 'Midterm 2',
      courseName: 'Computer Programming',
      courseCode: '0401201',
      type: 'exam',
      status: 'completed',
      submissionStatus: 'graded',
      score: 19,
      maxScore: 20,
      dueDate: '2026-11-20T10:00:00.000Z'
    } as DeadlineTask;

    const diffCourseExam = {
      id: 'gbcol_phys_mid',
      title: 'Midterm',
      courseName: 'Physics 1',
      courseCode: '1430115',
      type: 'exam',
      status: 'completed',
      submissionStatus: 'graded',
      score: 25,
      maxScore: 25,
      dueDate: '2026-11-05T10:00:00.000Z'
    } as DeadlineTask;

    // Distinct exam number (Midterm 2 vs Midterm 1) should not be synthetic
    expect(isSyntheticGradebookTask(gbMid2, [annMid1, gbMid2])).toBe(false);
    // Exam in a different course should not be synthetic
    expect(isSyntheticGradebookTask(diffCourseExam, [annMid1, diffCourseExam])).toBe(false);
  });

  it('applySubmissionUpdates preserves marks across substring course names and section codes', () => {
    const tasks: DeadlineTask[] = [{
      id: 't_phys',
      title: 'Lab Report 1',
      courseName: 'Physics 1 - ALL Sections',
      courseCode: '1430115-01',
      type: 'assignment',
      status: 'completed',
      submissionStatus: 'graded',
      score: 10,
      maxScore: 10,
      gradeSourceId: 'gb:_col_phys_1',
      dueDate: '2026-10-15T10:00:00.000Z'
    } as DeadlineTask];

    const updates = [{
      title: 'Lab Report 1',
      courseName: 'Physics 1',
      courseCode: '1430115',
      sourceId: 'gb:_col_phys_1',
      submissionStatus: 'graded' as const,
      score: 10,
      maxScore: 10
    }];

    applySubmissionUpdates(tasks, updates);
    expect(tasks[0].score).toBe(10);
    expect(tasks[0].submissionStatus).toBe('graded');
  });

  it('matches EAP Midterm Exam grade to an announcement titled Midterm worth 25%', () => {
    const annTask: DeadlineTask = {
      id: 'ann_eap_midterm',
      title: 'Midterm worth 25%',
      courseName: 'English for Academic Purposes',
      courseCode: '0202 112',
      type: 'exam',
      status: 'pending',
      dueDate: '2026-10-25T06:00:00.000Z',
      weight: 25,
      weightDisplay: 'worth 25%'
    } as DeadlineTask;

    const updates = gradebookToUpdates(columns, grades, english);
    const midUpdate = updates.find(u => u.title === 'EAP Midterm Exam');
    expect(midUpdate).toBeDefined();

    expect(coreTitle('Midterm worth 25%')).toBe('midterm');
    expect(coreTitle('EAP Midterm Exam')).toBe('midterm');

    const tasks = [annTask];
    applySubmissionUpdates(tasks, [midUpdate!], new Date('2026-10-26T12:00:00Z').getTime());

    expect(tasks[0].score).toBe(20);
    expect(tasks[0].maxScore).toBe(20);
    expect(tasks[0].submissionStatus).toBe('graded');
    expect(tasks[0].status).toBe('completed');
  });

  it('extracts numeric displayGrade.text ("18", "18.5 / 20", "85%") and preserves raw scores when maxScore is omitted', () => {
    const cols: GradebookColumn[] = [
      { id: '_c1', columnName: 'Participation Score', possible: 0, calculationType: 'NON_CALCULATED', visible: true, gradesReleased: true },
      { id: '_c2', columnName: 'Homework 1', calculationType: 'NON_CALCULATED', visible: true, gradesReleased: true },
      { id: '_c3', name: 'Project Milestone', score: { possible: 25 }, calculationType: 'NON_CALCULATED', visible: true, gradesReleased: true }
    ];
    const gs: GradebookGrade[] = [
      { columnId: '_c1', status: 'GRADED', displayGrade: { text: '18' } },
      { columnId: '_c2', status: 'GRADED', displayGrade: { text: '18.5 / 20' } },
      { columnId: '_c3', manualScore: 22 }
    ];
    const ups = gradebookToUpdates(cols, gs, english);
    expect(ups).toHaveLength(3);
    expect(ups.find(u => u.title === 'Participation Score')).toMatchObject({ submissionStatus: 'graded', score: 18, maxScore: undefined, scoreDisplay: '18 pts' });
    expect(ups.find(u => u.title === 'Homework 1')).toMatchObject({ submissionStatus: 'graded', score: 18.5, maxScore: 20 });
    expect(ups.find(u => u.title === 'Project Milestone')).toMatchObject({ submissionStatus: 'graded', score: 22, maxScore: 25 });

    const gbOnlyTask = {
      id: 'gbcol_0202112__c1',
      title: 'Participation Score',
      courseName: 'English for Academic Purposes',
      courseCode: '0202 112',
      dueDate: '',
      hasSpecificTime: false,
      type: 'other',
      priority: 'medium',
      status: 'completed',
      submissionStatus: 'graded',
      score: 18,
      gradeSourceId: 'gb:_c1',
      sourceSnippet: 'gradebook',
      confidence: 1,
      extractedBy: 'local',
      createdAt: '2026-10-20T10:00:00.000Z',
      updatedAt: '2026-10-20T10:00:00.000Z'
    } as DeadlineTask;
    const marks = buildMarksSummary([gbOnlyTask], []);
    expect(marks.gradedCount).toBe(1);
    expect(marks.courses[0].marks[0].score).toBe(18);
    expect(formatScore(18, undefined)).toBe('18 pts');
  });

  it('never hides an already-graded item behind Rulebook quota/makeup suppression', () => {
    const q1 = task('q1', 'Quiz 1', 'Physics 1');
    q1.status = 'completed';
    const q2 = {
      ...task('q2', 'Makeup Quiz 1', 'Physics 1'),
      status: 'completed' as const,
      submissionStatus: 'graded' as const,
      score: 9,
      maxScore: 10
    };
    const dec = evaluateTaskVisibility(q2, [q1, q2]);
    expect(dec.visibility).toBe('active');
    expect(dec.ruleId).toBe('B5.0.2');
  });
});
