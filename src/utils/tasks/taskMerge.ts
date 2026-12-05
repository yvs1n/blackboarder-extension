import { DeadlineTask } from '../../types';
import {
  resolveCourseInfo, isValidTask, stripAutoNotes, toEnglishDeadlineTitle,
  mergeAnnouncementTexts, isBareTypeTitle, isRelativeAssessmentTitle, isSameDayExamAndFollowUp
} from '../../core/courseHelper';
import { buildTaskArabicMirror } from '../../core/arabicTranslator';
import { resolveLatestFieldsFromNotes } from '../../core/announcementReconcile';
import { coreTitle, isPracticeTitle } from './streamParser';
import { extractAssessmentNumber, extractExplicitPoints, resolveSingletonSyllabusKey } from '../../core/syllabusWeights';
import { isExamItem, hasScanTimeDueDate } from '../marks/gradebook';
import { sanitizeTaskMarks, sanitizeTaskListMarks } from './taskMarkSanitize';
import { canPairBonusWithScannedTask, isBonusTaskText, areTasksIncompatibleForDedup } from '../../core/makeupFilter';
import { evaluateTaskList } from '../../rulebook';

export { extractAssessmentNumber, sanitizeTaskMarks, sanitizeTaskListMarks };

export type TombstoneMap = Record<string, string>;

function taskTime(task: DeadlineTask): number {
  return new Date(task.updatedAt || task.createdAt || 0).getTime() || 0;
}

/** Union of two tombstone maps; for the same id the later deletion time wins. */
export function mergeTombstones(a: TombstoneMap = {}, b: TombstoneMap = {}): TombstoneMap {
  const out: TombstoneMap = { ...a };
  for (const [id, time] of Object.entries(b)) {
    const existing = out[id];
    if (!existing || new Date(time).getTime() > new Date(existing).getTime()) {
      out[id] = time;
    }
  }
  return out;
}

function isDeleted(task: DeadlineTask, tombstones: TombstoneMap): boolean {
  const tomb = tombstones[task.id];
  if (!tomb) return false;
  const tombTime = new Date(tomb).getTime();
  return !isNaN(tombTime) && tombTime >= taskTime(task);
}

// Optional fields: when the cloud copy is newer and omits one of these, the
// omission is deliberate (the user cleared it or a bogus mark was dropped) and must propagate.
const OPTIONAL_FIELDS = [
  'room', 'notes', 'summary', 'weight', 'weightDisplay', 'syllabusNote',
  'visibility', 'hiddenReason', 'hiddenReasonLabel', 'visibilityLocked',
  'isBonus', 'bonusUnit', 'bonusTarget', 'bonusTargetLabel', 'dismissedGradeSources', 'gradeSourcesBefore', 'ignoreMark',
  'submissionStatus', 'score', 'maxScore', 'scoreDisplay', 'gradeFeedback', 'gradedAt', 'completedAt',
  'gradeSourceId', 'markProvisional', 'submittedAt', 'submissionReceipt', 'timeSource', 'ar'
] as const;

// Fields that fill a gap on a locally-newer task without overriding local edits.
const GAP_FILL_FIELDS = [
  'courseName', 'courseCode', 'notes', 'room', 'description', 'sourceSnippet', 'summary',
  'columnDueDate', 'columnCreated', 'columnPosition', 'announcementPostedAt', 'timeSource',
  'weight', 'weightDisplay', 'syllabusNote', 'gradeFeedback', 'completedAt',
  'bonusUnit', 'bonusTarget', 'bonusTargetLabel'
] as const;

function adoptCloud(local: DeadlineTask, cloud: DeadlineTask): DeadlineTask {
  const merged: any = {
    ...local,
    ...cloud,
    courseName: cloud.courseName || local.courseName,
    courseCode: cloud.courseCode !== undefined ? cloud.courseCode : local.courseCode,
    title: cloud.title || local.title,
    dueDate: cloud.dueDate || local.dueDate,
    type: cloud.type || local.type,
    priority: cloud.priority || local.priority,
    status: cloud.status || local.status,
    updatedAt: cloud.updatedAt || local.updatedAt
  };
  if (cloud.userEdited || local.userEdited) {
    merged.userEdited = true;
  }
  for (const field of OPTIONAL_FIELDS) {
    if ((cloud as any)[field] === undefined) delete merged[field];
  }
  return sanitizeTaskMarks(merged as DeadlineTask);
}

// Fields the student edits by hand: on a task they edited, an empty one was cleared on purpose
const STUDENT_FIELDS = new Set<string>(['notes', 'room', 'weight', 'weightDisplay']);

function fillGaps(local: DeadlineTask, cloud: DeadlineTask, sameTime: boolean): DeadlineTask {
  const merged: any = { ...local };
  if (local.userEdited || cloud.userEdited) {
    merged.userEdited = true;
  }
  // Only a strictly newer local edit keeps its cleared fields; an older cloud copy must not refill them
  const clearedOnPurpose = Boolean(local.userEdited) && !sameTime;
  for (const field of GAP_FILL_FIELDS) {
    if (clearedOnPurpose && STUDENT_FIELDS.has(field)) continue;
    const localVal = (local as any)[field];
    const cloudVal = (cloud as any)[field];
    const localEmpty = localVal === undefined || localVal === null || localVal === '';
    const cloudHas = cloudVal !== undefined && cloudVal !== null && cloudVal !== '';
    if (localEmpty && cloudHas) merged[field] = cloudVal;
  }
  if (sameTime && cloud.status && cloud.status !== local.status) {
    merged.status = cloud.status;
  }
  return sanitizeTaskMarks(merged as DeadlineTask);
}

/**
 * Safely compares tasks chronologically without producing NaN sort instability:
 * 1. Tasks with valid due dates sort earliest first.
 * 2. Tasks with empty or invalid due dates sort stably after dated tasks.
 * 3. Ties break by createdAt timestamp, then by task id.
 */
export function compareTasksChronologically(a: DeadlineTask, b: DeadlineTask): number {
  const timeA = a.dueDate ? new Date(a.dueDate).getTime() : NaN;
  const timeB = b.dueDate ? new Date(b.dueDate).getTime() : NaN;
  const validA = !isNaN(timeA);
  const validB = !isNaN(timeB);

  if (validA && validB) {
    if (timeA !== timeB) return timeA - timeB;
    return a.id.localeCompare(b.id);
  }
  if (validA) return -1;
  if (validB) return 1;

  const createdA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const createdB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (!isNaN(createdA) && !isNaN(createdB) && createdA !== createdB) {
    return createdA - createdB;
  }
  return a.id.localeCompare(b.id);
}

/**
 * Merges the cloud task list into the local list.
 * - Newer `updatedAt` wins per task; a locally-newer task is never overridden.
 * - Tombstones delete matching tasks on either side unless the task was edited after the deletion.
 * - Cloud-only tasks are added unless tombstoned.
 */
export function mergeCloudTasks(
  localTasks: DeadlineTask[],
  cloudTasks: DeadlineTask[],
  tombstones: TombstoneMap = {}
): { tasks: DeadlineTask[]; changed: boolean } {
  const merged = new Map<string, DeadlineTask>();
  let changed = false;

  const cleanLocal = sanitizeTaskListMarks(localTasks || []);
  const cleanCloud = sanitizeTaskListMarks(cloudTasks || []);

  for (let i = 0; i < cleanLocal.length; i++) {
    const task = cleanLocal[i];
    if (JSON.stringify(task) !== JSON.stringify(localTasks[i])) {
      changed = true;
    }
    if (isDeleted(task, tombstones)) {
      changed = true;
      continue;
    }
    merged.set(task.id, task);
  }

  for (const cloud of cleanCloud) {
    if (isDeleted(cloud, tombstones)) continue;

    const local = merged.get(cloud.id);
    if (!local) {
      // A task this device's cleanup removed (junk, not tombstoned) must not come back from
      // a cloud copy written before the cleanup reached it.
      if (!isValidTask(cloud)) continue;
      merged.set(cloud.id, cloud);
      changed = true;
      continue;
    }

    const localTime = taskTime(local);
    const cloudTime = taskTime(cloud);
    const next = cloudTime > localTime ? adoptCloud(local, cloud) : fillGaps(local, cloud, cloudTime === localTime);
    if (JSON.stringify(next) !== JSON.stringify(local)) {
      merged.set(cloud.id, next);
      changed = true;
    }
  }

  const rawTasks = Array.from(merged.values());

  // Notes a scan wrote (not the student) must not come back from another device's copy
  const tasks = sanitizeTaskListMarks(rawTasks).map((t, idx) => {
    const clean = stripAutoNotes(t);
    if (clean !== t || JSON.stringify(clean) !== JSON.stringify(rawTasks[idx])) changed = true;
    // If a task has a released mark in the gradebook, it is automatically completed even with far-future deadline
    if (clean.submissionStatus === 'graded' && clean.status !== 'completed' && clean.status !== 'dismissed') {
      clean.status = 'completed';
      changed = true;
    }
    return clean;
  }).sort(compareTasksChronologically);
  return { tasks, changed };
}

/**
 * Normalizes assessment type category for grouping series:
 * 'hw', 'homework', 'assignment' -> 'assignment'
 * 'quiz', 'test' -> 'quiz'
 * 'exam', 'midterm', 'final' -> 'exam'
 * 'lab' -> 'lab'
 * 'project' -> 'project'
 */
export function normalizeAssessmentType(type?: string): string {
  const t = (type || 'assignment').toLowerCase().trim();
  if (t === 'hw' || t === 'homework' || t === 'assignment') return 'assignment';
  if (t === 'quiz' || t === 'test') return 'quiz';
  if (t === 'exam' || t === 'midterm' || t === 'final') return 'exam';
  if (t === 'lab') return 'lab';
  if (t === 'project') return 'project';
  return t;
}

/**
 * Returns series information (e.g. "1 of 2", "2 of 2") for an assessment task within its subject and type.
 * When multiple assessments of the same type exist for a subject (e.g. Quiz 1 and Quiz 2 in Physics 1),
 * returns { index: 1, total: 2, label: '1 of 2' }.
 * If only 1 assessment of that type exists, returns null.
 */
export function getTaskSeriesInfo(
  task: DeadlineTask,
  allTasks: DeadlineTask[]
): { index: number; total: number; label: string } | null {
  if (!task || !Array.isArray(allTasks)) return null;

  const targetCourse = resolveCourseInfo(task).courseName.toLowerCase();
  const targetType = normalizeAssessmentType(task.type);

  // Group all non-dismissed tasks belonging to the exact same course and assessment category
  const seriesPool = allTasks.filter(t => {
    if (!t || t.status === 'dismissed') return false;
    const c = resolveCourseInfo(t).courseName.toLowerCase();
    if (c !== targetCourse) return false;
    const ty = normalizeAssessmentType(t.type);
    return ty === targetType;
  });

  // Only number when there are 2 or more in the series
  if (seriesPool.length < 2) {
    return null;
  }

  // Sort series chronologically (earliest dueDate first)
  seriesPool.sort((a, b) => {
    const timeA = new Date(a.dueDate).getTime() || 0;
    const timeB = new Date(b.dueDate).getTime() || 0;
    if (timeA !== timeB) return timeA - timeB;
    const createdA = new Date(a.createdAt || 0).getTime() || 0;
    const createdB = new Date(b.createdAt || 0).getTime() || 0;
    if (createdA !== createdB) return createdA - createdB;
    return a.id.localeCompare(b.id);
  });

  const index = seriesPool.findIndex(t => t.id === task.id) + 1;
  if (index <= 0) return null;

  return {
    index,
    total: seriesPool.length,
    label: `${index} of ${seriesPool.length}`
  };
}

const UNKNOWN_COURSE = /^(?:|uos|course|general course|other)$/;

/**
 * A course name without the decorations Blackboard adds in some places and not others:
 * a leading course code ("PHYS 101 - "), brackets ("(Lecture)") and a trailing section ("- 12").
 */
function courseNameKey(name: string): string {
  return name.toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/^\s*[a-z]{2,6}\s?-?\d{3,4}[a-z]?\b\s*[-\u2013:|]?\s*/i, '')
    .replace(/\s*(?:[-\u2013:|]\s*(?:section|sec|s)?|\b(?:section|sec))\s*\d{1,3}[a-z]?\s*$/i, '')
    .replace(/[^a-z0-9\u0600-\u06FF]/g, '');
}

/**
 * How two tasks' courses compare. 'unknown' means one of them names no course at all
 * (the stream sometimes gives none), which only a stronger title and date check can settle.
 */
function compareTaskCourses(a: DeadlineTask, b: DeadlineTask): 'same' | 'different' | 'unknown' {
  const infoA = resolveCourseInfo(a);
  const infoB = resolveCourseInfo(b);
  const nameA = infoA.courseName.trim().toLowerCase();
  const nameB = infoB.courseName.trim().toLowerCase();
  if (nameA === nameB && !UNKNOWN_COURSE.test(nameA)) return 'same';
  if (UNKNOWN_COURSE.test(nameA) || UNKNOWN_COURSE.test(nameB)) {
    return UNKNOWN_COURSE.test(nameA) && UNKNOWN_COURSE.test(nameB) ? 'same' : 'unknown';
  }
  const codeA = infoA.courseCode.replace(/\s+/g, '').toUpperCase();
  const codeB = infoB.courseCode.replace(/\s+/g, '').toUpperCase();
  if (codeA && codeB && codeA !== 'UOS' && codeB !== 'UOS') return codeA === codeB ? 'same' : 'different';
  const keyA = courseNameKey(nameA);
  const keyB = courseNameKey(nameB);
  return keyA.length >= 4 && keyA === keyB ? 'same' : 'different';
}

/**
 * Checks if two tasks represent the exact same real-world deadline.
 */
export function areTasksDuplicates(a: DeadlineTask, b: DeadlineTask, allTasks?: Iterable<DeadlineTask>): boolean {
  if (!a || !b) return false;
  if (a.id === b.id) return true;

  const courses = compareTaskCourses(a, b);
  if (courses === 'different') return false;

  // A practice run, mock exam, makeup, review, or incompatible status/visibility never merges with an active exam
  if (isPracticeTitle(a.title) !== isPracticeTitle(b.title) || areTasksIncompatibleForDedup(a, b)) return false;

  // A bonus mark / bonus deadline only merges with a normal scanned task when allowed by course/quota rules
  if (!canPairBonusWithScannedTask(a, b, allTasks)) return false;
  const bonusMismatchPaired = isBonusTaskText(a) !== isBonusTaskText(b);

  const cleanA = (a.title || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]/g, '');
  const cleanB = (b.title || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]/g, '');

  if (courses === 'unknown') {
    // One copy names no course: only the same title on the same day is the same deadline
    const dayA = new Date(a.dueDate).getTime();
    const dayB = new Date(b.dueDate).getTime();
    if (isNaN(dayA) || isNaN(dayB)) return false;
    return !!cleanA && cleanA === cleanB &&
      new Date(dayA).toISOString().slice(0, 10) === new Date(dayB).toISOString().slice(0, 10);
  }

  // Exact same grade source ID from gradebook column (e.g. col__1924969_1) when in the same course
  if (a.gradeSourceId && b.gradeSourceId && a.gradeSourceId === b.gradeSourceId) return true;

  // One announcement can announce several deadlines, so a shared announcement only
  // means "same task" when the titles also match.
  if (a.announcementId && b.announcementId && a.announcementId === b.announcementId && cleanA === cleanB) return true;

  const typeA = normalizeAssessmentType(a.type);
  const typeB = normalizeAssessmentType(b.type);

  // Check assessment sequence numbers (e.g. Quiz 1 vs Quiz 2)
  const numA = extractAssessmentNumber(a.title);
  const numB = extractAssessmentNumber(b.title);

  // If both have explicit sequence numbers and they differ, they are NEVER duplicates
  if (numA !== null && numB !== null && numA !== numB) {
    return false;
  }

  const timeA = new Date(a.dueDate).getTime();
  const timeB = new Date(b.dueDate).getTime();
  const hasTimeA = !isNaN(timeA);
  const hasTimeB = !isNaN(timeB);
  const diffMs = (hasTimeA && hasTimeB) ? Math.abs(timeA - timeB) : Infinity;

  if (bonusMismatchPaired && typeA === typeB) {
    return true;
  }
  if (isBonusTaskText(a) && isBonusTaskText(b) && typeA === typeB && !(numA !== null && numB !== null && numA !== numB)) {
    return true;
  }

  // Case 0: Singleton assessment deduplication within the same course:
  // 1. Midterm exams (only 1 midterm exam per course unless explicitly numbered Midterm 1 vs Midterm 2)
  // 0. Strict syllabus-category / singleton restriction (at most 1 deliverable per singleton component)
  const singletonA = resolveSingletonSyllabusKey(a);
  const singletonB = resolveSingletonSyllabusKey(b);
  if (singletonA && singletonB && singletonA === singletonB) {
    if (!(numA !== null && numB !== null && numA !== numB)) {
      return true;
    }
  }
  const practiceRe = /\b(?:practice|mock|trial|sample|dry\s*run|review|make[\s-]*up)\b|تجريبي/i;
  const isBareExamA = typeA === 'exam' && numA === null && !practiceRe.test(a.title) && isBareTypeTitle(a.title);
  const isBareExamB = typeB === 'exam' && numB === null && !practiceRe.test(b.title) && isBareTypeTitle(b.title);
  if ((isBareExamA && (singletonB === 'cat:final' || singletonB === 'cat:midterm')) ||
      (isBareExamB && (singletonA === 'cat:final' || singletonA === 'cat:midterm'))) {
    const msA = new Date(a.dueDate).getTime();
    const msB = new Date(b.dueDate).getTime();
    if (!isNaN(msA) && !isNaN(msB) && Math.abs(msA - msB) <= 14 * 24 * 60 * 60 * 1000) {
      return true;
    }
  }

  // 1. Midterms (match explicitly labeled midterms unless explicitly Midterm 1 vs Midterm 2)
  const isMidA = /(?:\bmid[\s_-]*terms?\b|نصفي)/i.test(a.title) || (a.type === 'exam' && /mid/i.test(a.title));
  const isMidB = /(?:\bmid[\s_-]*terms?\b|نصفي)/i.test(b.title) || (b.type === 'exam' && /mid/i.test(b.title));
  if (isMidA && isMidB) {
    if (!(numA !== null && numB !== null && numA !== numB)) {
      return true;
    }
  }

  // 2. Final exams (strictly 1 final exam per course)
  const isFinA = /(?:\bfinals?\b|نهائي)/i.test(a.title) || (a.type === 'exam' && /final/i.test(a.title));
  const isFinB = /(?:\bfinals?\b|نهائي)/i.test(b.title) || (b.type === 'exam' && /final/i.test(b.title));
  if (isFinA && isFinB) {
    if (!(numA !== null && numB !== null && numA !== numB)) {
      return true;
    }
  }

  // 3. Homeworks and Assignments with matching sequence number (e.g. HW 1 vs Assignment 1 vs Homework 1 vs واجب 1)
  const isHwA = /(?:assignment|homework|hw|problem\s*set|asmt|واجب)/i.test(a.title) || typeA === 'assignment';
  const isHwB = /(?:assignment|homework|hw|problem\s*set|asmt|واجب)/i.test(b.title) || typeB === 'assignment';
  if (isHwA && isHwB) {
    if (numA !== null && numB !== null && numA === numB) {
      return true;
    }
  }

  // 4. Same assessment number for quizzes, labs, or same assessment type
  if (numA !== null && numB !== null && numA === numB) {
    const isQuizA = /quiz|كويز/i.test(a.title);
    const isQuizB = /quiz|كويز/i.test(b.title);
    if (isQuizA && isQuizB) return true;
    const isLabA = /lab|تقرير/i.test(a.title);
    const isLabB = /lab|تقرير/i.test(b.title);
    if (isLabA && isLabB) return true;
    if (typeA === typeB && !((isQuizA && isLabB) || (isLabA && isQuizB))) {
      return true;
    }
  }

  // 5. Course Projects (Course Project, Term Project, مشروع)
  const isPrjA = /project|مشروع|بحث/i.test(a.title) || typeA === 'project';
  const isPrjB = /project|مشروع|بحث/i.test(b.title) || typeB === 'project';
  if (isPrjA && isPrjB) {
    if ((numA !== null && numB !== null && numA === numB) || (numA === null && numB === null)) {
      return true;
    }
  }

  // Case 0b: Normalized coreTitle match within the same course (e.g. "3rd quiz" and "Quiz 3")
  const coreA = coreTitle(a.title);
  const coreB = coreTitle(b.title);
  if (coreA && coreB && coreA.length >= 4 && coreA === coreB) {
    return true;
  }

  const compatibleCoursework = (typeA === typeB) ||
    ((typeA === 'assignment' || typeA === 'project' || typeA === 'lab') &&
     (typeB === 'assignment' || typeB === 'project' || typeB === 'lab'));

  // Case 0c: Both are exams in the same course (e.g. "Midterm" and "EAP Midterm Exam", or "Final" and "Final Exam")
  if (isExamItem(a) && isExamItem(b)) {
    const isMidA = /(?:\bmidterm\b|نصفي)/i.test(a.title);
    const isMidB = /(?:\bmidterm\b|نصفي)/i.test(b.title);
    const isFinA = /(?:\bfinal\b|نهائي)/i.test(a.title);
    const isFinB = /(?:\bfinal\b|نهائي)/i.test(b.title);
    if ((isMidA && isMidB) || (isFinA && isFinB)) {
      if (!(numA !== null && numB !== null && numA !== numB)) {
        return true;
      }
    }
  }

  // Case 0d: Gradebook task matching an announcement task in the same course
  const isGbA = (a.id || '').startsWith('gbcol_') || a.sourceSnippet === 'gradebook';
  const isGbB = (b.id || '').startsWith('gbcol_') || b.sourceSnippet === 'gradebook';
  if ((isGbA || isGbB) && !(isGbA && isGbB)) {
    const isQuizA = /quiz|كويز/i.test(a.title);
    const isQuizB = /quiz|كويز/i.test(b.title);
    const isLabA = /lab|تقرير/i.test(a.title);
    const isLabB = /lab|تقرير/i.test(b.title);
    const isAssignA = /assignment|hw|homework|واجب/i.test(a.title);
    const isAssignB = /assignment|hw|homework|واجب/i.test(b.title);
    const sameAssessType = (isQuizA && isQuizB) || (isLabA && isLabB) || (isAssignA && isAssignB) || (typeA === typeB);
    const eitherBare = isBareTypeTitle(a.title) || isBareTypeTitle(b.title);
    if (numA !== null && numB !== null && numA === numB && sameAssessType) return true;
    if (!eitherBare && cleanA && cleanB && Math.min(cleanA.length, cleanB.length) >= 5 && (cleanA === cleanB || cleanA.includes(cleanB) || cleanB.includes(cleanA)) && sameAssessType) return true;
    if (!eitherBare && coreA && coreB && coreA.length >= 4 && (coreA === coreB || coreA.includes(coreB) || coreB.includes(coreA)) && sameAssessType) return true;
  }

  const isGenericA = /^(?:assignment|homework|hw|due|duedate|task|untitled)$/i.test(a.title.trim());
  const isGenericB = /^(?:assignment|homework|hw|due|duedate|task|untitled)$/i.test(b.title.trim());

  // Case 1: Same exact due date timestamp (within 5 minutes) for the same course
  if (diffMs <= 5 * 60 * 1000) {
    // If one is generic title (e.g. Blackboard stream "Assignment" vs "Measuring Density - Lab Report")
    if (isGenericA || isGenericB) return true;
    // Or if types match
    if (typeA === typeB) return true;
    // Or if titles match or contain each other
    if (cleanA && cleanB && (cleanA === cleanB || cleanA.includes(cleanB) || cleanB.includes(cleanA))) return true;
  }

  // Case 2: Same calendar day (YYYY-MM-DD) for the same course
  if (hasTimeA && hasTimeB) {
    const dateStrA = new Date(a.dueDate).toISOString().slice(0, 10);
    const dateStrB = new Date(b.dueDate).toISOString().slice(0, 10);

    if (dateStrA === dateStrB) {
      if (cleanA && cleanB && (cleanA === cleanB || cleanA.includes(cleanB) || cleanB.includes(cleanA))) {
        if (typeA === typeB || isGenericA || isGenericB || compatibleCoursework) return true;
      }
      if (coreA && coreB && coreA.length >= 4 && (coreA.includes(coreB) || coreB.includes(coreA)) && compatibleCoursework) return true;
      if (isSameDayExamAndFollowUp(a, b, extractAssessmentNumber)) return true;
    }
  }

  return false;
}

/**
 * Merges two duplicate tasks into a single comprehensive task, preserving user edits,
 * the most specific title, and completed status.
 */
export function mergeDuplicatePair(rawExisting: DeadlineTask, rawIncoming: DeadlineTask): DeadlineTask {
  const existing = sanitizeTaskMarks(rawExisting);
  const incoming = sanitizeTaskMarks(rawIncoming);
  const isUserEdited = Boolean(existing.userEdited || incoming.userEdited);

  // Stable ID: preserve Banner structured exam IDs, else prefer announcement / gradebook IDs
  let id = existing.id;
  const isBannerExam = (s: string) => (s || '').startsWith('banner_exam_');
  const isAnnouncement = (s: string) => (s || '').startsWith('task_') || (s || '').startsWith('ann_');
  if (isBannerExam(existing.id)) id = existing.id;
  else if (isBannerExam(incoming.id)) id = incoming.id;
  else if (isAnnouncement(existing.id)) id = existing.id;
  else if (isAnnouncement(incoming.id)) id = incoming.id;
  else if (incoming.id.startsWith('gbcol_') && !existing.id.startsWith('gbcol_')) id = incoming.id;
  else if (existing.id.startsWith('stream_UOS_Assignment_') && !incoming.id.startsWith('stream_UOS_Assignment_')) id = incoming.id;

  // Type: preserve exam when merged with generic/AI follow-up, else prefer specific type over generic assignment
  const type = (existing.type === 'exam' || incoming.type === 'exam')
    ? 'exam'
    : ((existing.type && existing.type !== 'assignment' ? existing.type : incoming.type) || existing.type);

  const existingManualOrEdited = Boolean(existing.userEdited || existing.extractedBy === 'manual');
  const incomingManualOrEdited = Boolean(incoming.userEdited || incoming.extractedBy === 'manual');
  const isBonusMerged = Boolean(existing.isBonus || incoming.isBonus || isBonusTaskText(existing) || isBonusTaskText(incoming));
  const bonusSource = existing.isBonus ? existing : (incoming.isBonus ? incoming : null);

  // Title: student edits / manual entries win (Rule 3)
  let title = existing.title;
  const isExtensionWrapper = (s: string) => /^(?:تمديد\s*(?:فترة|موعد)?|موعد\s*تسليم|إعلان\s*:)/i.test((s || '').trim());
  if (existingManualOrEdited && !incomingManualOrEdited) {
    title = existing.title;
  } else if (incomingManualOrEdited && !existingManualOrEdited) {
    title = incoming.title;
  } else if (incoming.id.startsWith('gbcol_') && !existing.id.startsWith('gbcol_') && isExtensionWrapper(existing.title)) {
    title = incoming.title;
  } else if (existing.id.startsWith('gbcol_') && !incoming.id.startsWith('gbcol_') && isExtensionWrapper(incoming.title)) {
    title = existing.title;
  } else {
    const isExistingGeneric = isBareTypeTitle(existing.title) || isRelativeAssessmentTitle(existing.title);
    const isIncomingGeneric = isBareTypeTitle(incoming.title) || isRelativeAssessmentTitle(incoming.title);
    const hasArabicEx = /[\u0600-\u06FF]/.test(existing.title);
    const hasArabicInc = /[\u0600-\u06FF]/.test(incoming.title);
    if (hasArabicEx && !hasArabicInc) title = incoming.title;
    else if (!hasArabicEx && hasArabicInc) title = existing.title;
    else if (isExistingGeneric && !isIncomingGeneric) title = incoming.title;
    else if (!isExistingGeneric && isIncomingGeneric) title = existing.title;
    else title = existing.title.length >= incoming.title.length ? existing.title : incoming.title;
    if (!isUserEdited) title = toEnglishDeadlineTitle(title, type);
  }

  // Due date: student edits win (Rule 3); otherwise prefer real announcement/schedule date over scan-time gbcol date
  let dueDate = existing.dueDate;
  let hasSpecificTime = existing.hasSpecificTime;
  let timeSource = existing.timeSource;
  if (existing.userEdited && !incoming.userEdited) {
    dueDate = existing.dueDate;
    hasSpecificTime = existing.hasSpecificTime;
  } else if (incoming.userEdited && !existing.userEdited) {
    dueDate = incoming.dueDate;
    hasSpecificTime = incoming.hasSpecificTime;
    timeSource = incoming.timeSource;
  } else {
    // A scan-time date is a gradebook-sourced task whose due date is the day it was created
    const isScanDate = (t: DeadlineTask) => Boolean(
      t.dueDate && !t.announcementId &&
      (t.id.startsWith('gbcol_') || t.id.startsWith('gbmark_') || t.sourceSnippet === 'gradebook') &&
      hasScanTimeDueDate(t)
    );
    const existReal = Boolean(existing.dueDate && !isScanDate(existing));
    const inReal = Boolean(incoming.dueDate && !isScanDate(incoming));
    if (existReal && !inReal) {
      dueDate = existing.dueDate;
      hasSpecificTime = existing.hasSpecificTime;
    } else if (inReal && !existReal) {
      dueDate = incoming.dueDate;
      hasSpecificTime = incoming.hasSpecificTime;
      timeSource = incoming.timeSource;
    } else if (
      (incoming.timeSource === 'explicit' && existing.timeSource !== 'explicit') ||
      (incoming.hasSpecificTime && !existing.hasSpecificTime)
    ) {
      dueDate = incoming.dueDate;
      hasSpecificTime = true;
      timeSource = incoming.timeSource || 'explicit';
    } else if (!timeSource && incoming.timeSource) {
      timeSource = incoming.timeSource;
    }
  }

  // Room & weight: walk merged professor notes sequentially so latest update wins (unless student edited)
  const mergedNotesPreview = mergeAnnouncementTexts(existing.description || existing.sourceSnippet, incoming.description || incoming.sourceSnippet);
  const announcedRoom = (!isUserEdited && type !== 'assignment' && type !== 'project')
    ? (resolveLatestFieldsFromNotes({ title, notesText: mergedNotesPreview, courseNameOrCode: existing.courseName || incoming.courseName, taskType: type }).latestRoom || null)
    : null;
  const bannerRoom = isBannerExam(existing.id) ? existing.room : (isBannerExam(incoming.id) ? incoming.room : undefined);
  const preferredInRoom = (incoming.timeSource === 'schedule' && bannerRoom) ? bannerRoom : incoming.room;
  const room = isUserEdited ? (existing.room || incoming.room) : (announcedRoom || preferredInRoom || existing.room);
  const preferIncomingWeight = incoming.type === type && existing.type !== type && incoming.weight !== undefined;
  const weight = preferIncomingWeight
    ? incoming.weight
    : (existing.weight !== undefined ? existing.weight : incoming.weight);
  const weightDisplay = preferIncomingWeight
    ? (incoming.weightDisplay || existing.weightDisplay)
    : (existing.weightDisplay || incoming.weightDisplay);
  const syllabusNote = preferIncomingWeight
    ? (incoming.syllabusNote || existing.syllabusNote)
    : (existing.syllabusNote || incoming.syllabusNote);

  const isMarkValidForMerged = (t: DeadlineTask): boolean => {
    if (t.submissionStatus !== 'graded' || typeof t.score !== 'number') return false;
    const isWeightPhrase = /(?:worth\s*\d|\bweight\b|%|بنسبة|وزن)/i.test(title);
    const explicitPts = isWeightPhrase ? null : extractExplicitPoints(title);
    if (explicitPts !== null && typeof t.maxScore === 'number' && Math.abs(explicitPts - t.maxScore) > 0.5) {
      return false;
    }
    return true;
  };

  const existingGradedValid = isMarkValidForMerged(existing);
  const incomingGradedValid = isMarkValidForMerged(incoming);

  let submissionStatus: DeadlineTask['submissionStatus'];
  if (existingGradedValid || incomingGradedValid) {
    submissionStatus = 'graded';
  } else if (existing.submissionStatus === 'submitted' || incoming.submissionStatus === 'submitted') {
    submissionStatus = 'submitted';
  } else {
    submissionStatus = undefined;
  }

  const status = (existing.status === 'completed' || incoming.status === 'completed' ||
                  submissionStatus === 'graded' || submissionStatus === 'submitted')
    ? 'completed'
    : (existing.status === 'dismissed' ? 'dismissed' : incoming.status);

  // Description / sourceSnippet: merge new doctor updates and unabridged text
  const desc = mergeAnnouncementTexts(existing.description, incoming.description);
  const snippet = mergeAnnouncementTexts(existing.sourceSnippet, incoming.sourceSnippet);

  // Notes: only the student's own (see stripAutoNotes)
  const notes = stripAutoNotes(existing).notes || stripAutoNotes(incoming).notes || '';

  // Marks & grade sources: only keep score fields when submissionStatus === 'graded'
  const gradedSource = existingGradedValid ? existing : (incomingGradedValid ? incoming : null);
  const score = submissionStatus === 'graded' && gradedSource ? gradedSource.score : undefined;
  const maxScore = submissionStatus === 'graded' && gradedSource ? gradedSource.maxScore : undefined;
  const scoreDisplay = submissionStatus === 'graded' && gradedSource
    ? (gradedSource.scoreDisplay || (typeof score === 'number' && typeof maxScore === 'number' && maxScore > 0 ? `${score} / ${maxScore} (${Math.round((score / maxScore) * 100)}%)` : (typeof score === 'number' ? `${score} pts` : undefined)))
    : undefined;
  const gradedAt = (submissionStatus === 'graded' && gradedSource?.gradedAt) || existing.gradedAt || incoming.gradedAt;
  const markProvisional = submissionStatus === 'graded' && gradedSource ? gradedSource.markProvisional : undefined;
  const gradeSourceId = gradedSource?.gradeSourceId || existing.gradeSourceId || incoming.gradeSourceId;
  const columnDueDate = existing.columnDueDate || incoming.columnDueDate;
  const columnCreated = existing.columnCreated || incoming.columnCreated;
  const columnPosition = existing.columnPosition ?? incoming.columnPosition;
  const completedAt = existing.completedAt || incoming.completedAt;
  const gradeSourcesBefore = Array.from(new Set([
    ...(existing.gradeSourcesBefore || []),
    ...(incoming.gradeSourcesBefore || [])
  ]));
  const dismissedGradeSources = Array.from(new Set([
    ...(existing.dismissedGradeSources || []),
    ...(incoming.dismissedGradeSources || [])
  ]));
  const submissionReceipt = existing.submissionReceipt || incoming.submissionReceipt;
  const submittedAt = existing.submittedAt || incoming.submittedAt;

  const merged: any = {
    ...existing,
    ...incoming,
    id,
    title,
    dueDate,
    ...(columnDueDate ? { columnDueDate } : {}),
    ...(columnCreated ? { columnCreated } : {}),
    ...(typeof columnPosition === 'number' ? { columnPosition } : {}),
    ...(completedAt ? { completedAt } : {}),
    hasSpecificTime,
    ...(timeSource ? { timeSource } : {}),
    type,
    status,
    description: desc,
    sourceSnippet: snippet,
    notes,
    room,
    weight,
    weightDisplay,
    syllabusNote,
    ...((existing.summary || incoming.summary) ? {
      summary: taskTime(incoming) > taskTime(existing)
        ? { ...(existing.summary || {}), ...(incoming.summary || {}) }
        : { ...(incoming.summary || {}), ...(existing.summary || {}) }
    } : {}),
      ...(existing.ignoreMark || incoming.ignoreMark ? { ignoreMark: true } : {}),
    ...(isBonusMerged ? {
      isBonus: true,
      ...(bonusSource?.bonusUnit ? { bonusUnit: bonusSource.bonusUnit } : {}),
      ...(bonusSource?.bonusTarget ? { bonusTarget: bonusSource.bonusTarget } : {}),
      ...(bonusSource?.bonusTargetLabel ? { bonusTargetLabel: bonusSource.bonusTargetLabel } : {})
    } : {}),
    ...(existing.extractedBy === 'manual' || incoming.extractedBy === 'manual' ? { extractedBy: 'manual' as const } : {}),
    userEdited: isUserEdited,
    updatedAt: new Date(Math.max(
      new Date(existing.updatedAt || existing.createdAt || 0).getTime(),
      new Date(incoming.updatedAt || incoming.createdAt || 0).getTime(),
      Date.now()
    )).toISOString()
  };

  for (const k of [
    'submissionStatus', 'score', 'maxScore', 'scoreDisplay', 'gradedAt', 'gradeSourceId',
    'markProvisional', 'gradeSourcesBefore', 'dismissedGradeSources', 'submissionReceipt', 'submittedAt'
  ]) delete merged[k];

  if (submissionStatus) merged.submissionStatus = submissionStatus;
  if (score !== undefined) merged.score = score;
  if (maxScore !== undefined) merged.maxScore = maxScore;
  if (scoreDisplay) merged.scoreDisplay = scoreDisplay;
  if (gradedAt) merged.gradedAt = gradedAt;
  if (gradeSourceId) merged.gradeSourceId = gradeSourceId;
  if (markProvisional !== undefined) merged.markProvisional = markProvisional;
  if (gradeSourcesBefore.length) merged.gradeSourcesBefore = gradeSourcesBefore;
  if (dismissedGradeSources.length) merged.dismissedGradeSources = dismissedGradeSources;
  if (submissionReceipt) merged.submissionReceipt = submissionReceipt;
  if (submittedAt) merged.submittedAt = submittedAt;
  merged.ar = buildTaskArabicMirror(merged as DeadlineTask, (existing.ar || incoming.ar)
    ? { brief: incoming.ar?.brief || existing.ar?.brief, topics: incoming.ar?.topics || existing.ar?.topics, formatRules: incoming.ar?.formatRules || existing.ar?.formatRules }
    : undefined);
  return sanitizeTaskMarks(merged as DeadlineTask);
}

const normText = (t: DeadlineTask) => (t.sourceSnippet || t.description || '').replace(/\s+/g, ' ').trim().toLowerCase();
const normTitle = (t: DeadlineTask) => (t.title || '').toLowerCase().replace(/[^a-z0-9؀-ۿ]/g, '');

/**
 * Older stream scans could pair a card with another course's announcement text, filing
 * e.g. Computer Eng's "Quiz 3" under Physics Lab on the wrong day. When a task has the same
 * title and the same full announcement text as one read from Blackboard's announcement list
 * (`ann_api_`), but a different course, the list copy is right and the other copy is dropped.
 * Tasks the student made or edited are never dropped: they may have fixed the course and date.
 */
function dropMisfiledCopies(tasks: DeadlineTask[]): DeadlineTask[] {
  const fromApi = tasks.filter(t => t && (t.announcementId || '').startsWith('ann_api_') && normText(t).length >= 80);
  if (fromApi.length === 0) return tasks;
  return tasks.filter(t => {
    if (!t || t.extractedBy === 'manual' || t.userEdited || (t.announcementId || '').startsWith('ann_api_')) return true;
    const text = normText(t);
    if (text.length < 80) return true;
    const course = resolveCourseInfo(t).courseName.toLowerCase();
    return !fromApi.some(a =>
      normText(a) === text &&
      normTitle(a) === normTitle(t) &&
      resolveCourseInfo(a).courseName.toLowerCase() !== course
    );
  });
}

/**
 * Deduplicates a list of tasks, merging duplicates and preserving chronological order.
 */
export function deduplicateTaskList(tasks: DeadlineTask[]): DeadlineTask[] {
  if (!tasks || tasks.length === 0) return tasks || [];
  const sanitized = sanitizeTaskListMarks(tasks);
  if (sanitized.length <= 1) return evaluateTaskList(sanitized);

  const result: DeadlineTask[] = [];

  const dropped = dropMisfiledCopies(sanitized);
  for (const incoming of dropped) {
    if (!incoming || !incoming.title) continue;

    const existingIndex = result.findIndex(existing => areTasksDuplicates(existing, incoming, dropped));
    if (existingIndex === -1) {
      result.push({ ...incoming });
    } else {
      result[existingIndex] = mergeDuplicatePair(result[existingIndex], incoming);
    }
  }

  for (const task of result) {
    if (!task.userEdited && task.extractedBy !== 'manual' && isRelativeAssessmentTitle(task.title)) {
      task.title = toEnglishDeadlineTitle(task.title, task.type);
    }
  }

  return evaluateTaskList(sanitizeTaskListMarks(result)).sort(compareTasksChronologically);
}
