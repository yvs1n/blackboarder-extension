import type { ArchivedSemester, DeadlineTask, StudentProfile } from '../types';
import { GradeRow, scaleTargetPresets } from './universities';
import { resolveCourseInfo } from './courseHelper';
import { calculateCgpa } from './semesters';
import { CourseGrade, GpaSummary, resolveCreditHours, UOS_GRADE_SCALE } from '../utils/marks/gpa';
import { round1, round2 } from '../utils/ui/uiCommon';

/**
 * Matches a task to a course entry, checking canonical resolution (course code, aliases,
 * bilingual variants) as well as normalized course name matching while preventing Lab/Lecture bleed.
 */
function doesTaskBelongToCourse(task: DeadlineTask, targetCourseName: string): boolean {
  const targetName = (targetCourseName || '').trim().toLowerCase();
  if (!task || !targetName) return false;
  const rawName = (task.courseName || '').trim().toLowerCase();
  const resolvedName = (resolveCourseInfo(task).courseName || '').trim().toLowerCase();
  if (resolvedName === targetName || rawName === targetName) return true;
  // If resolveCourseInfo matched a different configured course, never cross-match by substring
  if (resolvedName && resolvedName !== rawName) return false;
  return Boolean(rawName && (targetName.includes(rawName) || rawName.includes(targetName)));
}

/**
 * Resolves the effective Term SGPA target for both Term GPA mode and Cumulative CGPA mode.
 */
export function resolveEffectiveTargetTermGpa(
  gpaSummary: GpaSummary,
  profile?: StudentProfile | null,
  semesters: ArchivedSemester[] = [],
  scale: ReadonlyArray<GradeRow> = UOS_GRADE_SCALE
): number {
  const activeScale = scale.length ? scale : UOS_GRADE_SCALE;
  const presets = scaleTargetPresets(activeScale);
  const topPoints = presets.topPoints;
  const bump = topPoints >= 50 ? 2 : 0.25;
  const defaultTargetTerm = gpaSummary.gpa !== undefined
    ? Math.min(topPoints, Math.round((Math.max(presets.minFloor, gpaSummary.gpa) + bump) * 20) / 20)
    : presets.defaultTerm;

  let targetGpa = (profile && typeof profile.targetTermGpa === 'number' && profile.targetTermGpa > 0)
    ? profile.targetTermGpa
    : defaultTargetTerm;

  if (profile && profile.targetGpaMode === 'cgpa' && typeof profile.targetCgpa === 'number' && profile.targetCgpa > 0) {
    const cumulative = calculateCgpa(gpaSummary, semesters || [], profile);
    const priorCredits = Math.max(0, (cumulative.totalGradedCredits || 0) - (gpaSummary.gradedCredits || 0));
    if (priorCredits > 0) {
      const termCredits = gpaSummary.totalCredits || (gpaSummary.courses.length * 3) || 3;
      const priorWeighted = (cumulative.cgpa || 0) * (cumulative.totalGradedCredits || 0);
      const activeWeighted = (gpaSummary.gpa || 0) * (gpaSummary.gradedCredits || 0);
      const priorPoints = Math.max(0, priorWeighted - activeWeighted);
      const totalCredsAfterTerm = priorCredits + termCredits;
      const requiredTermSgpaRaw = ((profile.targetCgpa * totalCredsAfterTerm) - priorPoints) / termCredits;
      targetGpa = Math.min(topPoints, Math.max(presets.minFloor, Math.round(requiredTermSgpaRaw * 100) / 100));
    } else {
      targetGpa = Math.min(topPoints, profile.targetCgpa);
    }
  }
  return targetGpa;
}

export interface UpcomingTaskRequirement {
  id: string;
  title: string;
  type: string;
  weight: number;
  maxScore: number;
  targetScore: number;
  safeScore?: number;
  displayRange?: string;
}

export interface CourseScoreTrend {
  direction: 'improving' | 'consistent' | 'needs-focus';
  label: string;
  sampleCount: number;
  averagePercent: number;
  variance: number;
  momentum: number;
}

export interface TargetGradeRequirement {
  letter: string;
  minPercent: number;
  points: number;
  requiredPercent: number;
  guaranteed: boolean;
  unattainable: boolean;
  statusLabel: string;
  upcomingTasks?: UpcomingTaskRequirement[];
}

export interface CourseTargetAnalysis {
  courseName: string;
  creditHours: number;
  gradedWeight: number;
  earnedWeight: number;
  remainingWeight: number;
  currentPercent?: number;
  currentLetter?: string;
  maxPossiblePercent: number;
  targets: TargetGradeRequirement[];
}

export interface CoursePlanItem {
  courseName: string;
  creditHours: number;
  currentLetter?: string;
  targetLetter: string;
  targetPoints: number;
  maxPossiblePoints: number;
}

export interface TermTargetPlan {
  targetGpa: number;
  totalCredits: number;
  requiredTotalPoints: number;
  maxPossibleGpa: number;
  possible: boolean;
  coursePlans: CoursePlanItem[];
}

/**
 * Calculates the exact exam score percentage needed on remaining course assessments to achieve
 * each letter grade on the university's grading scale.
 */
export function calculateCourseTargetAnalysis(
  courseGrade: CourseGrade,
  tasks: DeadlineTask[] = [],
  scale: ReadonlyArray<GradeRow> = UOS_GRADE_SCALE
): CourseTargetAnalysis {
  const officialLocked = Boolean(courseGrade.officialGrade && typeof courseGrade.points === 'number');
  const gradedWeight = officialLocked ? 100 : Math.min(100, Math.max(0, courseGrade.gradedWeight || 0));
  const earnedWeight = officialLocked ? (courseGrade.percent ?? 0) : Math.max(0, courseGrade.earnedWeight || 0);
  const remainingWeight = officialLocked ? 0 : Math.max(0, 100 - gradedWeight);
  const maxPossiblePercent = officialLocked ? (courseGrade.percent ?? 100) : round1(Math.min(100, earnedWeight + remainingWeight));

  // Find upcoming pending graded tasks for this course (skip completed, dismissed, or due-date-only unallocated reminders)
  const pendingTasks = officialLocked ? [] : tasks.filter(t => {
    if (!t || t.status === 'completed' || t.status === 'dismissed' || t.ignoreMark || t.visibility === 'hidden') return false;
    return doesTaskBelongToCourse(t, courseGrade.courseName);
  });

  const activeScale = scale.length ? scale : UOS_GRADE_SCALE;
  const targets: TargetGradeRequirement[] = [];

  for (const row of activeScale) {
    const minPercent = row.min;

    if (officialLocked) {
      const isExact = row.letter.toUpperCase() === courseGrade.officialGrade!.toUpperCase();
      targets.push({
        letter: row.letter,
        minPercent,
        points: row.points,
        requiredPercent: isExact ? 0 : 101,
        guaranteed: isExact,
        unattainable: !isExact,
        statusLabel: isExact ? `Official (${courseGrade.officialGrade})` : 'Finalized'
      });
      continue;
    }

    if (remainingWeight === 0) {
      const isAchieved = earnedWeight >= minPercent;
      targets.push({
        letter: row.letter,
        minPercent,
        points: row.points,
        requiredPercent: isAchieved ? 0 : 101,
        guaranteed: isAchieved,
        unattainable: !isAchieved,
        statusLabel: isAchieved ? 'Achieved' : 'Unattainable'
      });
      continue;
    }

    if (earnedWeight >= minPercent) {
      targets.push({
        letter: row.letter,
        minPercent,
        points: row.points,
        requiredPercent: 0,
        guaranteed: true,
        unattainable: false,
        statusLabel: 'Guaranteed'
      });
      continue;
    }

    if (minPercent > maxPossiblePercent) {
      targets.push({
        letter: row.letter,
        minPercent,
        points: row.points,
        requiredPercent: round1(((minPercent - earnedWeight) / remainingWeight) * 100),
        guaranteed: false,
        unattainable: true,
        statusLabel: `Unattainable (max ${maxPossiblePercent.toFixed(1)}%)`
      });
      continue;
    }

    const neededRaw = ((minPercent - earnedWeight) / remainingWeight) * 100;
    const requiredPercent = round1(neededRaw);

    // Compute task-by-task breakdown for upcoming pending assessments
    const upcomingTasks: UpcomingTaskRequirement[] = [];
    for (const pt of pendingTasks) {
      const weight = Number(pt.weight) || 0;
      const maxScore = typeof pt.maxScore === 'number' && pt.maxScore > 0 ? pt.maxScore : 100;
      const targetScore = round1((neededRaw / 100) * maxScore);
      upcomingTasks.push({
        id: pt.id,
        title: pt.title,
        type: pt.type,
        weight,
        maxScore,
        targetScore
      });
    }

    targets.push({
      letter: row.letter,
      minPercent,
      points: row.points,
      requiredPercent,
      guaranteed: false,
      unattainable: false,
      statusLabel: `Need ${requiredPercent.toFixed(1)}%`,
      upcomingTasks: upcomingTasks.length > 0 ? upcomingTasks : undefined
    });
  }

  return {
    courseName: courseGrade.courseName,
    creditHours: resolveCreditHours(courseGrade.creditHours, 3),
    gradedWeight,
    earnedWeight,
    remainingWeight,
    currentPercent: courseGrade.percent,
    currentLetter: courseGrade.letter,
    maxPossiblePercent,
    targets
  };
}

/**
 * Plans course grade allocations to achieve a target Term SGPA across active courses.
 */
export function calculateTermTargetPlan(
  gpaSummary: GpaSummary,
  targetGpa: number,
  scale: ReadonlyArray<GradeRow> = UOS_GRADE_SCALE
): TermTargetPlan {
  const activeScale = scale.length ? scale : UOS_GRADE_SCALE;
  const sortedScale = [...activeScale].sort((a, b) => b.points - a.points);
  const totalCredits = gpaSummary.totalCredits > 0 ? gpaSummary.totalCredits : 0;
  const requiredTotalPoints = round2(targetGpa * totalCredits);

  // Determine max possible grade points for each course
  let maxPossibleTotalPoints = 0;
  const courseCapacities = gpaSummary.courses.map(c => {
    const credits = resolveCreditHours(c.creditHours, 3);
    const gradedWeight = Math.min(100, Math.max(0, c.gradedWeight || 0));
    const earnedWeight = Math.max(0, c.earnedWeight || 0);
    const remainingWeight = Math.max(0, 100 - gradedWeight);
    const maxPercent = earnedWeight + remainingWeight;

    // Find highest grade row achievable
    const bestRow = sortedScale.find(r => maxPercent >= r.min) || sortedScale[sortedScale.length - 1];
    const maxPoints = bestRow ? bestRow.points : 0;
    maxPossibleTotalPoints += maxPoints * credits;

    return {
      courseName: c.courseName,
      creditHours: credits,
      currentLetter: c.letter,
      currentPoints: c.points ?? 0,
      maxPossiblePoints: maxPoints
    };
  });

  const maxPossibleGpa = totalCredits > 0 ? round2(maxPossibleTotalPoints / totalCredits) : 0;
  const possible = requiredTotalPoints <= maxPossibleTotalPoints;

  // Allocate target grades greedily starting from courses that can reach higher points
  const coursePlans: CoursePlanItem[] = [];
  let remainingNeeded = requiredTotalPoints;
  let remainingCredits = totalCredits;

  for (let i = 0; i < courseCapacities.length; i++) {
    const cap = courseCapacities[i];
    const neededAverage = remainingCredits > 0 ? remainingNeeded / remainingCredits : 0;

    // Choose grade row that closest matches or exceeds needed average without exceeding max possible
    let chosenRow = sortedScale.find(r => r.points <= cap.maxPossiblePoints && r.points >= neededAverage)
      || sortedScale.find(r => r.points <= cap.maxPossiblePoints)
      || sortedScale[sortedScale.length - 1];

    coursePlans.push({
      courseName: cap.courseName,
      creditHours: cap.creditHours,
      currentLetter: cap.currentLetter,
      targetLetter: chosenRow.letter,
      targetPoints: chosenRow.points,
      maxPossiblePoints: cap.maxPossiblePoints
    });

    remainingNeeded = Math.max(0, remainingNeeded - (chosenRow.points * cap.creditHours));
    remainingCredits -= cap.creditHours;
  }

  return {
    targetGpa,
    totalCredits,
    requiredTotalPoints,
    maxPossibleGpa,
    possible,
    coursePlans
  };
}

export interface TaskTargetAllocation {
  taskId: string;
  courseName: string;
  targetLetter: string;
  targetScore: number;
  safeScore?: number;
  displayRange?: string;
  maxScore: number;
  requiredPercent: number;
}

export interface TrajectoryCoursePlan {
  courseName: string;
  creditHours: number;
  currentLetter?: string;
  currentPercent?: number;
  gradedWeight: number;
  remainingWeight: number;
  historicalPercent: number;
  maxPossiblePercent: number;
  targetLetter: string;
  targetPoints: number;
  requiredPercent: number;
  safePercent: number;
  safeBuffer: number;
  displayRange: string;
  stretch: number;
  status?: 'on-track' | 'achievable' | 'stretch' | 'unattainable' | 'guaranteed';
  isGuaranteed: boolean;
  isUnattainable: boolean;
  trend: CourseScoreTrend;
  upcomingTasks: UpcomingTaskRequirement[];
}

/**
 * Computes historical grade momentum, variance and trend trajectory for a course
 * based on completed assessments and gradebook marks.
 */
export function calculateCourseTrend(
  tasks: DeadlineTask[] = [],
  courseName: string
): CourseScoreTrend {
  const scoredTasks = tasks.filter(t => {
    if (!t || typeof t.score !== 'number' || typeof t.maxScore !== 'number' || t.maxScore <= 0) return false;
    return doesTaskBelongToCourse(t, courseName);
  });

  if (scoredTasks.length === 0) {
    return {
      direction: 'consistent',
      label: 'Consistent →',
      sampleCount: 0,
      averagePercent: 0,
      variance: 0,
      momentum: 0
    };
  }

  // Sort chronologically: dueDate or gradedAt if available, preserving stable order
  const sorted = [...scoredTasks].sort((a, b) => {
    const da = a.dueDate ? new Date(a.dueDate).getTime() : 0;
    const db = b.dueDate ? new Date(b.dueDate).getTime() : 0;
    return da - db;
  });

  const percentages = sorted.map(t => round1(((t.score! / t.maxScore!) * 100)));
  const sum = percentages.reduce((acc, p) => acc + p, 0);
  const averagePercent = round1(sum / percentages.length);

  // Standard deviation
  const varianceSum = percentages.reduce((acc, p) => acc + Math.pow(p - averagePercent, 2), 0);
  const variance = round1(Math.sqrt(varianceSum / percentages.length));

  // Momentum: compare recent score to prior baseline
  let momentum = 0;
  if (percentages.length >= 2) {
    const recent = percentages[percentages.length - 1];
    const priorAvg = percentages.slice(0, -1).reduce((acc, p) => acc + p, 0) / (percentages.length - 1);
    momentum = round1(recent - priorAvg);
  }

  let direction: 'improving' | 'consistent' | 'needs-focus' = 'consistent';
  let label = 'Consistent →';
  if (momentum >= 4.0) {
    direction = 'improving';
    label = 'Improving ↗';
  } else if (momentum <= -4.0) {
    direction = 'needs-focus';
    label = 'Needs Focus ↘';
  }

  return {
    direction,
    label,
    sampleCount: percentages.length,
    averagePercent,
    variance,
    momentum
  };
}

export interface TrajectoryTargetPlan {
  targetGpa: number;
  totalCredits: number;
  plannedGpa: number;
  maxPossibleGpa: number;
  possible: boolean;
  courses: TrajectoryCoursePlan[];
  taskTargetMap: Record<string, TaskTargetAllocation>;
}

/**
 * Calculates an optimal, trajectory-weighted course target allocation to achieve a student's
 * desired Term GPA, taking into account their historical performance in each course.
 *
 * If a student averages higher marks in Course A (e.g. 92%) and lower marks in Course B (e.g. 68%),
 * the planner assigns targets proportionally: expecting Course A to maintain strong performance (A / A-),
 * while allocating realistic, attainable targets for Course B (e.g. B / B+) rather than demanding
 * uniform or unrealistic jumps across all courses.
 */
export function calculateTrajectoryTargetPlan(
  gpaSummary: GpaSummary,
  targetGpa: number,
  tasks: DeadlineTask[] = [],
  scale: ReadonlyArray<GradeRow> = UOS_GRADE_SCALE
): TrajectoryTargetPlan {
  const activeScale = scale.length ? scale : UOS_GRADE_SCALE;
  const sortedScale = [...activeScale].sort((a, b) => b.points - a.points);
  const totalCredits = gpaSummary.totalCredits || (gpaSummary.courses.length * 3) || 3;

  interface CourseAnalysisInternal {
    courseGrade: CourseGrade;
    credits: number;
    gradedWeight: number;
    earnedWeight: number;
    remainingWeight: number;
    historicalPercent: number;
    maxPossiblePercent: number;
    maxPossiblePoints: number;
    pendingTasks: DeadlineTask[];
    options: Array<{
      row: GradeRow;
      reqPercent: number;
      attainable: boolean;
      guaranteed: boolean;
      stretch: number;
    }>;
    selectedIndex: number;
  }

  const courseAnalyses: CourseAnalysisInternal[] = gpaSummary.courses.map(c => {
    const credits = resolveCreditHours(c.creditHours, 3);
    const officialLocked = Boolean(c.officialGrade && typeof c.points === 'number');
    const gradedWeight = officialLocked ? 100 : Math.min(100, Math.max(0, c.gradedWeight || 0));
    const earnedWeight = officialLocked ? (c.percent ?? 0) : Math.max(0, c.earnedWeight || 0);
    const remainingWeight = officialLocked ? 0 : Math.max(0, 100 - gradedWeight);
    const historicalPercent = gradedWeight > 0
      ? (officialLocked && c.percent !== undefined ? c.percent : round1((earnedWeight / gradedWeight) * 100))
      : (c.percent !== undefined ? c.percent : 85);
    const maxPossiblePercent = officialLocked ? (c.percent ?? 100) : round1(Math.min(100, earnedWeight + remainingWeight));

    const bestRow = officialLocked
      ? (sortedScale.find(r => r.letter.toUpperCase() === c.officialGrade!.toUpperCase()) || sortedScale[sortedScale.length - 1])
      : (sortedScale.find(r => maxPossiblePercent >= r.min) || sortedScale[sortedScale.length - 1]);
    const maxPossiblePoints = officialLocked ? c.points! : (bestRow ? bestRow.points : 0);

    const pendingTasks = officialLocked ? [] : tasks.filter(t => {
      if (!t || t.status === 'completed' || t.status === 'dismissed' || t.ignoreMark || t.visibility === 'hidden') return false;
      return doesTaskBelongToCourse(t, c.courseName);
    });

    const options = sortedScale.map(row => {
      if (officialLocked) {
        const isExact = row.letter.toUpperCase() === c.officialGrade!.toUpperCase();
        return {
          row,
          reqPercent: isExact ? 0 : 101,
          attainable: isExact,
          guaranteed: isExact,
          stretch: 0
        };
      }
      if (remainingWeight === 0) {
        const isAchieved = earnedWeight >= row.min;
        return {
          row,
          reqPercent: isAchieved ? 0 : 101,
          attainable: isAchieved,
          guaranteed: isAchieved,
          stretch: isAchieved ? 0 : 99
        };
      }
      const guaranteed = earnedWeight >= row.min;
      const attainable = row.min <= maxPossiblePercent;
      const reqPercent = guaranteed
        ? 0
        : (attainable ? round1(((row.min - earnedWeight) / remainingWeight) * 100) : 101);
      const stretch = round1(reqPercent - historicalPercent);
      return {
        row,
        reqPercent,
        attainable,
        guaranteed,
        stretch
      };
    });

    const projectedPercent = round1(earnedWeight + (remainingWeight * (historicalPercent / 100)));
    let baselineIndex = officialLocked
      ? options.findIndex(o => o.guaranteed)
      : options.findIndex(o => o.attainable && projectedPercent >= o.row.min);
    if (baselineIndex === -1) {
      baselineIndex = options.findIndex(o => o.attainable);
      if (baselineIndex === -1) baselineIndex = options.length - 1;
    }

    return {
      courseGrade: c,
      credits,
      gradedWeight,
      earnedWeight,
      remainingWeight,
      historicalPercent,
      maxPossiblePercent,
      maxPossiblePoints,
      pendingTasks,
      options,
      selectedIndex: baselineIndex
    };
  });

  const maxPossibleTotalPoints = courseAnalyses.reduce((sum, c) => sum + (c.maxPossiblePoints * c.credits), 0);
  const maxPossibleGpa = round2(maxPossibleTotalPoints / totalCredits);
  const possible = targetGpa <= maxPossibleGpa;

  const currentTotalPoints = () => courseAnalyses.reduce((sum, c) => sum + (c.options[c.selectedIndex].row.points * c.credits), 0);

  let iterations = 0;
  const roundedTarget = round2(targetGpa);
  while (round2(currentTotalPoints() / totalCredits) < roundedTarget && iterations < 30) {
    iterations++;
    let bestCourse: CourseAnalysisInternal | null = null;
    let lowestCostPerPoint = Infinity;

    for (const ca of courseAnalyses) {
      if (ca.selectedIndex <= 0) continue;
      const currentOpt = ca.options[ca.selectedIndex];
      const targetOpt = ca.options[ca.selectedIndex - 1];
      if (!targetOpt.attainable) continue;

      const pointDiff = targetOpt.row.points - currentOpt.row.points;
      if (pointDiff <= 0) continue;

      const stretchIncrease = Math.max(1, targetOpt.stretch > 0 ? targetOpt.stretch : (targetOpt.reqPercent / 10));
      const costPerPoint = stretchIncrease / (pointDiff * ca.credits);

      if (costPerPoint < lowestCostPerPoint) {
        lowestCostPerPoint = costPerPoint;
        bestCourse = ca;
      }
    }

    if (!bestCourse) break;
    bestCourse.selectedIndex--;
  }

  // If baseline trajectory started above targetGpa, relax non-guaranteed courses down toward targetGpa
  if (iterations === 0 && round2(currentTotalPoints() / totalCredits) > roundedTarget) {
    let downIterations = 0;
    while (round2(currentTotalPoints() / totalCredits) > roundedTarget && downIterations < 30) {
      downIterations++;
      let relaxCourse: CourseAnalysisInternal | null = null;
      let highestDifficulty = -Infinity;
      const curTotal = currentTotalPoints();

      for (const ca of courseAnalyses) {
        if (ca.selectedIndex + 1 >= ca.options.length) continue;
        const currentOpt = ca.options[ca.selectedIndex];
        if (currentOpt.guaranteed || ca.remainingWeight === 0) continue;
        const lowerOpt = ca.options[ca.selectedIndex + 1];
        if (!lowerOpt.attainable || lowerOpt.row.points < 1.0) continue;

        const pointDrop = (currentOpt.row.points - lowerOpt.row.points) * ca.credits;
        if (pointDrop <= 0) continue;
        if (round2((curTotal - pointDrop) / totalCredits) < roundedTarget) continue;

        const difficulty = currentOpt.reqPercent - ca.historicalPercent * 0.5;
        if (difficulty > highestDifficulty) {
          highestDifficulty = difficulty;
          relaxCourse = ca;
        }
      }

      if (!relaxCourse) break;
      relaxCourse.selectedIndex++;
    }
  }

  const plannedTotalPoints = currentTotalPoints();
  const plannedGpa = round2(plannedTotalPoints / totalCredits);

  const courses: TrajectoryCoursePlan[] = [];
  const taskTargetMap: Record<string, TaskTargetAllocation> = {};

  for (const ca of courseAnalyses) {
    const selOpt = ca.options[ca.selectedIndex];
    const targetLetter = selOpt.row.letter;
    const targetPoints = selOpt.row.points;
    const requiredPercent = selOpt.reqPercent;
    const stretch = selOpt.stretch;

    const trend = calculateCourseTrend(tasks, ca.courseGrade.courseName);
    const safeBuffer = Math.min(8.0, Math.max(2.5, round1(trend.variance * 0.4)));

    let safePercent = requiredPercent;
    let displayRange = '0% (Secured)';
    if (selOpt.guaranteed) {
      safePercent = 0;
      displayRange = '0% (Secured)';
    } else if (!selOpt.attainable) {
      safePercent = 101;
      displayRange = 'Unattainable';
    } else {
      safePercent = Math.min(100, round1(requiredPercent + safeBuffer));
      displayRange = `${requiredPercent.toFixed(1)}%–${safePercent.toFixed(1)}%`;
    }

    const upcomingTasks: UpcomingTaskRequirement[] = [];
    for (const pt of ca.pendingTasks) {
      const weight = Number(pt.weight) || 0;
      const maxScore = typeof pt.maxScore === 'number' && pt.maxScore > 0 ? pt.maxScore : 100;
      const targetScore = round1((Math.min(100, Math.max(0, requiredPercent)) / 100) * maxScore);
      const safeScore = round1((Math.min(100, Math.max(0, safePercent)) / 100) * maxScore);
      const taskDisplayRange = (targetScore === safeScore || selOpt.guaranteed)
        ? `${targetScore}/${maxScore}`
        : `${targetScore}–${safeScore}/${maxScore}`;

      upcomingTasks.push({
        id: pt.id,
        title: pt.title,
        type: pt.type,
        weight,
        maxScore,
        targetScore,
        safeScore,
        displayRange: taskDisplayRange
      });

      taskTargetMap[pt.id] = {
        taskId: pt.id,
        courseName: ca.courseGrade.courseName,
        targetLetter,
        targetScore,
        safeScore,
        displayRange: taskDisplayRange,
        maxScore,
        requiredPercent
      };
    }

    let status: 'on-track' | 'achievable' | 'stretch' | 'unattainable' | 'guaranteed' = 'achievable';
    if (selOpt.guaranteed) status = 'guaranteed';
    else if (!selOpt.attainable) status = 'unattainable';
    else if (stretch <= 0) status = 'on-track';
    else if (stretch > 12) status = 'stretch';

    courses.push({
      courseName: ca.courseGrade.courseName,
      creditHours: ca.credits,
      currentLetter: ca.courseGrade.letter,
      currentPercent: ca.courseGrade.percent,
      gradedWeight: ca.gradedWeight,
      remainingWeight: ca.remainingWeight,
      historicalPercent: ca.historicalPercent,
      maxPossiblePercent: ca.maxPossiblePercent,
      targetLetter,
      targetPoints,
      requiredPercent,
      safePercent,
      safeBuffer,
      displayRange,
      stretch,
      status,
      isGuaranteed: selOpt.guaranteed,
      isUnattainable: !selOpt.attainable,
      trend,
      upcomingTasks
    });
  }

  return {
    targetGpa,
    totalCredits,
    plannedGpa,
    maxPossibleGpa,
    possible,
    courses,
    taskTargetMap
  };
}

export interface TargetGpaAdjustmentResult {
  adjusted: boolean;
  mode: 'cgpa' | 'term';
  previousTarget: number;
  nextTarget: number;
  updatedProfile: StudentProfile;
}

/**
 * Checks whether the student's saved target Term SGPA or Cumulative CGPA has become unattainable
 * after new marks are recorded, and if so clamps it down to the highest achievable GPA.
 */
export function reconcileUnattainableTargetGpa(params: {
  profile: StudentProfile | null | undefined;
  gpa: GpaSummary;
  tasks: DeadlineTask[];
  semesters?: ArchivedSemester[];
  scale?: ReadonlyArray<GradeRow>;
}): TargetGpaAdjustmentResult | null {
  const { profile, gpa, tasks, semesters = [], scale = UOS_GRADE_SCALE } = params;
  if (!profile || gpa.courses.length === 0) return null;
  const hasAnyGraded = gpa.gradedCredits > 0 || gpa.courses.some(c => (c.gradedWeight || 0) > 0);
  if (!hasAnyGraded) return null;

  const activeScale = scale.length ? scale : UOS_GRADE_SCALE;
  const topPoints = Math.max(...activeScale.map(g => g.points), 0) || 4;
  const maxPlan = calculateTrajectoryTargetPlan(gpa, topPoints, tasks, activeScale);
  const maxTermGpa = round2(maxPlan.maxPossibleGpa);
  const mode: 'cgpa' | 'term' = profile.targetGpaMode === 'cgpa' || profile.targetGpaMode === 'term'
    ? profile.targetGpaMode
    : (typeof profile.targetCgpa === 'number' && profile.targetCgpa > 0 ? 'cgpa' : 'term');

  const cumulative = calculateCgpa(gpa, semesters, profile);
  const priorCredits = Math.max(0, (cumulative?.totalGradedCredits || 0) - (gpa.gradedCredits || 0));
  const priorWeighted = (cumulative?.cgpa || 0) * (cumulative?.totalGradedCredits || 0);
  const activeWeighted = (gpa.gpa || 0) * (gpa.gradedCredits || 0);
  const priorPoints = Math.max(0, priorWeighted - activeWeighted);
  const termCredits = gpa.totalCredits > 0 ? gpa.totalCredits : (gpa.courses.length * 3) || 3;

  if (mode === 'cgpa' && typeof profile.targetCgpa === 'number' && profile.targetCgpa > 0) {
    const maxCgpa = priorCredits > 0
      ? round2((priorPoints + (maxTermGpa * termCredits)) / (priorCredits + termCredits))
      : maxTermGpa;
    const prev = round2(profile.targetCgpa);
    if (prev > maxCgpa + 0.005) {
      const updatedProfile: StudentProfile = {
        ...profile,
        targetCgpa: maxCgpa,
        targetTermGpa: maxTermGpa,
        targetGpaMode: 'cgpa',
        updatedAt: new Date().toISOString()
      };
      return { adjusted: true, mode: 'cgpa', previousTarget: prev, nextTarget: maxCgpa, updatedProfile };
    }
    return null;
  }

  if (mode === 'term' && typeof profile.targetTermGpa === 'number' && profile.targetTermGpa > 0) {
    const prev = round2(profile.targetTermGpa);
    if (prev > maxTermGpa + 0.005) {
      const nextCgpa = priorCredits > 0
        ? round2((priorPoints + (maxTermGpa * termCredits)) / (priorCredits + termCredits))
        : maxTermGpa;
      const updatedProfile: StudentProfile = {
        ...profile,
        targetTermGpa: maxTermGpa,
        ...(typeof profile.targetCgpa === 'number' && profile.targetCgpa > nextCgpa ? { targetCgpa: nextCgpa } : {}),
        targetGpaMode: 'term',
        updatedAt: new Date().toISOString()
      };
      return { adjusted: true, mode: 'term', previousTarget: prev, nextTarget: maxTermGpa, updatedProfile };
    }
  }
  return null;
}
