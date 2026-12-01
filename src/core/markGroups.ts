import type { DeadlineTask, MarkGroupConfig } from '../types';
import type { MarkRow } from '../utils/marks/marks';
import { round1 } from '../utils/ui/uiCommon';

/**
 * Recognizes professor-uploaded summary/rollup gradebook columns such as:
 * "Out of 55", "CourseWork_with_Bonus", "CourseWork_without_Bonus", "Coursework",
 * "Quizzes Average", "HW Average", "Assignments Total", "Weighted Total", etc.
 */
const ROLLUP_TITLE_RE = /(?:^|[\s_-])(?:out\s+of\s+\d+|course\s*work|coursework|weighted\s+total|total\s+(?:mark|score|grade|points?|coursework|quizzes?|assignments?|hw|homework|labs?)|(?:quiz(?:zes)?|hw|homeworks?|assignments?|labs?|coursework)\s*(?:avg|average|total|subtotal|summary|sum|mark|marks|score)|(?:avg|average|subtotal|cumulative)\s+(?:of\s+)?(?:quiz(?:zes)?|hw|homeworks?|assignments?|labs?|coursework)|مجموع|متوسط|محصلة|أعمال\s*السنة|اعمال\s*السنة)(?:$|[\s_-])/i;

export function isLikelyRollupMarkTitle(title?: string): boolean {
  if (!title || typeof title !== 'string') return false;
  const clean = title.replace(/_/g, ' ').trim();
  if (!clean) return false;
  return ROLLUP_TITLE_RE.test(clean);
}

/** Cleans mark groups and eliminates invalid references or circular parentGroupId chains. */
export function sanitizeMarkGroups(raw: unknown): MarkGroupConfig[] {
  if (!Array.isArray(raw)) return [];
  const prelim: MarkGroupConfig[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = typeof r.id === 'string' && r.id.trim()
      ? r.id.trim().slice(0, 80)
      : `mg_${i + 1}`;
    if (seenIds.has(id)) continue;
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 120) : '';
    if (!name) continue;
    seenIds.add(id);

    const rollupMarkId = typeof r.rollupMarkId === 'string' && r.rollupMarkId.trim()
      ? r.rollupMarkId.trim().slice(0, 140)
      : undefined;
    const parentGroupId = typeof r.parentGroupId === 'string' && r.parentGroupId.trim() && r.parentGroupId.trim() !== id
      ? r.parentGroupId.trim().slice(0, 80)
      : undefined;
    const weight = typeof r.weight === 'number' && Number.isFinite(r.weight) && r.weight > 0 && r.weight <= 100
      ? round1(r.weight)
      : undefined;
    const memberMarkIds = Array.isArray(r.memberMarkIds)
      ? Array.from(new Set(
          r.memberMarkIds
            .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
            .map(m => m.trim().slice(0, 140))
            .filter(m => m !== rollupMarkId)
        ))
      : [];

    prelim.push({
      id,
      name,
      ...(rollupMarkId ? { rollupMarkId } : {}),
      ...(parentGroupId ? { parentGroupId } : {}),
      ...(weight !== undefined ? { weight } : {}),
      memberMarkIds
    });
  }

  // Strip dangling or cyclic parentGroupId references
  const byId = new Map(prelim.map(g => [g.id, g]));
  for (const g of prelim) {
    if (!g.parentGroupId) continue;
    if (!byId.has(g.parentGroupId)) {
      delete g.parentGroupId;
      continue;
    }
    const visited = new Set<string>([g.id]);
    let cur: string | undefined = g.parentGroupId;
    while (cur) {
      if (visited.has(cur)) {
        delete g.parentGroupId;
        break;
      }
      visited.add(cur);
      cur = byId.get(cur)?.parentGroupId;
    }
  }

  return prelim;
}

function matchesMarkRef(mark: { id: string; gradeSourceId?: string }, ref?: string): boolean {
  if (!ref) return false;
  return mark.id === ref || (Boolean(mark.gradeSourceId) && mark.gradeSourceId === ref);
}

/**
 * Finds graded professor rollup/summary marks in a course that are not yet organized into any
 * group (neither as a group's `rollupMarkId` nor as a member of another group).
 */
export function detectUnorganizedRollupMarks(
  marks: MarkRow[],
  groups: MarkGroupConfig[] = []
): MarkRow[] {
  if (!Array.isArray(marks) || marks.length < 2) return [];
  const cleanGroups = sanitizeMarkGroups(groups);
  const assignedRefs = new Set<string>();
  for (const g of cleanGroups) {
    if (g.rollupMarkId) assignedRefs.add(g.rollupMarkId);
    for (const m of g.memberMarkIds) assignedRefs.add(m);
  }
  return marks.filter(m => {
    if (!m || m.status !== 'graded' || m.isBonus || m.ignoreMark) return false;
    if (assignedRefs.has(m.id) || (m.gradeSourceId && assignedRefs.has(m.gradeSourceId))) return false;
    return isLikelyRollupMarkTitle(m.title);
  });
}

export interface MarkGroupTreeNode {
  group: MarkGroupConfig;
  rollupMark?: MarkRow;
  effectiveWeight?: number;
  children: MarkGroupTreeNode[];
  members: MarkRow[];
  depth: number;
  /** True when this group or an ancestor has an active graded rollup mark controlling GPA. */
  isCoveredByAncestorRollup: boolean;
}

export interface MarkGroupTreeResult {
  roots: MarkGroupTreeNode[];
  ungrouped: MarkRow[];
}

export function resolveGroupWeight(
  group: MarkGroupConfig,
  rollupMark?: { weight?: number; maxScore?: number } | null,
  courseTotalWeight = 100
): number | undefined {
  if (typeof group.weight === 'number' && group.weight > 0) return round1(group.weight);
  if (rollupMark) {
    if (typeof rollupMark.weight === 'number' && rollupMark.weight > 0) return round1(rollupMark.weight);
    if (typeof rollupMark.maxScore === 'number' && rollupMark.maxScore > 0 && rollupMark.maxScore <= courseTotalWeight) {
      return round1(rollupMark.maxScore);
    }
  }
  return undefined;
}

/**
 * Builds the nested display tree of mark groups and remaining ungrouped marks for a course.
 */
export function buildMarkGroupTree(
  marks: MarkRow[],
  groups: MarkGroupConfig[] = [],
  courseTotalWeight = 100
): MarkGroupTreeResult {
  const cleanGroups = sanitizeMarkGroups(groups);
  if (cleanGroups.length === 0) {
    return { roots: [], ungrouped: marks };
  }

  const consumedMarkIds = new Set<string>();
  const childrenByParent = new Map<string | null, MarkGroupConfig[]>();
  for (const g of cleanGroups) {
    const key = g.parentGroupId || null;
    const list = childrenByParent.get(key) || [];
    list.push(g);
    childrenByParent.set(key, list);
  }

  const findMark = (ref?: string) => marks.find(m => matchesMarkRef(m, ref));

  const buildNode = (g: MarkGroupConfig, depth: number, ancestorHasRollup: boolean): MarkGroupTreeNode => {
    const rollupMark = g.rollupMarkId ? findMark(g.rollupMarkId) : undefined;
    if (rollupMark) consumedMarkIds.add(rollupMark.id);
    const hasActiveRollup = Boolean(
      rollupMark &&
      rollupMark.status === 'graded' &&
      !rollupMark.ignoreMark &&
      typeof rollupMark.score === 'number' &&
      typeof rollupMark.maxScore === 'number' &&
      rollupMark.maxScore > 0
    );

    const childGroups = (childrenByParent.get(g.id) || []).map(child =>
      buildNode(child, depth + 1, ancestorHasRollup || hasActiveRollup)
    );

    const members: MarkRow[] = [];
    for (const ref of g.memberMarkIds) {
      const m = findMark(ref);
      if (m && !consumedMarkIds.has(m.id)) {
        consumedMarkIds.add(m.id);
        members.push(m);
      }
    }

    return {
      group: g,
      rollupMark,
      effectiveWeight: resolveGroupWeight(g, rollupMark, courseTotalWeight),
      children: childGroups,
      members,
      depth,
      isCoveredByAncestorRollup: ancestorHasRollup
    };
  };

  const roots = (childrenByParent.get(null) || []).map(g => buildNode(g, 0, false));
  const ungrouped = marks.filter(m => !consumedMarkIds.has(m.id));
  return { roots, ungrouped };
}

export interface GroupedGpaContribution {
  gradedWeight: number;
  earnedWeight: number;
  /** Task IDs (and gradeSourceIds) whose GPA contribution is already accounted for by an active rollup group. */
  consumedIds: Set<string>;
}

/**
 * Resolves GPA weight and earned points for nested Mark Groups in a course.
 * When a parent group has an active graded rollup mark (e.g. "Out of 55" -> 48/55),
 * that rollup mark represents the entire subtree (direct members + nested child groups)
 * so child marks and sub-averages are never double-counted.
 */
export function resolveGroupedGpaContribution(
  courseTasks: DeadlineTask[],
  groups: MarkGroupConfig[] = [],
  courseTotalWeight = 100
): GroupedGpaContribution {
  const cleanGroups = sanitizeMarkGroups(groups);
  const consumedIds = new Set<string>();
  if (cleanGroups.length === 0) {
    return { gradedWeight: 0, earnedWeight: 0, consumedIds };
  }

  const childrenByParent = new Map<string | null, MarkGroupConfig[]>();
  for (const g of cleanGroups) {
    const key = g.parentGroupId || null;
    const list = childrenByParent.get(key) || [];
    list.push(g);
    childrenByParent.set(key, list);
  }

  const findTask = (ref?: string) => courseTasks.find(t => matchesMarkRef(t, ref));

  const markSubtreeConsumed = (g: MarkGroupConfig) => {
    if (g.rollupMarkId) {
      consumedIds.add(g.rollupMarkId);
      const rt = findTask(g.rollupMarkId);
      if (rt) {
        consumedIds.add(rt.id);
        if (rt.gradeSourceId) consumedIds.add(rt.gradeSourceId);
      }
    }
    for (const ref of g.memberMarkIds) {
      consumedIds.add(ref);
      const mt = findTask(ref);
      if (mt) {
        consumedIds.add(mt.id);
        if (mt.gradeSourceId) consumedIds.add(mt.gradeSourceId);
      }
    }
    for (const child of childrenByParent.get(g.id) || []) {
      markSubtreeConsumed(child);
    }
  };

  let gradedWeight = 0;
  let earnedWeight = 0;

  const walk = (g: MarkGroupConfig) => {
    const rollupTask = g.rollupMarkId ? findTask(g.rollupMarkId) : undefined;
    const rollupGraded = Boolean(
      rollupTask &&
      !rollupTask.ignoreMark &&
      rollupTask.submissionStatus === 'graded' &&
      typeof rollupTask.score === 'number' &&
      typeof rollupTask.maxScore === 'number' &&
      rollupTask.maxScore > 0
    );

    if (rollupGraded && rollupTask) {
      const weight = resolveGroupWeight(g, rollupTask, courseTotalWeight);
      if (weight && weight > 0) {
        const pct = rollupTask.score! / rollupTask.maxScore!;
        gradedWeight += weight;
        earnedWeight += pct * weight;
        markSubtreeConsumed(g);
        return;
      }
    }

    // No active graded rollup on this parent: recurse into nested child groups
    for (const child of childrenByParent.get(g.id) || []) {
      walk(child);
    }
  };

  for (const root of childrenByParent.get(null) || []) {
    walk(root);
  }

  return {
    gradedWeight: round1(gradedWeight),
    earnedWeight: round1(earnedWeight),
    consumedIds
  };
}

const FINAL_MARK_RE = /\bfinal(?:\s*(?:exam(?:ination)?|assessment|test))?\b|نهائي/i;
const MIDTERM_MARK_RE = /\bmid[\s_-]*term(?:\s*(?:exam(?:ination)?))?\b|نصفي/i;
const QUIZ_MARK_RE = /\bquiz(?:zes)?\b|كويز|اختبار\s*قصير/i;
const HW_MARK_RE = /\b(?:hw|homeworks?|assignments?|problem\s*sets?)\b|واجب/i;
const LAB_MARK_RE = /\b(?:labs?|experiments?|practical|lab\s*reports?)\b|مختبر|تجربة/i;
const PROJECT_MARK_RE = /\b(?:projects?|presentations?|seminars?|term\s*paper)\b|مشروع|عرض|بحث/i;
const ATT_MARK_RE = /\b(?:attendance|participation|class\s*activity)\b|حضور|مشاركة/i;

function isFinalMark(m: MarkRow): boolean {
  return FINAL_MARK_RE.test(m.title || '');
}

function isMidtermMark(m: MarkRow): boolean {
  return MIDTERM_MARK_RE.test(m.title || '');
}

function groupCategoryMatch(groupLabel: string): 'final' | 'midterm' | 'quiz' | 'hw' | 'lab' | 'project' | 'attendance' | 'coursework' {
  if (FINAL_MARK_RE.test(groupLabel)) return 'final';
  if (MIDTERM_MARK_RE.test(groupLabel)) return 'midterm';
  if (QUIZ_MARK_RE.test(groupLabel) && !/course\s*work|out\s+of/i.test(groupLabel)) return 'quiz';
  if (HW_MARK_RE.test(groupLabel) && !/course\s*work|out\s+of/i.test(groupLabel)) return 'hw';
  if (LAB_MARK_RE.test(groupLabel) && !/course\s*work|out\s+of/i.test(groupLabel)) return 'lab';
  if (PROJECT_MARK_RE.test(groupLabel) && !/course\s*work|out\s+of/i.test(groupLabel)) return 'project';
  if (ATT_MARK_RE.test(groupLabel) && !/course\s*work|out\s+of/i.test(groupLabel)) return 'attendance';
  return 'coursework';
}

function estimateMarkSpanWeight(m: MarkRow): number {
  if (typeof m.weight === 'number' && m.weight > 0) return m.weight;
  if (typeof m.maxScore === 'number' && m.maxScore > 0 && m.maxScore <= 100) return m.maxScore;
  return 0;
}

export interface SmartGroupSuggestion {
  memberMarkIds: string[];
  suggestedChildGroupIds: string[];
  excludedSummary: string;
}

/**
 * Infers which non-rollup marks (and compatible child groups) belong inside a mark group,
 * automatically excluding Final Exams, other rollup columns, and (when weight/max points
 * don't include it) Midterm Exams.
 */
export function suggestMembersForMarkGroup(params: {
  groupName: string;
  rollupMarkId?: string;
  weight?: number;
  marks: MarkRow[];
  existingGroups?: MarkGroupConfig[];
  editingGroupId?: string;
}): SmartGroupSuggestion {
  const { groupName, rollupMarkId, weight, marks, existingGroups = [], editingGroupId } = params;
  const rollupMark = rollupMarkId ? marks.find(m => matchesMarkRef(m, rollupMarkId)) : undefined;
  const label = `${groupName || ''} ${rollupMark?.title || ''}`.replace(/_/g, ' ').trim();
  const kind = groupCategoryMatch(label);
  const explicitlyWithoutBonus = /\bwithout[\s_-]*bonus\b|\bno[\s_-]*bonus\b/i.test(label);
  const explicitlyWithBonus = !explicitlyWithoutBonus && /\bwith[\s_-]*bonus\b|\+\s*bonus\b|\bbonus\b/i.test(label);
  const targetCap = (typeof weight === 'number' && weight > 0)
    ? weight
    : (rollupMark && typeof rollupMark.maxScore === 'number' && rollupMark.maxScore > 0 && rollupMark.maxScore <= 100
        ? rollupMark.maxScore
        : undefined);

  const nonRollups = marks.filter(m => {
    if (!m) return false;
    if (rollupMarkId && matchesMarkRef(m, rollupMarkId)) return false;
    if (isLikelyRollupMarkTitle(m.title)) return false;
    return true;
  });

  // Check if any existing sibling/top-level groups could cleanly be nested inside a broad coursework group
  const suggestedChildGroupIds: string[] = [];
  const childCoveredMarkIds = new Set<string>();
  if (kind === 'coursework' && existingGroups.length > 0) {
    for (const g of existingGroups) {
      if (editingGroupId && g.id === editingGroupId) continue;
      if (g.parentGroupId && g.parentGroupId !== editingGroupId) continue;
      const childKind = groupCategoryMatch(g.name);
      if (childKind !== 'final' && g.id !== editingGroupId) {
        const gRollup = g.rollupMarkId ? marks.find(m => matchesMarkRef(m, g.rollupMarkId)) : undefined;
        const gWeight = resolveGroupWeight(g, gRollup);
        // Nest smaller sub-group only if its weight is strictly smaller than this parent's target (e.g. 25 inside 55)
        if (!targetCap || !gWeight || gWeight < targetCap) {
          if (/without[\s_-]*bonus/i.test(label) && /with[\s_-]*bonus/i.test(g.name)) continue;
          if (/with[\s_-]*bonus/i.test(label) && /without[\s_-]*bonus/i.test(g.name)) continue;
          suggestedChildGroupIds.push(g.id);
          for (const mid of g.memberMarkIds) childCoveredMarkIds.add(mid);
        }
      }
    }
  }

  let picked: MarkRow[] = [];
  if (kind === 'final') {
    picked = nonRollups.filter(m => !m.isBonus && isFinalMark(m));
  } else if (kind === 'midterm') {
    picked = nonRollups.filter(m => !m.isBonus && isMidtermMark(m));
  } else if (kind === 'quiz') {
    picked = nonRollups.filter(m =>
      !isFinalMark(m) &&
      !isMidtermMark(m) &&
      (!m.isBonus || explicitlyWithBonus) &&
      QUIZ_MARK_RE.test(m.title)
    );
  } else if (kind === 'hw') {
    picked = nonRollups.filter(m =>
      !isFinalMark(m) &&
      !isMidtermMark(m) &&
      (!m.isBonus || explicitlyWithBonus) &&
      HW_MARK_RE.test(m.title) &&
      !QUIZ_MARK_RE.test(m.title)
    );
  } else if (kind === 'lab') {
    picked = nonRollups.filter(m =>
      !isFinalMark(m) &&
      !isMidtermMark(m) &&
      (!m.isBonus || explicitlyWithBonus) &&
      LAB_MARK_RE.test(m.title)
    );
  } else if (kind === 'project') {
    picked = nonRollups.filter(m =>
      !isFinalMark(m) &&
      !isMidtermMark(m) &&
      (!m.isBonus || explicitlyWithBonus) &&
      PROJECT_MARK_RE.test(m.title)
    );
  } else if (kind === 'attendance') {
    picked = nonRollups.filter(m => !isFinalMark(m) && ATT_MARK_RE.test(m.title));
  } else {
    // Coursework / Out of N: always exclude Final Exam, choose Bonus per wording, and include Midterm
    // only when the target total/weight accommodates it (e.g. Out of 55 = Quizzes 25 + Midterm 30).
    const basePool = nonRollups.filter(m => {
      if (isFinalMark(m)) return false;
      if (m.isBonus) return explicitlyWithBonus;
      return true;
    });
    const withoutMidterm = basePool.filter(m => !isMidtermMark(m));
    const midterms = basePool.filter(m => isMidtermMark(m));

    let includeMidterm = false;
    if (midterms.length > 0 && targetCap !== undefined && targetCap >= 45 && targetCap < 90) {
      const hasAllExplicitWeights = withoutMidterm.length > 0 && withoutMidterm.every(m => typeof m.weight === 'number' && m.weight > 0);
      if (hasAllExplicitWeights) {
        const weightedNonMidSum = round1(withoutMidterm.reduce((s, m) => s + (m.weight || 0), 0));
        const midSum = round1(midterms.reduce((s, m) => s + estimateMarkSpanWeight(m), 0));
        if (weightedNonMidSum + midSum <= targetCap + 6 || targetCap - weightedNonMidSum >= 18) {
          includeMidterm = true;
        }
      } else {
        // Without full per-item syllabus weights, pre-final totals >= 45 (e.g. "Out of 55") include Midterm.
        includeMidterm = true;
      }
    }
    picked = includeMidterm ? [...withoutMidterm, ...midterms] : withoutMidterm;
  }

  const memberMarkIds = picked
    .filter(m => !childCoveredMarkIds.has(m.id))
    .map(m => m.id);

  const skippedFinal = nonRollups.some(isFinalMark) && kind !== 'final';
  const skippedMidterm = nonRollups.some(isMidtermMark) && !picked.some(isMidtermMark) && kind !== 'midterm';
  const excludedParts = [
    skippedFinal ? 'Final Exam' : '',
    skippedMidterm ? 'Midterm' : '',
    marks.some(m => isLikelyRollupMarkTitle(m.title) && !matchesMarkRef(m, rollupMarkId)) ? 'other summaries' : ''
  ].filter(Boolean);

  return {
    memberMarkIds,
    suggestedChildGroupIds,
    excludedSummary: excludedParts.length ? excludedParts.join(', ') : ''
  };
}

/**
 * Generates clean, nested smart groups for detected unorganized rollup marks in a course.
 * Larger container groups (e.g. "Out of 55") automatically wrap smaller matching sub-groups
 * (e.g. "CourseWork_without_Bonus" or "Quizzes Average").
 */
export function buildAutoGroupsForDetectedRollups(
  marks: MarkRow[],
  existingGroups: MarkGroupConfig[] = [],
  courseTotalWeight = 100
): MarkGroupConfig[] {
  const detected = detectUnorganizedRollupMarks(marks, existingGroups);
  if (!detected.length) return sanitizeMarkGroups(existingGroups);

  // If both "with_Bonus" and "without_Bonus" exist side-by-side, prefer with_Bonus when bonus marks
  // are graded, otherwise without_Bonus, so identical quizzes aren't duplicated across two sibling rollups.
  const hasGradedBonus = marks.some(m => m.isBonus && m.status === 'graded' && !m.ignoreMark);
  const hasWithBonus = detected.some(m => /with[\s_-]*bonus/i.test(m.title));
  const hasWithoutBonus = detected.some(m => /without[\s_-]*bonus/i.test(m.title));
  const filtered = detected.filter(m => {
    if (hasWithBonus && hasWithoutBonus) {
      if (hasGradedBonus && /without[\s_-]*bonus/i.test(m.title)) return false;
      if (!hasGradedBonus && /with[\s_-]*bonus/i.test(m.title)) return false;
    }
    return true;
  });

  // Sort smallest weight first so sub-groups are built before container groups can nest them
  const ordered = [...filtered].sort((a, b) => {
    const wa = resolveGroupWeight({ id: '', name: a.title, memberMarkIds: [] }, a, courseTotalWeight) ?? 999;
    const wb = resolveGroupWeight({ id: '', name: b.title, memberMarkIds: [] }, b, courseTotalWeight) ?? 999;
    return wa - wb;
  });

  let working = sanitizeMarkGroups(existingGroups);
  for (let i = 0; i < ordered.length; i++) {
    const rollup = ordered[i];
    const id = `mg_auto_${Date.now().toString(36)}_${i}`;
    const w = resolveGroupWeight({ id, name: rollup.title, memberMarkIds: [] }, rollup, courseTotalWeight);
    const suggestion = suggestMembersForMarkGroup({
      groupName: rollup.title,
      rollupMarkId: rollup.id,
      weight: w,
      marks,
      existingGroups: working,
      editingGroupId: id
    });

    if (suggestion.suggestedChildGroupIds.length > 0) {
      working = working.map(g =>
        suggestion.suggestedChildGroupIds.includes(g.id) ? { ...g, parentGroupId: id } : g
      );
    }

    working.push({
      id,
      name: rollup.title.replace(/_/g, ' '),
      rollupMarkId: rollup.id,
      ...(w ? { weight: w } : {}),
      memberMarkIds: suggestion.memberMarkIds
    });
  }

  return sanitizeMarkGroups(working);
}

/** Moves a mark into a target group (or removes it from all groups when targetGroupId is empty). */
export function moveMarkToGroup(
  groups: MarkGroupConfig[],
  markId: string,
  targetGroupId?: string,
  altMarkRefs: string[] = []
): MarkGroupConfig[] {
  const refs = new Set([markId, ...altMarkRefs].filter(Boolean));
  const stripped = sanitizeMarkGroups(groups).map(g => ({
    ...g,
    memberMarkIds: g.memberMarkIds.filter(id => !refs.has(id))
  }));
  if (!targetGroupId) return sanitizeMarkGroups(stripped);

  const next = stripped.map(g => {
    if (g.id !== targetGroupId) return g;
    if (g.rollupMarkId && refs.has(g.rollupMarkId)) return g;
    return { ...g, memberMarkIds: [...g.memberMarkIds, markId] };
  });
  return sanitizeMarkGroups(next);
}

/** Nests a group under another parent group (or promotes to top level when targetParentGroupId is empty). */
export function nestMarkGroup(
  groups: MarkGroupConfig[],
  groupId: string,
  targetParentGroupId?: string
): MarkGroupConfig[] {
  if (!groupId || groupId === targetParentGroupId) return sanitizeMarkGroups(groups);
  const next = sanitizeMarkGroups(groups).map(g =>
    g.id === groupId ? { ...g, parentGroupId: targetParentGroupId || undefined } : g
  );
  return sanitizeMarkGroups(next);
}
