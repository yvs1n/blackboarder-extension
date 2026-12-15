import { DeadlineTask, TaskSubmissionUpdate } from '../../types';
import { findTaskForUpdate, findAllTasksForUpdate, isBonusTitle } from '../tasks/streamParser';
import { parseCourseDetails } from '../../core/courseHelper';
import { extractExplicitPoints } from '../../core/syllabusWeights';

/** One gradebook column as Ultra's /learn/api/v1/courses/{id}/gradebook/columns returns it. */
export interface GradebookColumn {
  id: string;
  columnName?: string;
  effectiveColumnName?: string;
  name?: string;
  possible?: number;
  score?: { possible?: number };
  calculationType?: string;
  scoreProviderHandle?: string;
  visible?: boolean;
  gradesReleased?: boolean;
  dueDate?: string;
  grading?: { due?: string };
  created?: string;
  position?: number;
  userCreatedColumn?: boolean;
  contentId?: string;
  deleted?: boolean;
  gradebookCategory?: { title?: string } | null;
}

/** One of the student's grades from /learn/api/v1/courses/{id}/gradebook/grades?userId=... */
export interface GradebookGrade {
  columnId: string;
  status?: string;
  pointsPossible?: number;
  effectiveScore?: number;
  score?: number;
  manualScore?: number;
  overriddenScore?: number;
  displayGrade?: { score?: number; text?: string } | null;
  isExempt?: boolean;
  exempt?: boolean;
  gradedDate?: string;
  lastGradedDate?: string;
  modifiedDate?: string;
  lastModified?: string;
  modified?: string;
  attemptDate?: string;
  created?: string;
}

/**
 * Extracts a numeric grade from Blackboard's numeric fields or numeric display text
 * ("18", "18.5 / 20", "85%"), while ignoring pure letter grades like "A" or "B+".
 */
export function extractNumericGradeValue(g: GradebookGrade): { score?: number; inferredMax?: number } {
  const candidates = [
    g.displayGrade?.score,
    g.effectiveScore,
    g.overriddenScore,
    g.manualScore,
    g.score
  ];
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c)) {
      return { score: c };
    }
  }
  const text = typeof g.displayGrade?.text === 'string' ? g.displayGrade.text.trim() : '';
  if (!text) return {};
  const fracMatch = text.match(/^(-?\d+(?:\.\d+)?)\s*(?:\/|out\s+of)\s*(\d+(?:\.\d+)?)(?:\s*\([^)]*\))?$/i);
  if (fracMatch) {
    const score = Number(fracMatch[1]);
    const max = Number(fracMatch[2]);
    if (Number.isFinite(score)) {
      return { score, inferredMax: Number.isFinite(max) && max > 0 ? max : undefined };
    }
  }
  const pctMatch = text.match(/^(-?\d+(?:\.\d+)?)\s*%$/);
  if (pctMatch) {
    const score = Number(pctMatch[1]);
    if (Number.isFinite(score)) return { score, inferredMax: 100 };
  }
  const plainNum = text.match(/^(-?\d+(?:\.\d+)?)$/);
  if (plainNum) {
    const score = Number(plainNum[1]);
    if (Number.isFinite(score)) return { score };
  }
  return {};
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Where the last scan's gradebook summary is kept (this device only), to explain a mark that did not arrive. */
export const GRADEBOOK_REPORT_KEY = 'bbs_gradebook_report';

export interface GradebookReportRow {
  course: string;
  column: string;
  status?: string;
  score?: number;
  possible?: number;
  gradedAt?: string;
  note?: string;
}

/** One row per grade Blackboard returned, with whatever kept it from being read. */
export function gradebookReport(columns: GradebookColumn[], grades: GradebookGrade[], course: string): GradebookReportRow[] {
  const byId = new Map(columns.map(c => [c.id, c]));
  return grades.map(g => {
    const col = byId.get(g.columnId);
    const num = extractNumericGradeValue(g);
    const notes = [
      !col ? `column ${g.columnId} not listed` : '',
      col?.visible === false ? 'hidden' : '',
      col?.gradesReleased === false ? 'not released' : '',
      col?.calculationType && col.calculationType !== 'NON_CALCULATED' ? col.calculationType.toLowerCase() : '',
      (g.isExempt || g.exempt) ? 'exempt' : ''
    ].filter(Boolean);
    return {
      course,
      column: decodeEntities(col?.effectiveColumnName || col?.columnName || col?.name || ''),
      status: g.status,
      score: typeof num.score === 'number' ? round(num.score) : undefined,
      possible: g.pointsPossible || col?.possible || col?.score?.possible || num.inferredMax,
      gradedAt: g.gradedDate || g.lastGradedDate || g.modifiedDate || g.lastModified || g.modified || g.attemptDate || g.created,
      ...(notes.length ? { note: notes.join(', ') } : {})
    };
  });
}

/** Gradebook names come HTML-escaped ("3 &amp; 4"); task titles do not. */
function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/**
 * Turns a course's gradebook into mark updates for its deadlines. Totals, attendance and
 * hidden or unreleased columns are skipped; work waiting to be marked counts as submitted.
 */
export function gradebookToUpdates(
  columns: GradebookColumn[],
  grades: GradebookGrade[],
  course: { courseName?: string; courseCode?: string },
  /** Receives "Title (reason)" for each column that holds a grade but was not read, so a scan can say why. */
  skipped?: string[]
): TaskSubmissionUpdate[] {
  if (/orientation|توجيه|تهيئة/i.test(course.courseName || '') || /orientation/i.test(course.courseCode || '')) {
    return [];
  }
  const byId = new Map(columns.map(c => [c.id, c]));
  const updates: TaskSubmissionUpdate[] = [];

  for (const g of grades) {
    const col = byId.get(g.columnId);
    const num = extractNumericGradeValue(g);
    const hasNumeric = typeof num.score === 'number' && !isNaN(num.score);
    const hasGrade = g.status === 'GRADED' || hasNumeric;
    const title = decodeEntities(col?.effectiveColumnName || col?.columnName || col?.name || '').trim();
    const skip = (reason: string) => { if (hasGrade && title && skipped) skipped.push(`${title} (${reason})`); };
    if (!col) { if (hasGrade && skipped) skipped.push(`a grade whose column Blackboard did not list (${g.columnId})`); continue; }
    if (col.deleted) continue;
    if (col.visible === false) { skip('hidden in the gradebook'); continue; }
    if (col.gradesReleased === false) { skip('grades not released yet'); continue; }
    if (col.calculationType && col.calculationType !== 'NON_CALCULATED') { skip('a calculated column'); continue; }
    if ((col.scoreProviderHandle || '').includes('attendance')) continue;
    if (g.isExempt || g.exempt) { skip('exempt'); continue; }
    if (!title || /orientation|توجيه|تهيئة/i.test(title)) continue;

    const gradedAt = g.gradedDate || g.lastGradedDate || g.attemptDate || g.created || g.modifiedDate || g.lastModified || g.modified;
    const rawColDue = col?.dueDate || col?.grading?.due;
    const colCreated = col?.created && !isNaN(new Date(col.created).getTime()) ? new Date(col.created).toISOString() : undefined;
    const colPosition = typeof col?.position === 'number' && Number.isFinite(col.position) ? col.position : undefined;
    const base = {
      courseName: course.courseName || undefined,
      courseCode: course.courseCode && course.courseCode !== 'UOS' ? course.courseCode : undefined,
      title,
      sourceId: `gb:${col.id}`,
      dueDate: rawColDue && !isNaN(new Date(rawColDue).getTime()) ? new Date(rawColDue).toISOString() : undefined,
      gradedAt: gradedAt && !isNaN(new Date(gradedAt).getTime()) ? gradedAt : undefined,
      ...(colCreated ? { columnCreated: colCreated } : {}),
      ...(colPosition !== undefined ? { columnPosition: colPosition } : {})
    };

    if (hasNumeric && (g.status === 'GRADED' || typeof g.displayGrade?.score === 'number' || typeof num.inferredMax === 'number' || g.status !== 'NEEDS_GRADING')) {
      const score = round(num.score!);
      const max = g.pointsPossible || col.possible || col.score?.possible || num.inferredMax || extractExplicitPoints(title);
      const maxScore = typeof max === 'number' && max > 0 ? round(max) : undefined;
      updates.push({
        ...base,
        submissionStatus: 'graded',
        score,
        maxScore,
        scoreDisplay: maxScore ? `${score} / ${maxScore} (${Math.round((score / maxScore) * 100)}%)` : `${score} pts`
      });
    } else if (g.status === 'NEEDS_GRADING') {
      updates.push({ ...base, submissionStatus: 'submitted' });
    } else if (g.status === 'GRADED') {
      skip('graded without a number');
    }
  }
  return updates;
}

/**
 * Puts marks and submissions on their tasks. A task is only touched (and its updatedAt
 * bumped, which triggers a sync) when something actually changed. Returns how many marks
 * were added or changed.
 */
/** A mark cannot exist before its item happens; allow a day for time zones and early marking. */
const MARK_SLACK_MS = 24 * 60 * 60 * 1000;

function dueTime(t: DeadlineTask): number {
  return new Date(t.dueDate).getTime();
}

/** Exams (midterms, finals) are proctored events that cannot happen before their scheduled date.
 * Homework, assignments, lab reports and projects can be submitted and graded early. */
export function isExamItem(t: { type?: string; title?: string }): boolean {
  const type = (t.type || '').toLowerCase();
  if (type === 'exam') return true;
  const title = (t.title || '').toLowerCase();
  return /\b(?:exam|mid[\s_-]*term|final)\b|امتحان|اختبار\s*(?:نصفي|نهائي|فصلي)/i.test(title);
}

/**
 * Removes marks from exams that have not happened yet: such a mark came from another item
 * (a practice midterm's mark on the real midterm). Homework and assignments with future
 * deadlines are kept and automatically marked completed when a mark is released.
 */
export function dropImpossibleMarks(tasks: DeadlineTask[], nowMs: number = Date.now()): number {
  let cleared = 0;
  // Build map of official gradebook column IDs to courses from gbcol_ tasks
  const extractBbColId = (id?: string) => {
    const raw = id || '';
    if (/(?:canvas_gb|moodle_gb|d2l_gb|recipe_)/.test(raw)) return null;
    const m = raw.match(/^gbcol_.*(_\d+_\d+)$/);
    return m ? m[1] : null;
  };
  const colToCourse = new Map<string, string>();
  for (const t of tasks) {
    const col = extractBbColId(t.id);
    const cKey = (t.courseCode || t.courseName || '').toLowerCase().trim();
    if (col && cKey && cKey !== 'general course' && cKey !== 'uos') {
      colToCourse.set(col, cKey);
    }
  }

  for (const t of tasks) {
    if (t.submissionStatus !== 'graded') {
      if (
        t.score !== undefined ||
        t.maxScore !== undefined ||
        t.scoreDisplay !== undefined ||
        t.gradedAt !== undefined ||
        t.markProvisional !== undefined
      ) {
        delete t.score;
        delete t.maxScore;
        delete t.scoreDisplay;
        delete t.gradedAt;
        delete t.markProvisional;
        t.updatedAt = new Date(nowMs).toISOString();
        cleared++;
      }
      continue;
    }

    // 1. Explicit points in title must agree with maxScore (e.g. "15 درجة" vs maxScore 10);
    // syllabus weights (e.g. "worth 25%", "20%") do not bound maxScore
    const isWeightPhrase = /(?:worth\s*\d|\bweight\b|%|بنسبة|وزن)/i.test(t.title);
    const explicitPts = isWeightPhrase ? null : extractExplicitPoints(t.title);
    if (explicitPts !== null && typeof t.maxScore === 'number' && Math.abs(explicitPts - t.maxScore) > 0.5) {
      delete t.score;
      delete t.maxScore;
      delete t.scoreDisplay;
      delete t.gradedAt;
      delete t.markProvisional;
      delete t.gradeSourceId;
      t.submissionStatus = (t.status === 'completed' || (t.id || '').startsWith('gbcol_')) ? 'submitted' : undefined;
      t.updatedAt = new Date(nowMs).toISOString();
      cleared++;
      continue;
    }

    // 2. A Blackboard gbcol_ task whose gradeSourceId points to a different column had a cross-matched mark
    const col = extractBbColId(t.id);
    if (col && t.gradeSourceId) {
      const srcCol = t.gradeSourceId.replace(/^(?:gb:|col_)/, '');
      if (srcCol !== col) {
        delete t.score;
        delete t.maxScore;
        delete t.scoreDisplay;
        delete t.gradedAt;
        delete t.markProvisional;
        t.gradeSourceId = `gb:${col}`;
        t.submissionStatus = t.status === 'completed' ? 'submitted' : undefined;
        t.updatedAt = new Date(nowMs).toISOString();
        cleared++;
        continue;
      }
    }

    // 3. Cross-course gradeSourceId check
    if (t.gradeSourceId) {
      const srcCol = t.gradeSourceId.replace(/^(?:gb:|col_)/, '');
      const ownerCourse = colToCourse.get(srcCol);
      const tCourse = (t.courseCode || t.courseName || '').toLowerCase().trim();
      if (ownerCourse && tCourse && ownerCourse !== tCourse) {
        delete t.score;
        delete t.maxScore;
        delete t.scoreDisplay;
        delete t.gradedAt;
        delete t.markProvisional;
        delete t.gradeSourceId;
        t.submissionStatus = t.status === 'completed' ? 'submitted' : undefined;
        t.updatedAt = new Date(nowMs).toISOString();
        cleared++;
        continue;
      }
    }

    // Homework, assignments, lab reports and projects can be submitted and graded early
    if (!isExamItem(t)) {
      if (t.status !== 'completed' && t.status !== 'dismissed') {
        t.status = 'completed';
        t.updatedAt = new Date(nowMs).toISOString();
      }
      continue;
    }
    const due = dueTime(t);
    if (isNaN(due) || due <= nowMs + MARK_SLACK_MS) continue;
    if (t.gradeSourceId) {
      t.gradeSourcesBefore = Array.from(new Set([...(t.gradeSourcesBefore || []), t.gradeSourceId]));
    }
    delete t.score;
    delete t.maxScore;
    delete t.scoreDisplay;
    delete t.gradeSourceId;
    delete t.submissionStatus;
    t.status = 'pending';
    t.updatedAt = new Date(nowMs).toISOString();
    cleared++;
  }
  return cleared;
}

/**
 * True when the update was graded before the task's date, so it is a practice run. A column once
 * refused for that reason is tried again when Blackboard dates its grade and the task's date has
 * since been corrected; a column with no grade date stays refused.
 */
/** A dated column graded after the one the task has its mark from replaces it (an undated practice column came first). */
function gradedLater(t: DeadlineTask, update: import('../../types').TaskSubmissionUpdate): boolean {
  const next = update.gradedAt ? new Date(update.gradedAt).getTime() : NaN;
  if (isNaN(next)) return false;
  const had = t.gradedAt ? new Date(t.gradedAt).getTime() : NaN;
  return isNaN(had) || next > had;
}

function gradedBeforeItem(t: DeadlineTask, update: import('../../types').TaskSubmissionUpdate, nowMs: number): boolean {
  if (!isExamItem(t)) return false;
  const due = dueTime(t);
  const gradedMs = update.gradedAt ? new Date(update.gradedAt).getTime() : nowMs;
  return !isNaN(due) && gradedMs + MARK_SLACK_MS < due;
}

export function applySubmissionUpdates(tasks: DeadlineTask[], updates: TaskSubmissionUpdate[], nowMs: number = Date.now()): number {
  const changedTasks = new Set<DeadlineTask>();
  const now = new Date(nowMs).toISOString();
  const snapBefore = new Map<DeadlineTask, string>(tasks.map(t => [t, JSON.stringify(t)]));
  dropImpossibleMarks(tasks, nowMs);
  for (const t of tasks) {
    if (JSON.stringify(t) !== snapBefore.get(t)) changedTasks.add(t);
  }

  // Strip any mark whose gradeSourceId belongs to a gradebook update from a different course
  for (const update of updates) {
    if (!update.sourceId) continue;
    const uCourse = parseCourseDetails(update.courseName || update.courseCode || '');
    const uCode = (update.courseCode || uCourse.code || '').toLowerCase().trim();
    const uName = (uCourse.name || update.courseName || '').toLowerCase().trim();
    for (const t of tasks) {
      if (t.gradeSourceId !== update.sourceId) continue;
      const tCourse = parseCourseDetails(t.courseName || t.courseCode || '');
      const tCode = (t.courseCode || tCourse.code || '').toLowerCase().trim();
      const tName = (tCourse.name || t.courseName || '').toLowerCase().trim();
      const sameCourse = (uCode && tCode && (uCode === tCode || (uCode.length >= 6 && tCode.length >= 6 && (uCode.startsWith(tCode) || tCode.startsWith(uCode))))) ||
        (uName && tName && (uName === tName || uName.includes(tName) || tName.includes(uName)));
      if (!sameCourse && (uCode || uName) && (tCode || tName)) {
        delete t.score;
        delete t.maxScore;
        delete t.scoreDisplay;
        delete t.gradedAt;
        delete t.markProvisional;
        delete t.gradeSourceId;
        t.submissionStatus = t.status === 'completed' ? 'submitted' : undefined;
        t.updatedAt = now;
        changedTasks.add(t);
        continue;
      }
      // Recover if a non-bonus Blackboard gradebook column was previously attached to a bonus task
      if (t.isBonus && !isBonusTitle(update.title)) {
        delete t.gradeSourceId;
        t.updatedAt = now;
        changedTasks.add(t);
      }
    }
  }

  for (const update of updates) {
    const src = update.sourceId;
    const seenEarly = (t: DeadlineTask) => Boolean(src && (t.gradeSourcesBefore || []).includes(src));
    const isDismissed = (t: DeadlineTask) => Boolean(src && (t.dismissedGradeSources || []).includes(src));
    if (update.submissionStatus === 'submitted') {
      const matches = findAllTasksForUpdate(tasks, update, t => !isDismissed(t));
      for (const match of matches) {
        const hadSpuriousMark = match.submissionStatus === 'graded' || match.score !== undefined || match.maxScore !== undefined || match.scoreDisplay !== undefined;
        const changed = match.submissionStatus !== 'submitted' ||
          match.status !== 'completed' ||
          hadSpuriousMark ||
          (!!src && match.gradeSourceId !== src);
        if (!changed) continue;
        delete match.score;
        delete match.maxScore;
        delete match.scoreDisplay;
        delete match.gradedAt;
        delete match.markProvisional;
        match.submissionStatus = 'submitted';
        if (src) match.gradeSourceId = src;
        if (update.submittedAt) match.submittedAt = update.submittedAt;
        if (update.submissionReceipt) match.submissionReceipt = update.submissionReceipt;
        match.status = 'completed';
        match.updatedAt = now;
        changedTasks.add(match);
      }
      continue;
    }

    const match = findTaskForUpdate(tasks, update, t => {
      if (isDismissed(t)) return false;
      if (src && t.id.endsWith(src.replace(/^gb:/, ''))) return true;
      return !(src && t.gradeSourceId && t.gradeSourceId !== src && !gradedLater(t, update) && !(t.markProvisional && !seenEarly(t))) &&
        !(seenEarly(t) && (gradedBeforeItem(t, update, nowMs) || (!update.gradedAt && !!t.gradeSourceId)));
    });
    if (!match) continue;
    const fromEarlyColumn = seenEarly(match);
    // Undated and first seen before the item: shown, but a mark from any other column replaces it
    const provisional = !update.gradedAt && (fromEarlyColumn || (!!match.markProvisional && match.gradeSourceId === src));
    if (fromEarlyColumn) {
      match.gradeSourcesBefore = match.gradeSourcesBefore!.filter(s => s !== src);
    }
    if (update.submissionStatus === 'graded') {
      const isDirectLmsSubmission = Boolean(src && /^(?:canvas_gb_|moodle_gb_|d2l_gb_|recipe_)/.test(src));
      if (isExamItem(match) && !isDirectLmsSubmission) {
        const due = dueTime(match);
        const gradedMs = update.gradedAt ? new Date(update.gradedAt).getTime() : nowMs;
        if (!isNaN(due) && gradedMs + MARK_SLACK_MS < due) {
          // Graded before the item took place: a different (practice) item. Remember it so it never lands here.
          if (src && !(match.gradeSourcesBefore || []).includes(src)) {
            match.gradeSourcesBefore = [...(match.gradeSourcesBefore || []), src];
            match.updatedAt = now;
          }
          continue;
        }
      }
      const isGbTask = (match.id || '').startsWith('gbcol_') || match.sourceSnippet === 'gradebook';
      const colDueChanged = isGbTask && !!update.dueDate && match.columnDueDate !== update.dueDate;
      const colCreatedChanged = !!update.columnCreated && match.columnCreated !== update.columnCreated;
      const colPosChanged = typeof update.columnPosition === 'number' && match.columnPosition !== update.columnPosition;
      const changed = match.submissionStatus !== 'graded' ||
        match.status !== 'completed' ||
        !!match.markProvisional !== provisional ||
        (!!src && match.gradeSourceId !== src) ||
        colDueChanged ||
        colCreatedChanged ||
        colPosChanged ||
        (update.score !== undefined && match.score !== update.score) ||
        (update.maxScore !== undefined && match.maxScore !== update.maxScore) ||
        (!!update.scoreDisplay && match.scoreDisplay !== update.scoreDisplay);
      if (!changed) continue;
      match.submissionStatus = 'graded';
      if (src) match.gradeSourceId = src;
      if (update.gradedAt) match.gradedAt = update.gradedAt;
      if (colDueChanged) match.columnDueDate = update.dueDate;
      if (colCreatedChanged) match.columnCreated = update.columnCreated;
      if (colPosChanged) match.columnPosition = update.columnPosition;
      if (provisional) match.markProvisional = true;
      else delete match.markProvisional;
      if (update.score !== undefined) match.score = update.score;
      if (update.maxScore !== undefined) match.maxScore = update.maxScore;
      if (update.scoreDisplay) match.scoreDisplay = update.scoreDisplay;
      match.status = 'completed';
      match.updatedAt = now;
      changedTasks.add(match);
    }
  }

  // Any non-exam task with a released mark in the gradebook is automatically marked as completed,
  // even if its due date is far in the future or the student forgot to mark it as done.
  for (const t of tasks) {
    if (t.submissionStatus === 'graded' && !isExamItem(t) && t.status !== 'completed' && t.status !== 'dismissed') {
      t.status = 'completed';
      t.updatedAt = now;
      changedTasks.add(t);
    }
  }

  return changedTasks.size;
}

/** True when the due date is on the same calendar day the task was created: a scan-time placeholder, not a real date. */
export function hasScanTimeDueDate(t: Pick<DeadlineTask, 'dueDate' | 'createdAt'>): boolean {
  return Boolean(t.dueDate && t.createdAt && t.dueDate.slice(0, 10) === t.createdAt.slice(0, 10));
}

/** A completed official gradebook mark (not announced) whose due date is only a scan-time placeholder. */
function needsGradebookDateReset(t: DeadlineTask): boolean {
  return Boolean(
    t && t.id && t.id.startsWith('gbcol_') && t.status === 'completed' && t.sourceSnippet === 'gradebook' &&
    !t.announcementId && hasScanTimeDueDate(t)
  );
}

/**
 * Identifies synthetic deadline tasks created from gradebook columns.
 * Gradebook columns are for marks and grades only; they must never be deadline tasks on the calendar.
 *
 * Targets:
 * 1. Any task with id starting with 'gbmark_'.
 * 2. Completed gradebook column tasks ('gbcol_') with artificial scan-time due dates.
 * 3. Duplicate exam items (e.g. 'EAP Midterm Exam') where an announced exam ('Midterm') already exists.
 * 4. Completed local tasks with empty description and matching sourceSnippet that duplicate an existing real task.
 */
export function isSyntheticGradebookTask(t: DeadlineTask, allTasks?: DeadlineTask[]): boolean {
  if (!t || !t.id) return false;
  const id = t.id;

  // 1. Any task with id starting with gbmark_ is always synthetic
  if (id.startsWith('gbmark_')) return true;

  if (id.startsWith('gbcol_')) {
    // Duplicate exam items: if this is an exam and another non-gbcol exam exists in the same course
    if (allTasks && isExamItem(t)) {
      const hasOtherExam = allTasks.some(other => {
        if (!other || other.id === t.id || other.id.startsWith('gbcol_') || other.id.startsWith('gbmark_') || !isExamItem(other)) {
          return false;
        }
        const res = parseCourseDetails(`${other.courseCode || ''} ${other.courseName || ''}`);
        const sRes = parseCourseDetails(`${t.courseCode || ''} ${t.courseName || ''}`);
        const sName = (sRes.name || t.courseName || '').toLowerCase().trim();
        const oName = (res.name || other.courseName || '').toLowerCase().trim();
        const sCode = (sRes.code || t.courseCode || '').toLowerCase().trim();
        const oCode = (res.code || other.courseCode || '').toLowerCase().trim();
        const sameCourse = (sCode && oCode && (sCode === oCode || (sCode.length >= 6 && oCode.length >= 6 && (sCode.startsWith(oCode) || oCode.startsWith(sCode))))) ||
          (sName && oName && (sName === oName || sName.includes(oName) || oName.includes(sName)));
        if (!sameCourse) return false;

        const isMidterm = /(?:\bmidterm\b|نصفي)/i.test(t.title) && /(?:\bmidterm\b|نصفي)/i.test(other.title);
        const isFinal = /(?:\bfinal\b|نهائي)/i.test(t.title) && /(?:\bfinal\b|نهائي)/i.test(other.title);
        if (!isMidterm && !isFinal) return false;

        const tNums = (t.title.replace(/\(\s*\d+(?:\.\d+)?\s*(?:pts?|points?|marks?|درجات|درجة|علامات|علامة)?\s*\)/gi, ' ').match(/\d+/g) || []).map(Number);
        const oNums = (other.title.replace(/\(\s*\d+(?:\.\d+)?\s*(?:pts?|points?|marks?|درجات|درجة|علامات|علامة)?\s*\)/gi, ' ').match(/\d+/g) || []).map(Number);
        if (tNums.length > 0 && oNums.length > 0 && !tNums.some(n => oNums.includes(n))) return false;
        return true;
      });
      if (hasOtherExam) return true;
    }

    // 2. Completed gradebook column tasks whose due date is just the day they were created (a scan-time
    // placeholder). Marks with an official gradebook source are kept; purgeSyntheticGradebookTasks clears
    // their placeholder date. This predicate never changes the task it is given.
    if (t.status === 'completed' && hasScanTimeDueDate(t) && !t.announcementId) {
      return t.sourceSnippet !== 'gradebook';
    }
  }

  return false;
}

/**
 * Removes synthetic deadline tasks created from gradebook columns (starting with gbcol_ or gbmark_).
 * Gradebook columns are for marks and grades only; they must never be deadline tasks on the calendar.
 *
 * If any synthetic task carried a real score for a matching task in the course (e.g. EAP Midterm Exam -> Midterm),
 * the mark is transferred to the real task so no legitimate grade is lost.
 */
export function purgeSyntheticGradebookTasks(tasks: DeadlineTask[]): { cleaned: DeadlineTask[]; purgedIds: string[]; normalizedIds: string[] } {
  if (!Array.isArray(tasks) || tasks.length === 0) return { cleaned: [], purgedIds: [], normalizedIds: [] };

  // Step 1: official gradebook marks that still carry a scan-time placeholder due date lose that date.
  // The task is copied, never edited in place, and gets a new updatedAt (Rule 5): the cloud copy still has
  // the placeholder, and without the bump the older cloud copy would win the next merge and bring it back.
  // This happens once; afterwards the date is empty and nothing matches again.
  const normalizedIds: string[] = [];
  const nowIso = new Date().toISOString();
  const work = tasks.map(t => {
    if (needsGradebookDateReset(t)) {
      normalizedIds.push(t.id);
      return { ...t, dueDate: '', hasSpecificTime: false, updatedAt: nowIso };
    }
    return t;
  });

  const synthetic = work.filter(t => isSyntheticGradebookTask(t, work));
  if (synthetic.length === 0) return { cleaned: normalizedIds.length > 0 ? work : tasks, purgedIds: [], normalizedIds };

  const purgedIds = synthetic.map(t => t.id);
  const syntheticSet = new Set(purgedIds);
  const realTasks = work.filter(t => !syntheticSet.has(t.id));

  // Transfer marks from purged synthetic tasks to matching real tasks in the same course
  for (const s of synthetic) {
    if (s.submissionStatus !== 'graded' || typeof s.score !== 'number') continue;

    // First try standard findTaskForUpdate
    let realMatch = findTaskForUpdate(realTasks, {
      courseName: s.courseName,
      courseCode: s.courseCode,
      title: s.title,
      submissionStatus: 'graded',
      score: s.score,
      maxScore: s.maxScore,
      sourceId: s.gradeSourceId
    });

    // If not found and this is an exam (e.g. "EAP Midterm Exam"), match to the course's midterm exam
    if (!realMatch && isExamItem(s)) {
      realMatch = realTasks.find(other => {
        if (!other || !isExamItem(other)) return false;
        const res = parseCourseDetails(`${other.courseCode || ''} ${other.courseName || ''}`);
        const sRes = parseCourseDetails(`${s.courseCode || ''} ${s.courseName || ''}`);
        const sName = (sRes.name || s.courseName || '').toLowerCase();
        const oName = (res.name || other.courseName || '').toLowerCase();
        const sCode = (sRes.code || s.courseCode || '').toLowerCase();
        const oCode = (res.code || other.courseCode || '').toLowerCase();
        const sameCourse = (sCode && oCode && sCode === oCode) || (sName && oName && (sName.includes(oName) || oName.includes(sName)));
        if (!sameCourse) return false;
        if (/(?:\bmidterm\b|نصفي)/i.test(s.title) && /(?:\bmidterm\b|نصفي)/i.test(other.title)) return true;
        if (/(?:\bfinal\b|نهائي)/i.test(s.title) && /(?:\bfinal\b|نهائي)/i.test(other.title)) return true;
        return false;
      });
    }

    if (realMatch) {
      // Copy before writing so the caller's (or the cloud copy's) task object is not edited in place
      const idx = realTasks.indexOf(realMatch);
      if (idx >= 0) {
        realMatch = { ...realMatch };
        realTasks[idx] = realMatch;
      }
      realMatch.submissionStatus = 'graded';
      realMatch.score = s.score;
      realMatch.maxScore = s.maxScore;
      realMatch.scoreDisplay = s.scoreDisplay || `${s.score} / ${s.maxScore}`;
      if (s.gradeSourceId) realMatch.gradeSourceId = s.gradeSourceId;
      if (s.gradedAt) realMatch.gradedAt = s.gradedAt;
      realMatch.status = 'completed';
      realMatch.updatedAt = new Date().toISOString();
    }
  }

  return { cleaned: realTasks, purgedIds, normalizedIds };
}
