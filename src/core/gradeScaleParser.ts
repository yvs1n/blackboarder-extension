import { normalizeGradeScale, type GradeRow } from './universities';

const LETTER_DEFAULT_POINTS: Record<string, number> = {
  'A+': 4.0, A: 4.0, 'A-': 3.7,
  'B+': 3.3, B: 3.0, 'B-': 2.7,
  'C+': 2.3, C: 2.0, 'C-': 1.7,
  'D+': 1.3, D: 1.0, 'D-': 0.7,
  E: 1.0, F: 0, FX: 0, FAIL: 0,
  '1ST': 4.0, '2:1': 3.5, '2:2': 3.0, '3RD': 2.0,
  DIST: 4.0, MRT: 3.5, PASS: 3.0,
  HD: 4.0, DN: 3.5, CR: 3.0, P: 2.0
};

const VALID_GRADE_LETTER_RE = /^(?:[ABCD][+-]?|[EF]|FX|HD|DN|CR|PS|PA|DIST|MRT|PASS|FAIL|1ST|2:1|2:2|3RD)$/i;

/** Infers default 4.0-scale GPA points for a recognized letter symbol when only percentage bounds are published. */
export function inferPointsForLetter(rawLetter: string): number {
  const key = String(rawLetter || '').trim().toUpperCase();
  if (key in LETTER_DEFAULT_POINTS) return LETTER_DEFAULT_POINTS[key];
  return 0;
}

function normalizeGradeToken(raw: string): string | null {
  const s = String(raw || '').trim().replace(/^[()[\]:;.,]+|[()[\]:;.,]+$/g, '');
  if (!s) return null;
  const lower = s.toLowerCase();
  if (lower === 'first' || lower === '1st') return '1st';
  if (lower === 'upper second' || lower === '2.1' || lower === '2:1') return '2:1';
  if (lower === 'lower second' || lower === '2.2' || lower === '2:2') return '2:2';
  if (lower === 'third' || lower === '3rd') return '3rd';
  if (lower === 'distinction' || lower === 'dist') return 'Dist';
  if (lower === 'merit' || lower === 'mrt') return 'Mrt';
  if (lower === 'pass') return 'Pass';
  if (lower === 'fail') return 'F';
  if (VALID_GRADE_LETTER_RE.test(s)) return s.toUpperCase();
  return null;
}

/** Converts raw LMS grading scheme rows ({ letter, min, points? }) into a sorted, sanitized GradeRow[]. */
export function convertSchemeRowsToGradeScale(
  rows: ReadonlyArray<{ letter: string; min: number; points?: number }>
): GradeRow[] | null {
  if (!Array.isArray(rows) || rows.length < 3) return null;
  const byMin = new Map<number, GradeRow>();
  for (const r of rows) {
    const cleanLetter = String(r?.letter || '').trim().slice(0, 6);
    const min = Number(r?.min);
    if (!cleanLetter || !Number.isFinite(min) || min < 0 || min > 100) continue;
    // Skip non-grade syllabus headings that might slip through generic parsing
    if (/^(quiz|exam|lab|hw|test|total|week|unit|page)$/i.test(cleanLetter)) continue;
    const roundedMin = Math.round(min * 100) / 100;
    const pts = typeof r?.points === 'number' && Number.isFinite(r.points) && r.points >= 0 && r.points <= 100
      ? Math.round(r.points * 100) / 100
      : inferPointsForLetter(cleanLetter);
    if (!byMin.has(roundedMin)) {
      byMin.set(roundedMin, { letter: cleanLetter, min: roundedMin, points: pts });
    }
  }
  if (byMin.size < 3) return null;
  return normalizeGradeScale(Array.from(byMin.values()));
}

function normalizeMultiTermNames(line: string): string {
  return line
    .replace(/\bHigh\s+Distinction\b/gi, 'HD')
    .replace(/\bFirst\s+Class(?:\s+Honours)?\b/gi, '1st')
    .replace(/\bUpper\s+Second(?:\s+Class)?\b/gi, '2:1')
    .replace(/\bLower\s+Second(?:\s+Class)?\b/gi, '2:2')
    .replace(/\bThird\s+Class\b/gi, '3rd');
}

function parseSingleScaleSegment(segment: string): { letter: string; min: number; points?: number } | null {
  const s = normalizeMultiTermNames(segment.trim());
  if (!s || s.length > 90) return null;

  // Format A: "<Letter> <sep/range> <min>% ... [optional points]"
  // Examples: "A 90-100 4.0", "B+: 85% (3.5)", "B+ >= 85% = 3.3", "1st >= 70%", "F < 60"
  const mBelow = s.match(/^(?:(?:<|<=|below|under)\s*(\d+(?:\.\d+)?)\s*%?\s*([A-Za-z0-9:+-]+)|([A-Za-z0-9:+-]+)\s*(?:<|<=|below|under)\s*(\d+(?:\.\d+)?)\s*%?)(?:\s*(?:[=:(]\s*|\s+)(\d+(?:\.\d+)?)\s*(?:pts?|points?)?\s*\)?)?$/i);
  if (mBelow) {
    const rawLetter = mBelow[2] || mBelow[3] || '';
    const letter = normalizeGradeToken(rawLetter);
    const pts = mBelow[5] ? Number(mBelow[5]) : undefined;
    if (letter && (letter === 'F' || letter === 'FAIL')) {
      return { letter: 'F', min: 0, ...(pts !== undefined ? { points: pts } : {}) };
    }
  }

  // Standard row: letter first
  const mLetterFirst = s.match(/^([A-Za-z0-9:+-]{1,10})\s*(?:[:=|>\s]+(?:>=|>|at\s+least|from)?\s*)(\d+(?:\.\d+)?)\s*%?(?:\s*[-–to]+\s*\d+(?:\.\d+)?\s*%?)?(?:\s*(?:pts?|points?|[|=,/()]|\s)\s*(\d+(?:\.\d+)?)\s*\)?)?(?:\s*(?:pts?|points?|gpa))?$/i);
  if (mLetterFirst) {
    const letter = normalizeGradeToken(mLetterFirst[1]);
    const min = Number(mLetterFirst[2]);
    const pts = mLetterFirst[3] !== undefined ? Number(mLetterFirst[3]) : undefined;
    if (letter && Number.isFinite(min) && min >= 0 && min <= 100) {
      if (pts !== undefined && (!Number.isFinite(pts) || pts < 0 || pts > 100 || pts === min && min > 10)) {
        return { letter, min };
      }
      return { letter, min, ...(pts !== undefined ? { points: pts } : {}) };
    }
  }

  // Reverse row: percentage/range first, then letter, then optional points: "90 - 100 | A | 4.0" or "70%+ 1st"
  const mNumFirst = s.match(/^(\d+(?:\.\d+)?)\s*%?\s*(?:\+|%\+|[-–to]+\s*\d+(?:\.\d+)?\s*%?)?\s*[|=:>\s]+\s*([A-Za-z0-9:+-]{1,10})(?:\s*[|=:,(\s]+(\d+(?:\.\d+)?)\s*\)?)?$/i);
  if (mNumFirst) {
    const min = Number(mNumFirst[1]);
    const letter = normalizeGradeToken(mNumFirst[2]);
    const pts = mNumFirst[3] !== undefined ? Number(mNumFirst[3]) : undefined;
    if (letter && Number.isFinite(min) && min >= 0 && min <= 100) {
      return { letter, min, ...(pts !== undefined ? { points: pts } : {}) };
    }
  }

  return null;
}

/**
 * Parses pasted university catalog tables or syllabus grading-scheme blocks into a canonical GradeRow[].
 * Handles comma/semicolon-separated one-liners as well as multi-line tables.
 * Requires at least 3 distinct percentage rows to prevent false positives on assessment weights.
 */
export function parseGradeScaleText(rawText: string): GradeRow[] | null {
  const cleanText = String(rawText || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\t+/g, ' ');
  if (!cleanText.trim()) return null;

  const chunks = cleanText
    .split(/[\n;]+/)
    .flatMap(line => (line.includes(',') && (line.match(/,/g) || []).length >= 2 ? line.split(',') : [line]))
    .map(c => c.trim())
    .filter(Boolean);

  const parsed: Array<{ letter: string; min: number; points?: number }> = [];
  for (const chunk of chunks) {
    const item = parseSingleScaleSegment(chunk);
    if (item) parsed.push(item);
  }
  if (parsed.length < 3) return null;

  // Reject weight tables where cutoffs sum to 100 across 3 items and nothing sits >= 60 with < 50
  const maxMin = Math.max(...parsed.map(r => r.min));
  if (maxMin < 60) return null;

  return convertSchemeRowsToGradeScale(parsed);
}
