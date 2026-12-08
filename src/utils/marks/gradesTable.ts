import type { UiLanguage, UserCourseConfig } from '../../types';
import {
  buildMarkGroupTree,
  detectUnorganizedRollupMarks,
  type MarkGroupTreeNode
} from '../../core/markGroups';
import { CourseMarks, MarkRow, formatScore } from './marks';
import { getGradesLabels } from './gradesI18n';
import { esc } from '../ui/uiCommon';

const EYE_ICON = '<svg class="ui-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
const EYE_OFF_ICON = '<svg class="ui-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>';

export const COLLAPSED_MARK_GROUPS_KEY = 'bbs_collapsed_mark_groups';

export function getCollapsedMarkGroupIds(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(COLLAPSED_MARK_GROUPS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function setMarkGroupCollapsed(groupId: string, collapsed: boolean): void {
  if (!groupId || typeof localStorage === 'undefined') return;
  try {
    const ids = getCollapsedMarkGroupIds();
    if (collapsed) ids.add(groupId);
    else ids.delete(groupId);
    localStorage.setItem(COLLAPSED_MARK_GROUPS_KEY, JSON.stringify([...ids]));
  } catch {}
}

type Labels = ReturnType<typeof getGradesLabels>;

function renderSingleMarkRow(
  m: MarkRow,
  t: Labels,
  courseName: string,
  opts: { coveredByRollup?: boolean; nested?: boolean } = {}
): string {
  const isIgnored = Boolean(m.ignoreMark);
  const covered = Boolean(opts.coveredByRollup);
  const nested = Boolean(opts.nested);
  const ignoreBtn = `<button type="button" class="btn-toggle-ignore-mark ${isIgnored ? 'is-ignored' : ''}" data-mark-id="${esc(m.id)}" data-mark-title="${esc(m.title)}" title="${isIgnored ? t.includeMarkTitle : t.ignoreMarkTitle}" aria-label="${esc(m.title)}">${isIgnored ? EYE_OFF_ICON : EYE_ICON}</button>`;
  const ignoredPill = isIgnored ? `<span class="marks-ignored-pill">${t.ignored}</span>` : '';
  const delBtn = m.isBonus
    ? `<button type="button" class="btn-delete-mark" data-mark-id="${esc(m.id)}" data-mark-title="${esc(m.title)}" title="${t.deleteBonusTitle}" aria-label="${t.deleteBonusTitle} ${esc(m.title)}"><svg class="ui-icon" style="width: 11px; height: 11px;"><use href="#icon-trash"></use></svg></button>`
    : '';
  const actionsHtml = `<span class="marks-cell marks-actions">${delBtn}${ignoreBtn}</span>`;
  const rowClasses = [
    'marks-row',
    m.isBonus ? 'marks-row-bonus' : '',
    isIgnored ? 'marks-row--ignored' : '',
    covered ? 'marks-row--in-group' : '',
    nested ? 'marks-row--nested' : ''
  ].filter(Boolean).join(' ');
  const dragAttrs = `draggable="true" data-drag-kind="mark" data-mark-id="${esc(m.id)}" data-course="${esc(courseName)}"${nested ? ' data-nested="1"' : ''}`;
  const dragGrip = `<span class="marks-drag-handle" title="${t.dragHint}" aria-hidden="true">⋮⋮</span>`;

  if (m.isBonus) {
    const bonusScore = m.earned ?? m.score ?? m.weight ?? 0;
    const isPct = m.bonusUnit === 'percent';
    const rawVal = m.weight ?? bonusScore;
    const targetSuffix = m.bonusTargetLabel
      ? ` · ${t.onTarget} ${esc(m.bonusTargetLabel)}`
      : (m.bonusTarget && m.bonusTarget !== 'total' ? ` · ${t.onTarget} ${esc(m.bonusTarget.replace(/^(?:comp:|compname:|type:)/, ''))}` : '');
    const bonusPill = `<span class="marks-bonus-pill">${t.bonus}</span>`;
    if (m.status === 'waiting') {
      const waitVal = m.weight ?? m.maxScore ?? m.score ?? 0;
      const waitBase = waitVal
        ? (t.isAr ? `بونص بقيمة +${waitVal}${isPct ? '%' : ` ${t.pts}`}${targetSuffix}` : `worth +${waitVal}${isPct ? '%' : ' pts'} bonus${targetSuffix}`)
        : `${t.bonusMark}${targetSuffix}`;
      const waitDesc = `${waitBase} · ${t.waiting}`;
      const enterBtn = `<button type="button" class="btn-enter-mark-score" data-mark-id="${esc(m.id)}" title="${t.enterScoreTitle}" aria-label="${esc(m.title)}">${t.enterScoreBtn}</button>`;
      return `<div class="${rowClasses}" ${dragAttrs}><div class="marks-cell marks-cell-main"><span class="marks-title">${dragGrip}<span>★ ${esc(m.title)}</span> ${bonusPill}${ignoredPill}</span><span class="marks-weight">${waitDesc}</span></div><span class="marks-cell marks-score">${enterBtn}</span><span class="marks-cell marks-pct marks-pct-empty" aria-hidden="true">-</span>${actionsHtml}</div>`;
    }
    const scoreToken = `+${bonusScore}${isPct ? '%' : ` ${t.pts}`}`;
    const subRight = (typeof m.score === 'number' && typeof m.maxScore === 'number' && m.score !== m.maxScore)
      ? `<span class="marks-cell marks-pct">(${esc(formatScore(m.score, m.maxScore))})</span>`
      : `<span class="marks-cell marks-pct marks-pct-empty" aria-hidden="true">-</span>`;
    const weightDesc = isPct
      ? `+${rawVal}%${rawVal !== bonusScore ? ` (= +${bonusScore} ${t.pts})` : ` ${t.extraCredit}`}${targetSuffix}`
      : `+${bonusScore} ${t.pts} ${t.extraCredit}${targetSuffix}`;
    return `<div class="${rowClasses}" ${dragAttrs}><div class="marks-cell marks-cell-main"><span class="marks-title">${dragGrip}<span>★ ${esc(m.title)}</span> ${bonusPill}${ignoredPill}</span><span class="marks-weight">${covered ? `${weightDesc} · ${t.inGroupNote}` : weightDesc}</span></div><span class="marks-cell marks-score marks-bonus-score">${scoreToken}</span>${subRight}${actionsHtml}</div>`;
  }

  const scoreActionBtn = m.status === 'waiting'
    ? `<button type="button" class="btn-enter-mark-score" data-mark-id="${esc(m.id)}" title="${t.enterScoreTitle}" aria-label="${esc(m.title)}">${t.enterScoreBtn}</button>`
    : '';
  const scoreCell = m.status === 'graded'
    ? `<span class="marks-cell marks-score">${esc(formatScore(m.score, m.maxScore))}</span>`
    : (m.status === 'waiting'
        ? `<span class="marks-cell marks-score">${scoreActionBtn}</span>`
        : `<span class="marks-cell marks-score"><span class="marks-awaiting">${t.submitted}</span></span>`);
  const pctCell = m.status === 'graded'
    ? (typeof m.percent === 'number' ? `<span class="marks-cell marks-pct">${m.percent}%</span>` : `<span class="marks-cell marks-pct marks-pct-empty" aria-hidden="true">-</span>`)
    : `<span class="marks-cell marks-pct marks-pct-empty" aria-hidden="true">-</span>`;
  const baseSub = m.weight
    ? (m.earned !== undefined ? t.ofWeight(m.earned, m.weight) : `${t.worth} ${m.weight}%`)
    : '';
  const statusTag = m.status === 'waiting' ? t.waiting : m.status === 'submitted' ? t.submitted : '';
  const subParts = [baseSub, statusTag, covered ? t.inGroupNote : ''].filter(Boolean);
  const sub = subParts.length ? `<span class="marks-weight">${subParts.join(' · ')}</span>` : '';
  return `<div class="${rowClasses}" ${dragAttrs}><div class="marks-cell marks-cell-main"><span class="marks-title">${dragGrip}<span>${esc(m.title)}</span>${ignoredPill}</span>${sub}</div>${scoreCell}${pctCell}${actionsHtml}</div>`;
}

function countGroupSubtreeItems(node: MarkGroupTreeNode): number {
  return node.members.length + node.children.reduce((acc, ch) => acc + 1 + countGroupSubtreeItems(ch), 0);
}

function renderGroupNode(
  node: MarkGroupTreeNode,
  t: Labels,
  courseName: string,
  collapsedIds: Set<string>
): string {
  const r = node.rollupMark;
  const isGradedRollup = Boolean(r && r.status === 'graded' && typeof r.score === 'number' && typeof r.maxScore === 'number');
  const scoreText = isGradedRollup ? esc(formatScore(r!.score, r!.maxScore)) : '-';
  const pctText = isGradedRollup && r!.percent !== undefined ? `${r!.percent}%` : '-';
  const itemCount = countGroupSubtreeItems(node);
  const metaBits = [
    node.effectiveWeight ? t.groupWeight(node.effectiveWeight) : '',
    itemCount > 0 ? t.groupItemsCount(itemCount) : '',
    r && r.title.toLowerCase() !== node.group.name.toLowerCase() ? esc(r.title) : '',
    node.isCoveredByAncestorRollup ? t.inGroupNote : ''
  ].filter(Boolean).join(' · ');

  const childrenCovered = node.isCoveredByAncestorRollup || isGradedRollup;
  const childGroupsHtml = node.children.map(ch => renderGroupNode(ch, t, courseName, collapsedIds)).join('');
  const memberRowsHtml = node.members.map(m => renderSingleMarkRow(m, t, courseName, { coveredByRollup: childrenCovered, nested: true })).join('');
  const indentPx = Math.min(node.depth, 3) * 12;
  const isOpenAttr = collapsedIds.has(node.group.id) ? '' : ' open';
  const dragGrip = `<span class="marks-drag-handle" title="${t.dragHint}" aria-hidden="true">⋮⋮</span>`;

  return `
    <details class="marks-group-node${node.depth > 0 ? ' is-nested-group' : ''}${node.isCoveredByAncestorRollup ? ' is-covered-group' : ''}" data-group-id="${esc(node.group.id)}" data-course="${esc(courseName)}"${isOpenAttr}>
      <summary class="marks-row marks-group-row" draggable="true" data-drag-kind="group" data-group-id="${esc(node.group.id)}" data-course="${esc(courseName)}"${node.depth > 0 ? ' data-nested="1"' : ''} style="${indentPx ? `padding-inline-start: ${indentPx + 5}px;` : ''}">
        <div class="marks-cell marks-cell-main">
          <span class="marks-title">
            ${dragGrip}
            <span class="marks-group-chevron" aria-hidden="true">▾</span>
            <span>${esc(node.group.name)}</span>
            <span class="marks-group-pill">${t.groupBadge}</span>
          </span>
          ${metaBits ? `<span class="marks-weight">${metaBits}</span>` : ''}
        </div>
        <span class="marks-cell marks-score">${scoreText}</span>
        <span class="marks-cell marks-pct">${pctText}</span>
        <span class="marks-cell marks-actions">
          <button type="button" class="btn-edit-mark-group" data-course="${esc(courseName)}" data-group-id="${esc(node.group.id)}" title="${t.groupsBtnTitle}" aria-label="${esc(node.group.name)}">
            <svg class="ui-icon" style="width: 11px; height: 11px;"><use href="#icon-pencil"></use></svg>
          </button>
        </span>
      </summary>
      <div class="marks-group-body">
        ${childGroupsHtml}
        ${memberRowsHtml}
      </div>
    </details>
  `;
}

/**
 * Renders the Swiss Grid tabular Marks table (matching the Announcement Summary aesthetic),
 * including collapsible nested Mark Groups and the existing-user rollup organization prompt.
 */
export function renderMarksTableHtml(
  course: CourseMarks | undefined,
  userCourse: UserCourseConfig | undefined,
  lang: UiLanguage = 'en',
  collapsedGroupIds?: Set<string>
): string {
  const t = getGradesLabels(lang);
  if (!course || !course.marks.length) {
    return `<div class="marks-empty" style="font-size: 11px; color: var(--text-muted); padding: 4px 0; font-style: italic;">${t.noIndividualMarks}</div>`;
  }

  const collapsedIds = collapsedGroupIds || getCollapsedMarkGroupIds();
  const groups = userCourse?.markGroups || [];
  const unorganizedRollups = !userCourse?.markGroupsPromptDismissed
    ? detectUnorganizedRollupMarks(course.marks, groups)
    : [];

  let promptHtml = '';
  if (unorganizedRollups.length > 0 && userCourse) {
    const names = unorganizedRollups.slice(0, 3).map(m => `"${esc(m.title)}"`).join(', ');
    promptHtml = `
      <div class="marks-rollup-prompt" data-course="${esc(course.courseName)}">
        <div class="marks-rollup-prompt-text">
          <strong>${t.rollupPromptTitle}</strong>
          <span>${t.rollupPromptBody(names)}</span>
        </div>
        <div class="marks-rollup-prompt-actions">
          <button type="button" class="btn-outline-action btn-organize-mark-groups" data-course="${esc(course.courseName)}">${t.organizeGroupsBtn}</button>
          <button type="button" class="btn-dismiss-groups-prompt" data-course="${esc(course.courseName)}" title="${t.dismissPromptTitle}" aria-label="${t.dismissPromptTitle}">×</button>
        </div>
      </div>
    `;
  }

  const tree = buildMarkGroupTree(course.marks, groups, course.totalWeight);
  const groupsHtml = tree.roots.map(node => renderGroupNode(node, t, course.courseName, collapsedIds)).join('');
  const ungroupedHtml = tree.ungrouped.map(m => renderSingleMarkRow(m, t, course.courseName)).join('');

  return `
    ${promptHtml}
    <div class="marks-table" data-course="${esc(course.courseName)}">
      <div class="marks-table-head" data-drop-top="${esc(course.courseName)}">
        <span class="marks-th marks-th-main">${t.colAssessment}</span>
        <span class="marks-th marks-th-score">${t.colScore}</span>
        <span class="marks-th marks-th-pct">${t.colPct}</span>
        <span class="marks-th marks-th-act" aria-hidden="true"></span>
      </div>
      <div class="marks-ungrouped-drop" data-drop-top="${esc(course.courseName)}">${t.dropToUngroup}</div>
      <div class="marks-table-body">
        ${groupsHtml}
        ${ungroupedHtml}
      </div>
    </div>
  `;
}
