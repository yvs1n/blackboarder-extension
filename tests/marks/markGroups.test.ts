import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  isLikelyRollupMarkTitle,
  detectUnorganizedRollupMarks,
  sanitizeMarkGroups,
  buildMarkGroupTree,
  resolveGroupedGpaContribution,
  suggestMembersForMarkGroup,
  buildAutoGroupsForDetectedRollups,
  moveMarkToGroup,
  nestMarkGroup
} from '../../src/core/markGroups';
import { reconcileUnattainableTargetGpa } from '../../src/core/targetGpa';
import { mergeCoursesMarkGroups, mergeForCloudWrite } from '../../src/utils/sync/syncMerge';
import { sanitizeCloudCourses } from '../../src/utils/sync/cloudSanitize';
import { parseCoursesFromJson } from '../../src/core/courseImporter';
import { buildGpaSummary, UOS_GRADE_SCALE } from '../../src/utils/marks/gpa';
import { buildMarksSummary } from '../../src/utils/marks/marks';
import { renderMarksTableHtml } from '../../src/utils/marks/gradesTable';
import { userCoursesToSyllabi } from '../../src/core/userCourses';
import { buildStructuredDeadlineSummary } from '../../src/core/deadlineSummary';
import { confirmDeadlinesWithAi } from '../../src/engine/aiExtractor';
import type { Announcement, DeadlineTask, MarkGroupConfig, UserCourseConfig } from '../../src/types';

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeGradedTask(id: string, title: string, score: number, maxScore: number, type: DeadlineTask['type'] = 'quiz'): DeadlineTask {
  return {
    id,
    courseCode: 'CS201',
    courseName: 'Data Structures',
    title,
    description: 'gradebook',
    dueDate: '',
    hasSpecificTime: false,
    type,
    priority: 'medium',
    status: 'completed',
    submissionStatus: 'graded',
    score,
    maxScore,
    sourceSnippet: 'gradebook',
    confidence: 1,
    extractedBy: 'local',
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z'
  };
}

describe('Nested Mark Groups, Rollup GPA Math & Tabular Marks', () => {
  it('detects professor rollup columns and prompts existing users until organized', () => {
    expect(isLikelyRollupMarkTitle('Out of 55')).toBe(true);
    expect(isLikelyRollupMarkTitle('CourseWork_with_Bonus')).toBe(true);
    expect(isLikelyRollupMarkTitle('CourseWork_without_Bonus')).toBe(true);
    expect(isLikelyRollupMarkTitle('Quizzes Average')).toBe(true);
    expect(isLikelyRollupMarkTitle('HW Average')).toBe(true);
    expect(isLikelyRollupMarkTitle('Quiz 1')).toBe(false);
    expect(isLikelyRollupMarkTitle('Midterm')).toBe(false);

    const tasks: DeadlineTask[] = [
      makeGradedTask('q1', 'Quiz 1', 21, 25, 'quiz'),
      makeGradedTask('q2', 'Quiz 2', 15, 25, 'quiz'),
      makeGradedTask('cw', 'CourseWork_with_Bonus', 22, 25, 'other'),
      makeGradedTask('out55', 'Out of 55', 48, 55, 'other')
    ];
    const course: UserCourseConfig = {
      id: 'cs201',
      courseCode: 'CS201',
      courseName: 'Data Structures',
      creditHours: 3,
      colorHex: '#18181b',
      aliases: [],
      scheduleSlots: [],
      syllabus: [{ id: 'qz', name: 'Quizzes', type: 'quiz', totalWeight: 25, count: 2 }]
    };
    const syllabi = userCoursesToSyllabi([course]);
    const summary = buildMarksSummary(tasks, syllabi);
    const detected = detectUnorganizedRollupMarks(summary.courses[0].marks, []);
    expect(detected.map(m => m.id)).toEqual(expect.arrayContaining(['cw', 'out55']));

    const html = renderMarksTableHtml(summary.courses[0], course, 'en');
    expect(html).toContain('marks-rollup-prompt');
    expect(html).toContain('marks-table-head');
    expect(html).toContain('Assessment');
    expect(html).toContain('Score');
  });

  it('computes nested groups (Quizzes + HW inside Coursework / Out of 55) without double-counting', () => {
    const tasks: DeadlineTask[] = [
      makeGradedTask('q1', 'Quiz 1', 20, 25, 'quiz'),
      makeGradedTask('q2', 'Quiz 2', 25, 25, 'quiz'),
      makeGradedTask('qavg', 'Quizzes Average', 22.5, 25, 'other'),
      makeGradedTask('hw1', 'HW 1', 10, 10, 'assignment'),
      makeGradedTask('hwavg', 'HW Average', 10, 10, 'other'),
      makeGradedTask('mid', 'Midterm', 26, 30, 'exam'),
      makeGradedTask('out55', 'Out of 55', 48, 55, 'other')
    ];

    const groups: MarkGroupConfig[] = [
      { id: 'g_root', name: 'Out of 55', rollupMarkId: 'out55', weight: 55, memberMarkIds: ['mid'] },
      { id: 'g_qz', name: 'Quizzes Average', rollupMarkId: 'qavg', weight: 15, parentGroupId: 'g_root', memberMarkIds: ['q1', 'q2'] },
      { id: 'g_hw', name: 'HW Average', rollupMarkId: 'hwavg', weight: 10, parentGroupId: 'g_root', memberMarkIds: ['hw1'] }
    ];

    const course: UserCourseConfig = {
      id: 'cs201',
      courseCode: 'CS201',
      courseName: 'Data Structures',
      creditHours: 3,
      colorHex: '#18181b',
      aliases: [],
      scheduleSlots: [],
      syllabus: [
        { id: 'qz', name: 'Quizzes', type: 'quiz', totalWeight: 15, count: 2 },
        { id: 'hw', name: 'Homework', type: 'assignment', totalWeight: 10, count: 1 },
        { id: 'mid', name: 'Midterm', type: 'exam', totalWeight: 30, count: 1 },
        { id: 'fin', name: 'Final Exam', type: 'exam', totalWeight: 45, count: 1 }
      ],
      markGroups: groups
    };

    const contrib = resolveGroupedGpaContribution(tasks, groups, 100);
    expect(contrib.gradedWeight).toBe(55);
    expect(contrib.earnedWeight).toBe(48);
    expect(contrib.consumedIds.has('q1')).toBe(true);
    expect(contrib.consumedIds.has('hwavg')).toBe(true);
    expect(contrib.consumedIds.has('mid')).toBe(true);

    const syllabi = userCoursesToSyllabi([course]);
    const gpa = buildGpaSummary(tasks, syllabi, UOS_GRADE_SCALE);
    expect(gpa.courses[0].gradedWeight).toBe(55);
    expect(gpa.courses[0].earnedWeight).toBe(48);
    expect(gpa.courses[0].percent).toBe(87.3);

    const marksSummary = buildMarksSummary(tasks, syllabi);
    const tree = buildMarkGroupTree(marksSummary.courses[0].marks, groups, 100);
    expect(tree.roots).toHaveLength(1);
    expect(tree.roots[0].children).toHaveLength(2);
    expect(tree.ungrouped).toHaveLength(0);

    const html = renderMarksTableHtml(marksSummary.courses[0], course, 'en');
    expect(html).toContain('marks-group-node');
    expect(html).toContain('is-nested-group');
    expect(html).not.toContain('marks-rollup-prompt');
  });

  it('breaks circular parentGroupId chains cleanly during sanitization', () => {
    const clean = sanitizeMarkGroups([
      { id: 'a', name: 'A', parentGroupId: 'b', memberMarkIds: [] },
      { id: 'b', name: 'B', parentGroupId: 'a', memberMarkIds: [] }
    ]);
    expect(clean.some(g => !g.parentGroupId)).toBe(true);
  });

  it('preserves local-extracted specifics when AI confirmer omits them and merges summary details', async () => {
    const ann: Announcement = {
      id: 'ann_confirm_1',
      courseCode: 'CS201',
      courseName: 'Data Structures',
      title: 'Midterm Exam Details',
      contentText: 'Midterm Exam on Nov 18, 2026 at 10:00 AM in Room M9-104. Covers Chapters 1 to 4. Closed book, bring student ID.',
      postedAt: '2026-11-10T09:00:00Z',
      sourceUrl: 'https://elearning.sharjah.ac.ae/ultra/stream',
      scannedAt: '2026-11-10T09:05:00Z'
    };
    const localTask: DeadlineTask = {
      id: 't_local',
      announcementId: ann.id,
      courseCode: 'CS201',
      courseName: 'Data Structures',
      title: 'Midterm Exam',
      description: ann.contentText,
      sourceSnippet: ann.contentText,
      dueDate: '2026-11-18T10:00:00.000Z',
      hasSpecificTime: true,
      timeSource: 'explicit',
      type: 'exam',
      priority: 'high',
      status: 'pending',
      confidence: 0.9,
      extractedBy: 'local',
      room: 'M9-104',
      weight: 30,
      createdAt: '2026-11-10T09:05:00Z',
      updatedAt: '2026-11-10T09:05:00Z'
    };

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            deadlines: [{
              title: 'Midterm Exam',
              dueDate: '2026-11-18T23:59:00',
              hasSpecificTime: false,
              type: 'exam',
              priority: 'high',
              room: null,
              summary: {
                brief: 'In-person midterm exam covering Chapters 1-4.',
                topics: 'Chapters 1 to 4',
                formatRules: 'Closed book'
              }
            }]
          })
        }
      }]
    }), { status: 200 })));

    const confirmed = await confirmDeadlinesWithAi(ann, [localTask], 'test-key');
    expect(confirmed.ok).toBe(true);
    // Preserves local room, explicit clock time, and weight even though AI omitted them
    expect(confirmed.tasks[0].room).toBe('M9-104');
    expect(confirmed.tasks[0].timeSource).toBe('explicit');
    expect(confirmed.tasks[0].weight).toBe(30);
    // Adopts AI brief AND merges local-extracted ID rule with AI's formatRules in structured summary
    const sum = buildStructuredDeadlineSummary(confirmed.tasks[0], { lang: 'en' });
    expect(sum.briefText).toContain('In-person midterm exam');
    expect(sum.formatText).toMatch(/Closed book/i);
    expect(sum.formatText).toMatch(/ID/i);
  });

  it('renders Waiting in subtitle row, honors collapsedGroupIds, and emits drag/drop attributes', () => {
    const waitingTask: DeadlineTask = {
      ...makeGradedTask('q_wait', 'Cause Effect Essay Quiz', 0, 10, 'quiz'),
      status: 'completed',
      submissionStatus: undefined,
      score: undefined,
      maxScore: undefined,
      weight: 10
    };
    const gradedQuiz = makeGradedTask('q1', 'Quiz 1', 21, 25, 'quiz');
    const rollup = makeGradedTask('cw', 'CourseWork_without_Bonus', 20, 25, 'other');
    const course: UserCourseConfig = {
      id: 'cs201',
      courseCode: 'CS201',
      courseName: 'Data Structures',
      creditHours: 3,
      colorHex: '#18181b',
      aliases: [],
      scheduleSlots: [],
      syllabus: [{ id: 'qz', name: 'Quizzes', type: 'quiz', totalWeight: 25 }],
      markGroups: [{ id: 'g_cw', name: 'CourseWork without Bonus', rollupMarkId: 'cw', weight: 25, memberMarkIds: ['q1'] }]
    };
    const summary = buildMarksSummary([waitingTask, gradedQuiz, rollup], userCoursesToSyllabi([course]));

    const openHtml = renderMarksTableHtml(summary.courses[0], course, 'en', new Set());
    expect(openHtml).toContain('<span class="marks-weight">worth 10% · Waiting</span>');
    expect(openHtml).toContain('<span class="marks-cell marks-score"><button type="button" class="btn-enter-mark-score"');
    expect(openHtml).toContain('draggable="true" data-drag-kind="mark"');
    expect(openHtml).toContain('data-drop-top="Data Structures"');
    expect(openHtml).toMatch(/<details[^>]*data-group-id="g_cw"[^>]*open/);

    const collapsedHtml = renderMarksTableHtml(summary.courses[0], course, 'en', new Set(['g_cw']));
    expect(collapsedHtml).toMatch(/<details[^>]*data-group-id="g_cw"/);
    expect(collapsedHtml).not.toMatch(/<details[^>]*data-group-id="g_cw"[^>]*open/);
  });

  it('smart-matches group members while excluding Final/other rollups and supports drag-drop move/nest', () => {
    const tasks: DeadlineTask[] = [
      makeGradedTask('q1', 'Quiz 1', 21, 25, 'quiz'),
      makeGradedTask('q2', 'Quiz 2', 15, 25, 'quiz'),
      makeGradedTask('hw1', 'Homework 1', 9, 10, 'assignment'),
      makeGradedTask('mid', 'Midterm', 26, 30, 'exam'),
      makeGradedTask('fin', 'Final Exam', 40, 45, 'exam'),
      makeGradedTask('cw', 'CourseWork_without_Bonus', 20, 25, 'other'),
      makeGradedTask('out55', 'Out of 55', 48, 55, 'other')
    ];
    const course: UserCourseConfig = {
      id: 'cs201',
      courseCode: 'CS201',
      courseName: 'Data Structures',
      creditHours: 3,
      colorHex: '#18181b',
      aliases: [],
      scheduleSlots: [],
      syllabus: []
    };
    const marks = buildMarksSummary(tasks, userCoursesToSyllabi([course])).courses[0].marks;

    const cwPick = suggestMembersForMarkGroup({
      groupName: 'CourseWork_without_Bonus',
      rollupMarkId: 'cw',
      weight: 25,
      marks,
      existingGroups: []
    });
    expect(cwPick.memberMarkIds).toEqual(expect.arrayContaining(['q1', 'q2', 'hw1']));
    expect(cwPick.memberMarkIds).not.toContain('mid');
    expect(cwPick.memberMarkIds).not.toContain('fin');
    expect(cwPick.memberMarkIds).not.toContain('out55');

    const out55Pick = suggestMembersForMarkGroup({
      groupName: 'Out of 55',
      rollupMarkId: 'out55',
      weight: 55,
      marks,
      existingGroups: []
    });
    expect(out55Pick.memberMarkIds).toContain('mid');
    expect(out55Pick.memberMarkIds).not.toContain('fin');

    const autoGroups = buildAutoGroupsForDetectedRollups(marks, [], 100);
    expect(autoGroups).toHaveLength(2);
    const cwGroup = autoGroups.find(g => g.rollupMarkId === 'cw');
    const out55Group = autoGroups.find(g => g.rollupMarkId === 'out55');
    expect(cwGroup?.parentGroupId).toBe(out55Group?.id);
    expect(cwGroup?.memberMarkIds).not.toContain('mid');

    const moved = moveMarkToGroup(autoGroups, 'q1', out55Group?.id);
    expect(moved.find(g => g.id === cwGroup?.id)?.memberMarkIds).not.toContain('q1');
    expect(moved.find(g => g.id === out55Group?.id)?.memberMarkIds).toContain('q1');

    const ungrouped = moveMarkToGroup(moved, 'q1', undefined);
    expect(ungrouped.every(g => !g.memberMarkIds.includes('q1'))).toBe(true);

    const promoted = nestMarkGroup(ungrouped, cwGroup!.id, undefined);
    expect(promoted.find(g => g.id === cwGroup?.id)?.parentGroupId).toBeUndefined();
  });

  it('auto-adjusts unattainable target Term SGPA and Cumulative CGPA after marks drop maximum possible GPA', () => {
    const tasks: DeadlineTask[] = [
      makeGradedTask('mid', 'Midterm', 20, 50, 'exam'),
      {
        ...makeGradedTask('fin', 'Final Exam', 0, 50, 'exam'),
        status: 'pending',
        submissionStatus: undefined,
        score: undefined,
        maxScore: undefined,
        weight: 50
      }
    ];
    const course: UserCourseConfig = {
      id: 'cs201',
      courseCode: 'CS201',
      courseName: 'Data Structures',
      creditHours: 3,
      colorHex: '#18181b',
      aliases: [],
      scheduleSlots: [],
      syllabus: [
        { id: 'mid', name: 'Midterm', type: 'exam', totalWeight: 50 },
        { id: 'fin', name: 'Final Exam', type: 'exam', totalWeight: 50 }
      ]
    };
    const syllabi = userCoursesToSyllabi([course]);
    const gpa = buildGpaSummary(tasks, syllabi, UOS_GRADE_SCALE);
    // Max possible score is 20 + 50 = 70% (C = 2.0 on UOS scale), so targeting 3.80 SGPA or 3.50 CGPA is unattainable.
    const termAdj = reconcileUnattainableTargetGpa({
      profile: { universityId: 'uos', targetGpaMode: 'term', targetTermGpa: 3.8, updatedAt: '2026-11-01T00:00:00Z' },
      gpa,
      tasks,
      scale: UOS_GRADE_SCALE
    });
    expect(termAdj?.adjusted).toBe(true);
    expect(termAdj?.mode).toBe('term');
    expect(termAdj?.previousTarget).toBe(3.8);
    expect(termAdj?.nextTarget).toBe(2.0);
    expect(termAdj?.updatedProfile.targetTermGpa).toBe(2.0);

    const cgpaAdj = reconcileUnattainableTargetGpa({
      profile: {
        universityId: 'uos',
        priorCredits: 3,
        priorGpa: 3.0,
        targetGpaMode: 'cgpa',
        targetCgpa: 3.5,
        updatedAt: '2026-11-01T00:00:00Z'
      },
      gpa,
      tasks,
      scale: UOS_GRADE_SCALE
    });
    expect(cgpaAdj?.adjusted).toBe(true);
    expect(cgpaAdj?.mode).toBe('cgpa');
    expect(cgpaAdj?.previousTarget).toBe(3.5);
    expect(cgpaAdj?.nextTarget).toBe(2.5);
    expect(cgpaAdj?.updatedProfile.targetCgpa).toBe(2.5);
  });

  it('preserves markGroups across course-list sync merges and honors explicit markGroupsUpdatedAt deletions', () => {
    const groups: MarkGroupConfig[] = [
      { id: 'g_cw', name: 'CourseWork', rollupMarkId: 'cw', weight: 25, memberMarkIds: ['q1', 'hw1'] }
    ];
    const courseWithGroups: UserCourseConfig = {
      id: 'cs201',
      courseCode: 'CS201',
      courseName: 'Data Structures',
      creditHours: 3,
      colorHex: '#18181b',
      aliases: [],
      scheduleSlots: [],
      syllabus: [],
      markGroups: groups,
      markGroupsPromptDismissed: true,
      markGroupsUpdatedAt: '2026-12-01T10:00:00Z'
    };
    const newerCourseEditWithoutGroups: UserCourseConfig = {
      id: 'cs201',
      courseCode: 'CS201',
      courseName: 'Data Structures',
      creditHours: 4,
      colorHex: '#2563eb',
      aliases: [],
      scheduleSlots: [],
      syllabus: []
    };

    const merged = mergeForCloudWrite(
      { tasks: [], courses: [courseWithGroups], coursesUpdatedAt: '2026-12-01T10:00:00Z' },
      { tasks: [], courses: [newerCourseEditWithoutGroups], coursesUpdatedAt: '2026-12-02T09:00:00Z' }
    );
    expect(merged.courses?.[0].creditHours).toBe(4);
    expect(merged.courses?.[0].markGroups).toEqual(groups);
    expect(merged.courses?.[0].markGroupsPromptDismissed).toBe(true);
    expect(merged.courses?.[0].markGroupsUpdatedAt).toBe('2026-12-01T10:00:00Z');

    // Explicit deletion stamped later must win over older markGroups
    const explicitlyCleared: UserCourseConfig = {
      ...courseWithGroups,
      markGroups: undefined,
      markGroupsUpdatedAt: '2026-12-03T12:00:00Z'
    };
    const afterDelete = mergeCoursesMarkGroups([courseWithGroups], [explicitlyCleared]);
    expect(afterDelete?.[0].markGroups).toBeUndefined();
    expect(afterDelete?.[0].markGroupsUpdatedAt).toBe('2026-12-03T12:00:00Z');

    // Sanitizers preserve markGroups and markGroupsUpdatedAt
    const cloudClean = sanitizeCloudCourses([courseWithGroups]);
    expect(cloudClean?.[0].markGroups).toEqual(groups);
    expect(cloudClean?.[0].markGroupsUpdatedAt).toBe('2026-12-01T10:00:00Z');

    const importedClean = parseCoursesFromJson(JSON.stringify([courseWithGroups]));
    expect(importedClean[0].markGroups).toEqual(groups);
    expect(importedClean[0].markGroupsUpdatedAt).toBe('2026-12-01T10:00:00Z');
  });
});
