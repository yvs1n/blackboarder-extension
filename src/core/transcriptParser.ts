import type { ArchivedCourseRecord, ArchivedSemester, UserCourseConfig } from '../types';
import { DEFAULT_CREDIT_HOURS, gradeForLetter, resolveCreditHours, UOS_GRADE_SCALE } from '../utils/marks/gpa';
import { GradeRow } from './universities';
import { sanitizeSemesters } from './semesters';
import { round1, round2 } from '../utils/ui/uiCommon';

export interface ParsedTranscriptEntry {
  id: string;
  termName: string;
  courseCode: string;
  courseTitle: string;
  grade: string;
  creditHours: number;
  points?: number;
  selected: boolean;
  matchedCourseId?: string;
  matchedCourseName?: string;
}

const VALID_LETTER_GRADE_RE = /^(?:A\+|A-|A|B\+|B-|B|C\+|C-|C|D\+|D-|D|F|P|S|NP|PASS|FAIL)$/i;
const TERM_HEADER_RE = /^(?:term\s*[:\-–]?\s*)?((?:fall|spring|summer|winter|semester|term)\s*(?:\d{4}(?:\s*[-/]\s*\d{2,4})?|\d{1,2}\s*[-/]\s*\d{4})|\d{4}\s*[-/]\s*\d{2,4}\s*(?:fall|spring|summer|winter))$/i;
const NOISE_LINE_RE = /\b(?:institutional\s+gpa|transfer\s+gpa|overall\s+gpa|cumulative\s+gpa|term\s+totals|attempt\s+hours|passed\s+hours|earned\s+hours|gpa\s+hours|quality\s+points|academic\s+standing|good\s+standing|president'?s\s+list|dean'?s\s+list|course\s+title|credit\s+hours|unofficial\s+transcript|student\s+information)\b/i;

function normCode(raw: string): string {
  return (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function normalizeGradeToken(raw: string): string | null {
  const clean = (raw || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!clean) return null;
  if (!VALID_LETTER_GRADE_RE.test(clean)) return null;
  // Ignore in-progress markers ("IP", "W", "AU", "I", "NR")
  if (/^(?:P|S|NP|PASS|FAIL)$/i.test(clean)) return clean;
  return clean;
}

function cleanTermLabel(raw: string): string {
  return raw
    .replace(/^term\s*[:\-–]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .replace(/[-/]\s*(\d{4})\b/, '/$1')
    .trim();
}

/**
 * True when the current browser page appears to be a Banner Self-Service (SSB 8/9)
 * Academic Transcript or Final Grades summary page.
 */
export function isTranscriptPage(
  loc: Pick<Location, 'href' | 'pathname' | 'hostname'>,
  doc?: Document | null
): boolean {
  const path = (loc.pathname || '').toLowerCase();
  const href = (loc.href || '').toLowerCase();
  const host = (loc.hostname || '').toLowerCase();
  if (/blackboarder/i.test(host)) return false;

  if (/(?:bwskotrn|academictranscript|transcript|finalgrades|bwskogrd|p_viewtran|p_viewfgrd)/i.test(href) ||
      /\/banner(?:student)?\/.*transcript/i.test(path)) {
    return true;
  }
  if (!doc) return false;
  const heading = (doc.querySelector('h1, h2, .pagetitlediv, .title-bar, [class*="transcript"]')?.textContent || '').toLowerCase();
  if (/academic\s+transcript|unofficial\s+transcript|final\s+grades/i.test(heading)) {
    return Boolean(doc.querySelector('table.datadisplaytable, table, [class*="transcript"]'));
  }
  return false;
}

function makeEntryId(termName: string, courseCode: string, title: string, idx: number): string {
  const base = `${normCode(courseCode) || normCode(title).slice(0, 14) || 'course'}_${normCode(termName).slice(0, 12) || 'term'}_${idx}`;
  return `tr_${base.toLowerCase()}`;
}

/**
 * Parses an open Banner SSB Academic Transcript (both classic `.datadisplaytable` Banner 8
 * and modern Banner 9 Student Profile tables) into structured course-grade entries.
 */
export function parseTranscriptFromDoc(doc: Document): ParsedTranscriptEntry[] {
  const entries: ParsedTranscriptEntry[] = [];
  const seen = new Set<string>();
  let currentTerm = 'Current Term';
  let idx = 0;

  const pushEntry = (termName: string, code: string, title: string, rawGrade: string, creditsRaw: unknown) => {
    const grade = normalizeGradeToken(rawGrade);
    if (!grade) return;
    if (/^(?:P|S|NP|PASS|FAIL)$/i.test(grade)) return;
    const cleanCode = code.replace(/\s+/g, ' ').trim();
    const cleanTitle = title.replace(/\s+/g, ' ').trim();
    if (!cleanCode && !cleanTitle) return;
    if (NOISE_LINE_RE.test(`${cleanCode} ${cleanTitle}`)) return;
    const ch = typeof creditsRaw === 'number'
      ? resolveCreditHours(creditsRaw, DEFAULT_CREDIT_HOURS)
      : resolveCreditHours(parseFloat(String(creditsRaw || '').replace(/[^\d.]/g, '')), DEFAULT_CREDIT_HOURS);

    const dedupKey = `${termName.toLowerCase()}|${normCode(cleanCode) || normCode(cleanTitle)}`;
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);
    idx++;
    entries.push({
      id: makeEntryId(termName, cleanCode, cleanTitle, idx),
      termName,
      courseCode: cleanCode,
      courseTitle: cleanTitle || cleanCode,
      grade,
      creditHours: ch,
      selected: true
    });
  };

  // Strategy 1: Walk structured HTML tables and headings in document order
  const nodes = doc.querySelectorAll('h1, h2, h3, h4, caption, th.ddlabel, .fieldOrangetextbold, [class*="term-header"], [class*="termTitle"], tr');
  nodes.forEach(node => {
    const tag = node.tagName.toLowerCase();
    if (tag !== 'tr') {
      const txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt.length >= 6 && txt.length <= 80 && TERM_HEADER_RE.test(txt)) {
        currentTerm = cleanTermLabel(txt);
      }
      return;
    }

    const row = node as HTMLTableRowElement;
    const cells = Array.from(row.querySelectorAll('th, td')).map(c => (c.textContent || '').replace(/\s+/g, ' ').trim());
    if (cells.length === 0) return;

    if (cells.length === 1) {
      const single = cells[0];
      if (TERM_HEADER_RE.test(single)) currentTerm = cleanTermLabel(single);
      return;
    }

    // Banner 8 inline term header row inside datadisplaytable: "Term: Fall 2025"
    const joined = cells.join(' ');
    const termMatch = joined.match(/\bTerm\s*:\s*([A-Za-z]+\s+\d{4}(?:\s*[-/]\s*\d{2,4})?)/i);
    if (termMatch) {
      currentTerm = cleanTermLabel(termMatch[1]);
      return;
    }

    // Ignore table headers & summary rows
    const headerLike = cells.some(c => /^(?:subject|course|grade|level|credit|hours|title)$/i.test(c));
    if (headerLike || NOISE_LINE_RE.test(joined)) return;

    // Locate grade cell (single token matching grade letter)
    const gradeIdx = cells.findIndex(c => Boolean(normalizeGradeToken(c)));
    if (gradeIdx === -1) return;
    const gradeVal = cells[gradeIdx];

    // Banner 8 columns typically: [Subject, CourseNum, Level, Title, Grade, Credits, QualityPts, Repeat]
    // OR Banner 9 / Portal: [CourseCode, Title, Credits, Grade, ...] or [CourseCode + Title, Level, Grade, Credits]
    let code = '';
    let title = '';
    let credits = DEFAULT_CREDIT_HOURS;

    const nonGradeCells = cells.filter((_, i) => i !== gradeIdx);
    const creditCell = cells.slice(gradeIdx + 1).find(c => /^\d+(?:\.\d+)?$/.test(c) && parseFloat(c) <= 12)
      || nonGradeCells.find(c => /^\d+(?:\.\d+)?$/.test(c) && parseFloat(c) <= 12);
    if (creditCell) {
      credits = parseFloat(creditCell);
    }

    // Check Subject + Number split (e.g. ["CSCI", "1411123", "UG", "Programming I"]) or combined code ("1440261" / "CSCI 201")
    const first = cells[0] || '';
    const second = cells[1] || '';
    if (/^[A-Z]{2,6}$/i.test(first) && /^\d{3,7}[A-Z]?$/i.test(second)) {
      code = `${first.toUpperCase()} ${second}`;
      const restText = cells.slice(2, gradeIdx).filter(c => !/^(?:UG|GR|PR|DR)$/i.test(c));
      title = restText[restText.length - 1] || restText[0] || '';
    } else if (/^(?:[A-Z]{2,6}\s*[-_]?\s*)?\d{3,8}[A-Z]?$/i.test(first)) {
      code = first;
      const mid = cells.slice(1, gradeIdx).filter(c => !/^(?:UG|GR|PR|DR)$/i.test(c) && !/^\d+(?:\.\d+)?$/.test(c));
      title = mid[0] || '';
    } else {
      // Combined code + title in one cell or free ordering
      const combined = nonGradeCells.find(c => /[A-Za-z]{2,}/.test(c) && c.length > 4 && !/^(?:UG|GR|PR|DR|Pass|Fail)$/i.test(c)) || '';
      const m = combined.match(/^([A-Z]{2,6}\s*-?\s*\d{3,8}[A-Z]?|\d{5,8})\s*[-–:|]?\s*(.+)$/i);
      if (m) {
        code = m[1].trim();
        title = m[2].trim();
      } else {
        title = combined;
      }
    }

    pushEntry(currentTerm, code, title, gradeVal, credits);
  });

  if (entries.length > 0) return entries;

  // Strategy 2 fallback: parse full visible text when Banner renders flex divs instead of <table>
  return parseTranscriptText(doc.body?.innerText || doc.body?.textContent || '');
}

/**
 * Parses pasted Banner SSB transcript text or plain copied course/grade lines into structured entries.
 * Supports multi-line table rows, tab/pipe separated copy-pastes, or single-line entries like:
 *   "1440261 Differential Equations A 3.0"
 *   "CSCI 201 Data Structures | B+ | 3"
 */
export function parseTranscriptText(rawText: string): ParsedTranscriptEntry[] {
  const text = (rawText || '').trim();
  if (!text) return [];

  const entries: ParsedTranscriptEntry[] = [];
  const seen = new Set<string>();
  let currentTerm = 'Current Term';
  let idx = 0;

  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (const line of lines) {
    const termExplicit = line.match(/\bTerm\s*:\s*([A-Za-z]+\s+\d{4}(?:\s*[-/]\s*\d{2,4})?)/i);
    if (termExplicit) {
      currentTerm = cleanTermLabel(termExplicit[1]);
      continue;
    }
    if (TERM_HEADER_RE.test(line)) {
      currentTerm = cleanTermLabel(line);
      continue;
    }
    if (NOISE_LINE_RE.test(line)) continue;

    // Normalize pipe / tab delimiters to single spacing while retaining column tokens
    const parts = line.includes('|')
      ? line.split('|').map(s => s.trim()).filter(Boolean)
      : line.split('\t').map(s => s.trim()).filter(Boolean);

    let code = '';
    let title = '';
    let grade: string | null = null;
    let credits = DEFAULT_CREDIT_HOURS;

    if (parts.length >= 2) {
      const gIdx = parts.findIndex(p => Boolean(normalizeGradeToken(p)));
      if (gIdx !== -1) {
        grade = normalizeGradeToken(parts[gIdx]);
        const creditPart = parts.find((p, i) => i !== gIdx && /^\d+(?:\.\d+)?(?:\s*cr(?:edits?)?)?$/i.test(p) && parseFloat(p) <= 12);
        if (creditPart) credits = parseFloat(creditPart);
        const labelParts = parts.filter((p, i) => i !== gIdx && p !== creditPart && !/^(?:UG|GR|PR|DR)$/i.test(p));
        if (labelParts.length >= 2 && /^(?:[A-Z]{2,6}\s*-?\s*)?\d{3,8}[A-Z]?$/i.test(labelParts[0])) {
          code = labelParts[0];
          title = labelParts.slice(1).join(' ');
        } else if (labelParts.length >= 2 && /^[A-Z]{2,6}$/i.test(labelParts[0]) && /^\d{3,7}$/.test(labelParts[1])) {
          code = `${labelParts[0].toUpperCase()} ${labelParts[1]}`;
          title = labelParts.slice(2).join(' ');
        } else {
          const full = labelParts.join(' ').trim();
          const cm = full.match(/^([A-Z]{2,6}\s*-?\s*\d{3,8}[A-Z]?|\d{5,8})\s*[-–:]?\s*(.+)$/i);
          if (cm) {
            code = cm[1].trim();
            title = cm[2].trim();
          } else {
            title = full;
          }
        }
      }
    }

    if (!grade) {
      // Single-line pattern e.g.:
      // "CS 201 Data Structures B+ 3.0"
      // "1440261 UG Differential Equations A 3.000 12.00"
      // "Calculus II - A-"
      const lineMatch = line.match(
        /^(?:([A-Z]{2,6}\s*-?\s*\d{3,8}[A-Z]?|\d{5,8})(?:\s+(?:UG|GR|PR|DR))?\s+[-–:]?\s*)?(.+?)\s+[-–:]?\s*(A\+|A-|A|B\+|B-|B|C\+|C-|C|D\+|D-|D|F)(?:\s+(\d+(?:\.\d+)?)(?:\s*(?:cr|hrs?|credits?))?(?:\s+\d+(?:\.\d+)?)?)?$/i
      );
      if (lineMatch) {
        code = (lineMatch[1] || '').trim();
        title = (lineMatch[2] || '').trim().replace(/\s*[-–:|]\s*$/, '');
        grade = normalizeGradeToken(lineMatch[3]);
        if (lineMatch[4] && parseFloat(lineMatch[4]) <= 12) {
          credits = parseFloat(lineMatch[4]);
        }
      }
    }

    if (!grade || /^(?:P|S|NP|PASS|FAIL)$/i.test(grade)) continue;
    if (!title && !code) continue;

    const dedupKey = `${currentTerm.toLowerCase()}|${normCode(code) || normCode(title)}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    idx++;
    entries.push({
      id: makeEntryId(currentTerm, code, title, idx),
      termName: currentTerm,
      courseCode: code,
      courseTitle: title || code,
      grade,
      creditHours: resolveCreditHours(credits, DEFAULT_CREDIT_HOURS),
      selected: true
    });
  }

  return entries;
}

/**
 * Matches parsed transcript entries against active courses so the confirmation modal
 * shows which entries will lock active courses (`officialGrade`) vs create archived term rows.
 */
export function matchTranscriptEntriesToCourses(
  entries: ParsedTranscriptEntry[],
  userCourses: UserCourseConfig[],
  scale: ReadonlyArray<GradeRow> = UOS_GRADE_SCALE
): ParsedTranscriptEntry[] {
  const courses = Array.isArray(userCourses) ? userCourses : [];
  return entries.map(entry => {
    const resolved = gradeForLetter(entry.grade, scale);
    const eCode = normCode(entry.courseCode);
    const eTitle = (entry.courseTitle || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]/g, '');

    let match: UserCourseConfig | undefined;
    if (eCode && eCode.length >= 4) {
      match = courses.find(c => {
        const cCode = normCode(c.courseCode);
        return cCode && (cCode === eCode || (cCode.length >= 5 && eCode.length >= 5 && (cCode.endsWith(eCode) || eCode.endsWith(cCode))));
      });
    }
    if (!match && eTitle && eTitle.length >= 4) {
      match = courses.find(c => {
        const cTitle = (c.courseName || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]/g, '');
        return cTitle && (cTitle === eTitle || (cTitle.length >= 5 && (cTitle.includes(eTitle) || eTitle.includes(cTitle))));
      });
    }

    return {
      ...entry,
      grade: resolved ? resolved.letter : entry.grade.toUpperCase(),
      points: resolved?.points,
      matchedCourseId: match?.id,
      matchedCourseName: match?.courseName
    };
  });
}

export interface ApplyTranscriptResult {
  updatedCourses: UserCourseConfig[];
  updatedActiveCount: number;
  archivedSemesters: ArchivedSemester[];
  addedArchivedTermsCount: number;
}

/**
 * Applies user-confirmed transcript entries:
 * - Entries matching active courses (or targeted to active term) set `officialGrade` & `officialGradeUpdatedAt`.
 * - Remaining entries (or when user explicitly chooses archived mode for past terms) upsert `ArchivedSemester` records.
 */
export function applyTranscriptImports(params: {
  entries: ParsedTranscriptEntry[];
  courses: UserCourseConfig[];
  semesters: ArchivedSemester[];
  scale: ReadonlyArray<GradeRow>;
  saveUnmatchedAsArchived?: boolean;
  nowIso?: string;
}): ApplyTranscriptResult {
  const nowIso = params.nowIso || new Date().toISOString();
  const scale = params.scale.length ? params.scale : UOS_GRADE_SCALE;
  const selected = (params.entries || []).filter(e => e.selected && normalizeGradeToken(e.grade));

  const updatedCourses = (params.courses || []).map(c => ({ ...c }));
  let updatedActiveCount = 0;
  const byArchivedTerm = new Map<string, ParsedTranscriptEntry[]>();

  for (const entry of selected) {
    const gradeMatch = gradeForLetter(entry.grade, scale);
    const letter = gradeMatch ? gradeMatch.letter : entry.grade.trim().toUpperCase();

    let targetCourse: UserCourseConfig | undefined;
    if (entry.matchedCourseId) {
      targetCourse = updatedCourses.find(c => c.id === entry.matchedCourseId);
    }
    if (!targetCourse) {
      const matched = matchTranscriptEntriesToCourses([entry], updatedCourses, scale)[0];
      if (matched?.matchedCourseId) {
        targetCourse = updatedCourses.find(c => c.id === matched.matchedCourseId);
      }
    }

    if (targetCourse) {
      targetCourse.officialGrade = letter;
      targetCourse.officialGradeUpdatedAt = nowIso;
      updatedActiveCount++;
    } else if (params.saveUnmatchedAsArchived !== false) {
      const termKey = entry.termName || 'Imported Transcript Term';
      const list = byArchivedTerm.get(termKey) || [];
      list.push(entry);
      byArchivedTerm.set(termKey, list);
    }
  }

  let nextSemesters = sanitizeSemesters(params.semesters || []);
  let addedArchivedTermsCount = 0;

  for (const [termName, termEntries] of byArchivedTerm.entries()) {
    const records: ArchivedCourseRecord[] = termEntries.map(e => {
      const gm = gradeForLetter(e.grade, scale);
      return {
        code: e.courseCode || '',
        name: e.courseTitle || e.courseCode,
        creditHours: resolveCreditHours(e.creditHours, DEFAULT_CREDIT_HOURS),
        grade: gm ? gm.letter : e.grade.toUpperCase(),
        points: gm?.points
      };
    });

    const gradedRecords = records.filter(r => typeof r.points === 'number');
    const gradedCredits = gradedRecords.reduce((s, r) => s + r.creditHours, 0);
    const totalCredits = records.reduce((s, r) => s + r.creditHours, 0);
    const termGpa = gradedCredits > 0
      ? round2(gradedRecords.reduce((s, r) => s + (r.points! * r.creditHours), 0) / gradedCredits)
      : undefined;

    const existingIdx = nextSemesters.findIndex(s => s.name.trim().toLowerCase() === termName.trim().toLowerCase());
    if (existingIdx !== -1) {
      const existing = nextSemesters[existingIdx];
      const mergedMap = new Map(existing.courses.map(c => [`${normCode(c.code)}|${c.name.toLowerCase()}`, c]));
      for (const r of records) {
        mergedMap.set(`${normCode(r.code)}|${r.name.toLowerCase()}`, r);
      }
      const mergedCourses = Array.from(mergedMap.values());
      const mGraded = mergedCourses.filter(r => typeof r.points === 'number');
      const mGradedCr = mGraded.reduce((s, r) => s + r.creditHours, 0);
      const mTotalCr = mergedCourses.reduce((s, r) => s + r.creditHours, 0);
      nextSemesters[existingIdx] = {
        ...existing,
        archivedAt: nowIso,
        courses: mergedCourses,
        gradedCredits: round1(mGradedCr),
        totalCredits: round1(mTotalCr),
        termGpa: mGradedCr > 0 ? round2(mGraded.reduce((s, r) => s + (r.points! * r.creditHours), 0) / mGradedCr) : existing.termGpa
      };
    } else {
      nextSemesters.push({
        id: `sem_tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: termName,
        archivedAt: nowIso,
        termGpa,
        gradedCredits: round1(gradedCredits),
        totalCredits: round1(totalCredits),
        courses: records
      });
      addedArchivedTermsCount++;
    }
  }

  nextSemesters = sanitizeSemesters(nextSemesters);
  return {
    updatedCourses,
    updatedActiveCount,
    archivedSemesters: nextSemesters,
    addedArchivedTermsCount
  };
}
