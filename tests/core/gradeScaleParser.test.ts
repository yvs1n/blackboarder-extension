import { describe, it, expect } from 'vitest';
import { convertSchemeRowsToGradeScale, inferPointsForLetter, parseGradeScaleText } from '../../src/core/gradeScaleParser';
import { analyzeCourseDocument } from '../../src/core/courseDocument';

describe('gradeScaleParser and syllabus scale extraction', () => {
  it('parses multi-line university grading tables with explicit GPA points or inferred defaults', () => {
    const saudiText = [
      'A+ 95-100 5.0',
      'A 90-94 4.75',
      'B+ 85-89 4.5',
      'B 80-84 4.0',
      'C+ 75-79 3.5',
      'C 70-74 3.0',
      'D+ 65-69 2.5',
      'D 60-64 2.0',
      'F < 60 1.0'
    ].join('\n');

    const scale = parseGradeScaleText(saudiText)!;
    expect(scale).toBeTruthy();
    expect(scale[0]).toEqual({ letter: 'A+', min: 95, points: 5 });
    expect(scale.find(r => r.letter === 'D+')).toEqual({ letter: 'D+', min: 65, points: 2.5 });
    expect(scale[scale.length - 1]).toEqual({ letter: 'F', min: 0, points: 1 });
  });

  it('parses reverse percentage tables, UK Honours labels, and comma-separated scales', () => {
    const reverseScale = parseGradeScaleText('90 - 100 | A | 4.0\n80 - 89 | B | 3.0\n70 - 79 | C | 2.0\n0 - 59 | F | 0')!;
    expect(reverseScale[0]).toEqual({ letter: 'A', min: 90, points: 4 });
    expect(reverseScale.find(r => r.letter === 'C')?.points).toBe(2);

    const ukScale = parseGradeScaleText('First Class >= 70\nUpper Second >= 60\nLower Second >= 50\nThird Class >= 40\nBelow 40 F')!;
    expect(ukScale.map(r => r.letter)).toEqual(['1st', '2:1', '2:2', '3rd', 'F']);
    expect(ukScale[0].points).toBe(4);
    expect(inferPointsForLetter('2:1')).toBe(3.5);
  });

  it('guards against false positives on regular assessment weights and detects scales inside syllabus documents', () => {
    expect(parseGradeScaleText('Quiz 1 10%\nMidterm Exam 30%\nFinal Exam 50%')).toBeNull();

    const syllabusWithScale = `
      CS 201 Data Structures
      Instructor: Dr. Tariq
      MW 10:00 - 11:15 Room W3-102
      Midterm Exam 30%
      Final Exam 40%
      Labs 30%

      Grading Scale:
      A  93-100 4.0
      A- 90-92 3.7
      B+ 87-89 3.3
      B  83-86 3.0
      F  < 60 0
    `;
    const analysis = analyzeCourseDocument(syllabusWithScale);
    expect(analysis.kind).toBe('syllabus');
    expect(analysis.detectedGradeScale?.length).toBeGreaterThanOrEqual(4);
    expect(analysis.detectedGradeScale?.[0]).toEqual({ letter: 'A', min: 93, points: 4 });
  });

  it('normalizes LMS API scheme rows cleanly', () => {
    const converted = convertSchemeRowsToGradeScale([
      { letter: 'A', min: 92 },
      { letter: 'B', min: 82 },
      { letter: 'C', min: 72 },
      { letter: 'F', min: 0 }
    ])!;
    expect(converted[0]).toEqual({ letter: 'A', min: 92, points: 4 });
    expect(converted[1].points).toBe(3);
  });
});
