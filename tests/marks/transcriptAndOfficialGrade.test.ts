// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { ArchivedSemester, DeadlineTask, UserCourseConfig } from '../../src/types';
import { UOS_GRADE_SCALE, buildGpaSummary, gradeForLetter } from '../../src/utils/marks/gpa';
import { archiveActiveSemester } from '../../src/core/semesters';
import { calculateCourseTargetAnalysis, calculateTrajectoryTargetPlan } from '../../src/core/targetGpa';
import { sanitizeCloudCourses } from '../../src/utils/sync/cloudSanitize';
import { mergeCoursesMarkGroups } from '../../src/utils/sync/syncMerge';
import { gradesHtml } from '../../src/utils/marks/grades';
import { buildMarksSummary } from '../../src/utils/marks/marks';
import {
  applyTranscriptImports,
  matchTranscriptEntriesToCourses,
  parseTranscriptFromDoc,
  parseTranscriptText
} from '../../src/core/transcriptParser';

describe('Official Final Grade & Banner SSB Transcript Importer', () => {
  const sampleCourses: UserCourseConfig[] = [
    {
      id: 'c_math',
      courseCode: '1440261',
      courseName: 'Differential Equations',
      creditHours: 3,
      colorHex: '#2563eb',
      aliases: [],
      scheduleSlots: [],
      syllabus: [
        { id: 'mid', name: 'Midterm', type: 'exam', totalWeight: 30 },
        { id: 'fin', name: 'Final Exam', type: 'exam', totalWeight: 50 },
        { id: 'hw', name: 'Homework', type: 'assignment', totalWeight: 20 }
      ]
    },
    {
      id: 'c_phys',
      courseCode: '1430115',
      courseName: 'Physics 1',
      creditHours: 4,
      colorHex: '#16a34a',
      aliases: [],
      scheduleSlots: [],
      syllabus: [
        { id: 'fin', name: 'Final Exam', type: 'exam', totalWeight: 100 }
      ]
    }
  ];

  it('overrides letter & GPA points in buildGpaSummary, Target GPA planner, and Archived Semesters while keeping coursework marks', () => {
    expect(gradeForLetter('b+', UOS_GRADE_SCALE)).toEqual({ letter: 'B+', points: 3.5 });

    const coursesWithOfficial: UserCourseConfig[] = [
      { ...sampleCourses[0], officialGrade: 'A', officialGradeUpdatedAt: '2026-12-08T10:00:00.000Z' },
      sampleCourses[1]
    ];

    // Differential Equations only had 70% on Midterm so far (C-), yet registrar posted official Final Grade 'A'
    const tasks: DeadlineTask[] = [
      {
        id: 't_mid',
        courseCode: '1440261',
        courseName: 'Differential Equations',
        title: 'Midterm Exam',
        description: '',
        dueDate: '2026-10-20T09:00:00.000Z',
        hasSpecificTime: false,
        type: 'exam',
        priority: 'high',
        status: 'completed',
        submissionStatus: 'graded',
        score: 21,
        maxScore: 30,
        weight: 30,
        sourceSnippet: '',
        confidence: 1,
        extractedBy: 'local',
        createdAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-25T00:00:00.000Z'
      }
    ];

    const syllabi = coursesWithOfficial.map(c => ({
      courseName: c.courseName,
      courseCodePattern: new RegExp(c.courseCode, 'i'),
      totalWeight: 100,
      creditHours: c.creditHours,
      officialGrade: c.officialGrade,
      components: c.syllabus.map(s => ({
        id: s.id,
        name: s.name,
        type: s.type,
        totalWeight: s.totalWeight,
        matcher: new RegExp(s.name, 'i')
      }))
    }));

    const gpa = buildGpaSummary(tasks, syllabi, UOS_GRADE_SCALE);
    const diff = gpa.courses.find(c => c.courseName === 'Differential Equations')!;
    expect(diff.officialGrade).toBe('A');
    expect(diff.letter).toBe('A');
    expect(diff.points).toBe(4.0);
    expect(diff.percent).toBe(70);
    expect(gpa.gpa).toBe(4.0);

    // Physics has no Blackboard marks at all, set official grade B+
    coursesWithOfficial[1] = { ...coursesWithOfficial[1], officialGrade: 'B+' };
    syllabi[1].officialGrade = 'B+';
    const gpaBoth = buildGpaSummary(tasks, syllabi, UOS_GRADE_SCALE);
    expect(gpaBoth.courses[1].letter).toBe('B+');
    expect(gpaBoth.courses[1].points).toBe(3.5);
    expect(gpaBoth.courses[1].percent).toBeUndefined();
    // Weighted average: (4.0*3 + 3.5*4) / 7 = 26 / 7 = 3.71
    expect(gpaBoth.gpa).toBe(3.71);

    // Target GPA locks finalized official courses cleanly
    const targetAnalysis = calculateCourseTargetAnalysis(diff, tasks, UOS_GRADE_SCALE);
    expect(targetAnalysis.remainingWeight).toBe(0);
    expect(targetAnalysis.targets.find(t => t.letter === 'A')?.statusLabel).toBe('Official (A)');

    const plan = calculateTrajectoryTargetPlan(gpaBoth, 3.80, tasks, UOS_GRADE_SCALE);
    expect(plan.plannedGpa).toBe(3.71);
    expect(plan.courses[0].targetLetter).toBe('A');

    // Archive captures official grade cleanly
    const archived = archiveActiveSemester({
      name: 'Fall 2026',
      courses: coursesWithOfficial,
      tasks,
      scale: UOS_GRADE_SCALE
    });
    expect(archived.termGpa).toBe(3.71);
    expect(archived.courses.find(c => c.code === '1440261')?.grade).toBe('A');
    expect(archived.courses.find(c => c.code === '1430115')?.grade).toBe('B+');

    // UI HTML includes Official pill, dropdown & Import Transcript button
    const marks = buildMarksSummary(tasks, []);
    const html = gradesHtml(gpaBoth, marks, () => '#2563eb', { name: 'UOS', scale: UOS_GRADE_SCALE }, null, {
      userCourses: coursesWithOfficial
    });
    expect(html).toContain('marks-official-pill');
    expect(html).toContain('select-official-grade');
    expect(html).toContain('btn-import-transcript-trigger');
  });

  it('syncs and merges officialGrade cleanly across devices via sanitizeCloudCourses & mergeCoursesMarkGroups', () => {
    const older: UserCourseConfig[] = [{
      ...sampleCourses[0],
      officialGrade: 'B',
      officialGradeUpdatedAt: '2026-12-08T10:00:00.000Z'
    }];
    const newer: UserCourseConfig[] = [{
      ...sampleCourses[0],
      officialGrade: 'A',
      officialGradeUpdatedAt: '2026-12-08T12:00:00.000Z'
    }];

    const sanitized = sanitizeCloudCourses(newer)!;
    expect(sanitized[0].officialGrade).toBe('A');
    const merged = mergeCoursesMarkGroups(older, sanitized)!;
    expect(merged[0].officialGrade).toBe('A');
    expect(merged[0].officialGradeUpdatedAt).toBe('2026-12-08T12:00:00.000Z');
  });

  it('parses Banner SSB HTML transcript tables and pasted text, ignoring In Progress (IP) rows, and applies after confirmation', () => {
    const doc = document.implementation.createHTMLDocument('Transcript');
    doc.body.innerHTML = `
      <table class="datadisplaytable">
        <tr><th class="ddlabel" colspan="8">Term: Fall 2026</th></tr>
        <tr>
          <td>CSCI</td><td>1440261</td><td>UG</td><td>Differential Equations</td><td>A</td><td>3.000</td><td>12.00</td>
        </tr>
        <tr>
          <td>PHYS</td><td>1430115</td><td>UG</td><td>Physics 1</td><td>B+</td><td>4.000</td><td>14.00</td>
        </tr>
        <tr>
          <td>CHEM</td><td>1420101</td><td>UG</td><td>General Chemistry</td><td>IP</td><td>3.000</td><td>0.00</td>
        </tr>
        <tr><th class="ddlabel" colspan="8">Term: Spring 2026</th></tr>
        <tr>
          <td>ENGL</td><td>0202112</td><td>UG</td><td>English for Academic Purposes</td><td>A</td><td>3.000</td><td>12.00</td>
        </tr>
      </table>
    `;

    const parsedDoc = parseTranscriptFromDoc(doc);
    expect(parsedDoc).toHaveLength(3);
    expect(parsedDoc.map(e => `${e.termName}:${e.courseCode}:${e.grade}`)).toEqual([
      'Fall 2026:CSCI 1440261:A',
      'Fall 2026:PHYS 1430115:B+',
      'Spring 2026:ENGL 0202112:A'
    ]);

    const parsedText = parseTranscriptText(`
      Fall 2026
      1440261 Differential Equations A 3.0
      1430115 | Physics 1 | B+ | 4.0
    `);
    expect(parsedText).toHaveLength(2);
    expect(parsedText[0].grade).toBe('A');
    expect(parsedText[1].creditHours).toBe(4);

    const matched = matchTranscriptEntriesToCourses(parsedDoc, sampleCourses, UOS_GRADE_SCALE);
    expect(matched[0].matchedCourseId).toBe('c_math');
    expect(matched[1].matchedCourseId).toBe('c_phys');
    expect(matched[2].matchedCourseId).toBeUndefined();

    // Only apply entries confirmed/selected by user
    matched[1].selected = false;
    const applied = applyTranscriptImports({
      entries: matched,
      courses: sampleCourses,
      semesters: [] as ArchivedSemester[],
      scale: UOS_GRADE_SCALE,
      saveUnmatchedAsArchived: true,
      nowIso: '2026-12-08T15:00:00.000Z'
    });

    expect(applied.updatedActiveCount).toBe(1);
    expect(applied.updatedCourses.find(c => c.id === 'c_math')?.officialGrade).toBe('A');
    expect(applied.updatedCourses.find(c => c.id === 'c_phys')?.officialGrade).toBeUndefined();
    expect(applied.addedArchivedTermsCount).toBe(1);
    expect(applied.archivedSemesters[0].name).toBe('Spring 2026');
    expect(applied.archivedSemesters[0].courses[0].grade).toBe('A');
  });
});
