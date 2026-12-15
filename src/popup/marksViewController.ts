import type { DeadlineTask, UserCourseConfig, StudentProfile, ArchivedSemester, UiLanguage } from '../types';
import { type CourseSyllabus } from '../core/syllabusWeights';
import { getSavedUiLanguage } from '../core/i18n';
import { escapeHtml } from '../utils/ui/uiCommon';
import {
  partitionCoursesBySemester,
  calculateCgpa,
  autoPartitionPastSemesters
} from '../core/semesters';
import { reconcileUnattainableTargetGpa, type TargetGpaAdjustmentResult } from '../core/targetGpa';
import { moveMarkToGroup, nestMarkGroup } from '../core/markGroups';
import { profileGradeScale, profileUniversity } from '../core/studentProfile';
import { buildGpaSummary } from '../utils/marks/gpa';
import { buildMarksSummary, deleteMarkFromTasks, toggleMarkIgnoredInTasks } from '../utils/marks/marks';
import { recordLocalTombstone, removeLocalTombstone } from '../utils/storage/tombstones';
import { gradesBadgeText, gradesHtml, archivedSemesterHtml } from '../utils/marks/grades';
import { setMarkGroupCollapsed } from '../utils/marks/gradesTable';
import { buildSyllabusProgress, syllabusProgressHtml } from '../utils/marks/syllabusProgress';
import { compareTasksByTime } from '../utils/tasks/calendar';
import { deduplicateTaskList } from '../utils/tasks/taskMerge';
import { initMarksModals, openCompleteScoreModal, snapTargetGpa } from './modules/marksModals';
import { initMarkGroupsOrganizer } from './modules/markGroupsModal';
import { initTranscriptModal } from './modules/transcriptModal';
import { closeModalEl, openModalEl, registerOverlayCloseHandler } from './modules/overlayController';

export { openCompleteScoreModal, snapTargetGpa };

export interface MarksControllerHooks {
  getTasks: () => DeadlineTask[];
  saveTasks: (tasks: DeadlineTask[]) => Promise<DeadlineTask[]>;
  getUserCourses: () => UserCourseConfig[];
  saveUserCourses: (courses: UserCourseConfig[], updatedAt: string) => Promise<void>;
  getSemesters: () => ArchivedSemester[];
  saveSemesters: (semesters: ArchivedSemester[]) => Promise<void>;
  getProfile: () => StudentProfile | null;
  saveProfile: (p: StudentProfile) => Promise<void>;
  getAllSyllabi: () => CourseSyllabus[];
  getCourseHex: (courseName: string) => string;
  renderStudentIdentity: (p: StudentProfile | null) => void;
  renderTasks: () => void;
  refreshAllViews: () => void;
  syncCloud: (tasks: DeadlineTask[], reason: string) => void;
  showToast: (msg: string, actionLabel?: string, onAction?: () => void | Promise<void>) => void;
  getSelectedSemesterId: () => string;
  setSelectedSemesterId: (id: string) => void;
  getLanguage?: () => UiLanguage;
}

export const selectedTargetGrades = new Map<string, string>();
let guideOpenState = false;
let lastAdjustedTarget: { requested: number; snapped: number; mode: 'cgpa' | 'term' } | null = null;
let isReconcilingTarget = false;
let lastNotifiedTargetAdjustment = '';

function showTargetAdjustedModal(adj: TargetGpaAdjustmentResult, lang: UiLanguage): void {
  const isAr = lang === 'ar';
  const modeLabel = adj.mode === 'cgpa'
    ? (isAr ? 'المعدل التراكمي (CGPA)' : 'Cumulative CGPA')
    : (isAr ? 'معدل الفصل (SGPA)' : 'Term SGPA');
  const prevStr = adj.previousTarget.toFixed(2);
  const nextStr = adj.nextTarget.toFixed(2);

  let backdrop = document.getElementById('modal-target-adjusted');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'modal-target-adjusted';
    backdrop.className = 'modal-backdrop hidden';
    backdrop.style.display = 'none';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'target-adj-modal-title');
    backdrop.innerHTML = `
      <div class="modal-dialog" style="max-width: 390px; width: 100%;">
        <div class="modal-header">
          <h3 id="target-adj-modal-title" class="modal-title"></h3>
          <button type="button" class="modal-close-btn" id="btn-close-target-adj-modal" aria-label="Close">✕</button>
        </div>
        <div id="target-adj-modal-body" class="modal-body" style="padding: 8px 0 4px;"></div>
        <div class="modal-footer" style="margin-top: 12px; display: flex; justify-content: flex-end;">
          <button type="button" class="btn-primary" id="btn-ok-target-adj-modal"></button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
  }

  const titleEl = document.getElementById('target-adj-modal-title');
  const bodyEl = document.getElementById('target-adj-modal-body');
  const okBtn = document.getElementById('btn-ok-target-adj-modal');
  const closeBtn = document.getElementById('btn-close-target-adj-modal');
  if (titleEl) titleEl.textContent = isAr ? 'تحديث المعدل المستهدف' : 'Target GPA Updated';
  if (okBtn) okBtn.textContent = isAr ? 'حسناً' : 'Got It';
  if (bodyEl) {
    bodyEl.innerHTML = isAr
      ? `<p style="font-size:12px;line-height:1.5;margin:0;color:var(--text-main);">بسبب الدرجات المحدثة، لم يعد ${escapeHtml(modeLabel)} المستهدف السابق (<strong>${prevStr}</strong>) قابلاً للتحقيق. تم تحديثه تلقائياً إلى أعلى معدل ممكن الآن: <strong>${nextStr}</strong>.</p>`
      : `<p style="font-size:12px;line-height:1.5;margin:0;color:var(--text-main);">Your previous targeted ${escapeHtml(modeLabel)} of <strong>${prevStr}</strong> is unattainable due to updated grades. The next obtainable GPA is <strong>${nextStr}</strong> and has been updated for you.</p>`;
  }

  const close = () => closeModalEl('modal-target-adjusted', backdrop);
  if (closeBtn) closeBtn.onclick = close;
  if (okBtn) okBtn.onclick = close;
  backdrop.onclick = (e) => { if (e.target === backdrop) close(); };
  registerOverlayCloseHandler('modal-target-adjusted', close);
  openModalEl('modal-target-adjusted', backdrop);
}

async function checkAndNotifyUnattainableTargetGpa(
  gpa: ReturnType<typeof buildGpaSummary>,
  tasks: DeadlineTask[],
  profile: StudentProfile | null,
  semesters: ArchivedSemester[],
  scale: ReturnType<typeof profileGradeScale>,
  hooks: MarksControllerHooks,
  lang: UiLanguage
): Promise<void> {
  if (isReconcilingTarget || !profile) return;
  const adj = reconcileUnattainableTargetGpa({ profile, gpa, tasks, semesters, scale });
  if (!adj || !adj.adjusted) return;
  const adjKey = `${adj.mode}:${adj.previousTarget.toFixed(2)}->${adj.nextTarget.toFixed(2)}`;
  if (lastNotifiedTargetAdjustment === adjKey) return;
  lastNotifiedTargetAdjustment = adjKey;
  isReconcilingTarget = true;
  try {
    lastAdjustedTarget = { requested: adj.previousTarget, snapped: adj.nextTarget, mode: adj.mode };
    await hooks.saveProfile(adj.updatedProfile);
    hooks.syncCloud(tasks, 'Adjusted unattainable target GPA');
    renderGradeTracker(tasks, hooks);
    hooks.renderTasks();
    showTargetAdjustedModal(adj, lang);
  } finally {
    isReconcilingTarget = false;
  }
}

/**
 * Updates the semester dropdowns in both Marks and Courses tabs with active and archived terms.
 */
export async function updateSemesterSelector(hooks: MarksControllerHooks): Promise<void> {
  const select = document.getElementById('select-semester-view') as HTMLSelectElement | null;
  const coursesSelect = document.getElementById('select-courses-semester-view') as HTMLSelectElement | null;
  if (!select && !coursesSelect) return;

  const semesters = hooks.getSemesters();
  const userCourses = hooks.getUserCourses();
  const tasks = hooks.getTasks();

  const autoPartitionBtn = document.getElementById('btn-auto-partition-semesters') as HTMLButtonElement | null;
  const lang = hooks.getLanguage ? hooks.getLanguage() : getSavedUiLanguage();
  const isAr = lang === 'ar';

  if (autoPartitionBtn) {
    const partitions = partitionCoursesBySemester(userCourses, tasks);
    if (partitions.length > 1) {
      autoPartitionBtn.style.display = 'inline-flex';
      autoPartitionBtn.textContent = isAr ? `تنظيم الفصول (${partitions.length})` : `Organize Terms (${partitions.length})`;
    } else {
      autoPartitionBtn.style.display = 'none';
    }
  }

  const currentVal = hooks.getSelectedSemesterId() || select?.value || coursesSelect?.value || 'active';
  let html = `<option value="active">${isAr ? 'الفصل الحالي (النشط)' : 'Current Term (Active)'}</option>`;
  if (semesters.length > 0) {
    html += `<optgroup label="${isAr ? 'الفصول المؤرشفة' : 'Archived Terms'}">`;
    for (const sem of semesters) {
      const gpaStr = typeof sem.termGpa === 'number' ? ` (${sem.termGpa.toFixed(2)})` : '';
      html += `<option value="${escapeHtml(sem.id)}">${escapeHtml(sem.name)}${gpaStr}</option>`;
    }
    html += `</optgroup>`;
  }
  const resolvedVal = (semesters.some(s => s.id === currentVal) || currentVal === 'active') ? currentVal : 'active';
  hooks.setSelectedSemesterId(resolvedVal);
  for (const el of [select, coursesSelect]) {
    if (!el) continue;
    el.innerHTML = html;
    el.value = resolvedVal;
  }
}

/**
 * Renders the Grades overview card and the Syllabus Progress card.
 */
export function renderGradeTracker(tasks: DeadlineTask[], hooks: MarksControllerHooks): void {
  const userCourses = hooks.getUserCourses();
  const semesters = hooks.getSemesters();
  const gradesCard = document.getElementById('grades-tracker');
  const syllabusCard = document.getElementById('syllabus-tracker');
  const emptyCard = document.getElementById('marks-empty-state');
  const hasCoursesOrTasks = userCourses.length > 0 || tasks.length > 0 || semesters.length > 0;
  if (gradesCard) gradesCard.style.display = hasCoursesOrTasks ? '' : 'none';
  if (syllabusCard) syllabusCard.style.display = (userCourses.length > 0 || tasks.length > 0) ? '' : 'none';
  if (emptyCard) emptyCard.style.display = hasCoursesOrTasks ? 'none' : '';
  if (!hasCoursesOrTasks) return;

  const gradesBadge = document.getElementById('grades-tracker-badge');
  const gradesBody = document.getElementById('grades-tracker-breakdown');
  const profile = hooks.getProfile();
  hooks.renderStudentIdentity(profile);

  const lang = hooks.getLanguage ? hooks.getLanguage() : getSavedUiLanguage();
  const isAr = lang === 'ar';
  const selectedSemesterViewId = hooks.getSelectedSemesterId();

  // If a past archived semester is selected in the dropdown:
  if (selectedSemesterViewId !== 'active') {
    const sem = semesters.find(s => s.id === selectedSemesterViewId);
    if (sem && gradesBadge && gradesBody) {
      gradesBody.hidden = false;
      const scale = profileGradeScale(profile);
      const uni = profileUniversity(profile);
      gradesBadge.textContent = typeof sem.termGpa === 'number'
        ? (isAr ? `الفصلي ${sem.termGpa.toFixed(2)}` : `Term ${sem.termGpa.toFixed(2)}`)
        : (isAr ? 'مؤرشف' : 'Archived');
      gradesBody.innerHTML = archivedSemesterHtml(sem, {
        name: profile?.gradeScale ? (isAr ? 'مخصص' : 'Your') : uni.shortName === 'Other' ? (isAr ? 'قياسي' : 'Standard') : uni.shortName,
        scale
      }, lang);
      if (syllabusCard) syllabusCard.style.display = 'none';
      return;
    }
  }

  if (gradesBadge && gradesBody) {
    gradesBody.hidden = false;
    const scale = profileGradeScale(profile);
    const uni = profileUniversity(profile);
    const syllabi = hooks.getAllSyllabi();
    const gpa = buildGpaSummary(tasks, syllabi, scale);
    const marks = buildMarksSummary(tasks, syllabi);
    const cumulative = calculateCgpa(gpa, semesters, profile);
    gradesBadge.textContent = gradesBadgeText(gpa, marks, cumulative, lang);
    let isBreakdownOpen = false;
    try { isBreakdownOpen = localStorage.getItem('bbs_open_target_breakdown') === '1'; } catch {}

    gradesBody.innerHTML = gradesHtml(gpa, marks, name => hooks.getCourseHex(name), {
      name: profile?.gradeScale ? (isAr ? 'مخصص' : 'Your') : uni.shortName === 'Other' ? (isAr ? 'قياسي' : 'Standard') : uni.shortName,
      scale,
      fromSyllabus: !profile?.gradeScale && uni.cutoffsFromSyllabus
    }, cumulative, {
      tasks,
      selectedTargets: Object.fromEntries(selectedTargetGrades),
      targetTermGpa: profile?.targetTermGpa,
      targetCgpa: profile?.targetCgpa,
      targetGpaMode: profile?.targetGpaMode,
      showGuide: guideOpenState,
      openTargetBreakdown: isBreakdownOpen,
      userCourses,
      adjustedFrom: lastAdjustedTarget,
      lang
    });
    void checkAndNotifyUnattainableTargetGpa(gpa, tasks, profile, semesters, scale, hooks, lang);
  }

  // Syllabus Progress card
  const sylBadge = document.getElementById('syllabus-tracker-badge');
  const sylBody = document.getElementById('syllabus-tracker-breakdown');
  if (sylBadge && sylBody) {
    const progress = buildSyllabusProgress(tasks, hooks.getAllSyllabi());
    sylBadge.textContent = isAr ? `${progress.overallPercent}% مكتمل` : `${progress.overallPercent}% done`;
    sylBody.innerHTML = syllabusProgressHtml(progress, name => hooks.getCourseHex(name), lang);
  }
}

/**
 * Initializes listeners for collapsible sections, bonus mark modals, and archive flows.
 */
export function initMarksViewController(hooks: MarksControllerHooks): void {
  wireCollapsible('grades-tracker-toggle-btn', 'grades-tracker-breakdown');
  wireCollapsible('syllabus-tracker-toggle-btn', 'syllabus-tracker-breakdown');

  const { openBonusModal } = initMarksModals({
    hooks,
    renderGradeTracker,
    updateSemesterSelector
  });
  const { openMarkGroupsModal, dismissRollupPrompt, persistCourseGroups } = initMarkGroupsOrganizer({
    hooks,
    renderGradeTracker
  });
  const { openTranscriptModal } = initTranscriptModal({
    getUserCourses: hooks.getUserCourses,
    saveUserCourses: hooks.saveUserCourses,
    getSemesters: hooks.getSemesters,
    saveSemesters: hooks.saveSemesters,
    getProfile: hooks.getProfile,
    refreshAfterSave: async () => {
      await updateSemesterSelector(hooks);
      renderGradeTracker(hooks.getTasks(), hooks);
      hooks.refreshAllViews();
      hooks.syncCloud(hooks.getTasks(), 'Transcript Grades Confirmed');
    },
    showToast: msg => hooks.showToast(msg),
    getLanguage: hooks.getLanguage
  });

  document.getElementById('btn-marks-empty-courses')?.addEventListener('click', () => {
    document.getElementById('tab-nav-courses')?.click();
  });
  document.getElementById('btn-marks-empty-transcript')?.addEventListener('click', () => {
    void openTranscriptModal();
  });

  const gradesBody = document.getElementById('grades-tracker-breakdown');
  gradesBody?.addEventListener('toggle', (e) => {
    const details = e.target as HTMLDetailsElement | null;
    if (details?.matches?.('details.marks-group-node')) {
      const gid = details.getAttribute('data-group-id') || '';
      if (gid) setMarkGroupCollapsed(gid, !details.open);
    }
  }, true);

  let dragPayload: { kind: 'mark' | 'group'; course: string; markId: string; markTitle: string; groupId: string; nested: boolean } | null = null;
  const clearMarkDragUi = () => {
    gradesBody?.querySelectorAll('.is-dragging, .is-drop-target, .is-dragging-nested').forEach(el => {
      el.classList.remove('is-dragging', 'is-drop-target', 'is-dragging-nested');
    });
  };
  gradesBody?.addEventListener('dragstart', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target || target.closest('button, input, select')) return;
    const item = target.closest('[data-drag-kind]') as HTMLElement | null;
    if (!item) return;
    const kind = item.getAttribute('data-drag-kind') as 'mark' | 'group';
    const course = item.getAttribute('data-course') || '';
    const markId = item.getAttribute('data-mark-id') || '';
    const groupId = item.getAttribute('data-group-id') || '';
    const markTitle = item.querySelector('.marks-title > span:not(.marks-drag-handle)')?.textContent?.replace(/^★\s*/, '').trim() || '';
    const nested = item.getAttribute('data-nested') === '1';
    dragPayload = { kind, course, markId, markTitle, groupId, nested };
    item.classList.add('is-dragging');
    if (nested) item.closest('.marks-table')?.classList.add('is-dragging-nested');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', markId || groupId || 'mark');
    }
  });
  gradesBody?.addEventListener('dragover', (e) => {
    if (!dragPayload) return;
    const target = e.target as HTMLElement | null;
    const dropTop = dragPayload.nested ? target?.closest('[data-drop-top]') as HTMLElement | null : null;
    const groupRow = target?.closest('.marks-group-row[data-group-id]') as HTMLElement | null;
    const dropEl = dropTop || groupRow;
    if (!dropEl) return;
    const targetCourse = (dropEl.getAttribute('data-course') || dropEl.getAttribute('data-drop-top') || '').toLowerCase();
    if (targetCourse !== dragPayload.course.toLowerCase()) return;
    const targetGroupId = groupRow?.getAttribute('data-group-id') || '';
    if (dragPayload.kind === 'group' && targetGroupId && targetGroupId === dragPayload.groupId) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    gradesBody.querySelectorAll('.is-drop-target').forEach(el => { if (el !== dropEl) el.classList.remove('is-drop-target'); });
    dropEl.classList.add('is-drop-target');
  });
  gradesBody?.addEventListener('drop', async (e) => {
    if (!dragPayload) return;
    const active = dragPayload;
    const target = e.target as HTMLElement | null;
    const dropTop = active.nested ? target?.closest('[data-drop-top]') as HTMLElement | null : null;
    const groupRow = target?.closest('.marks-group-row[data-group-id]') as HTMLElement | null;
    const dropEl = dropTop || groupRow;
    clearMarkDragUi();
    dragPayload = null;
    if (!dropEl) return;
    const targetCourse = (dropEl.getAttribute('data-course') || dropEl.getAttribute('data-drop-top') || '').toLowerCase();
    if (targetCourse !== active.course.toLowerCase()) return;
    const targetGroupId = dropTop ? '' : (groupRow?.getAttribute('data-group-id') || '');
    if (active.kind === 'group' && targetGroupId && targetGroupId === active.groupId) return;
    e.preventDefault();
    const courseObj = hooks.getUserCourses().find(c => c.courseName.toLowerCase() === active.course.toLowerCase());
    if (!courseObj) return;
    const currentGroups = courseObj.markGroups || [];
    const nextGroups = active.kind === 'mark'
      ? moveMarkToGroup(currentGroups, active.markId, targetGroupId || undefined, active.markTitle ? [active.markTitle] : [])
      : nestMarkGroup(currentGroups, active.groupId, targetGroupId || undefined);
    await persistCourseGroups(courseObj.courseName, nextGroups);
  });
  gradesBody?.addEventListener('dragend', () => { clearMarkDragUi(); dragPayload = null; });

  gradesBody?.addEventListener('click', async (e) => {
    const editGroupBtn = (e.target as HTMLElement).closest('.btn-edit-mark-group') as HTMLElement | null;
    if (editGroupBtn) {
      e.preventDefault();
      e.stopPropagation();
      const courseName = editGroupBtn.getAttribute('data-course') || '';
      const groupId = editGroupBtn.getAttribute('data-group-id') || undefined;
      if (courseName) openMarkGroupsModal(courseName, groupId);
      return;
    }

    const organizeGroupsBtn = (e.target as HTMLElement).closest('.btn-organize-mark-groups') as HTMLElement | null;
    if (organizeGroupsBtn) {
      const courseName = organizeGroupsBtn.getAttribute('data-course') || '';
      if (courseName) openMarkGroupsModal(courseName);
      return;
    }

    const dismissPromptBtn = (e.target as HTMLElement).closest('.btn-dismiss-groups-prompt') as HTMLElement | null;
    if (dismissPromptBtn) {
      const courseName = dismissPromptBtn.getAttribute('data-course') || '';
      if (courseName) await dismissRollupPrompt(courseName);
      return;
    }

    const bonusCourseBtn = (e.target as HTMLElement).closest('.btn-add-course-bonus') as HTMLElement | null;
    if (bonusCourseBtn) {
      const courseName = bonusCourseBtn.getAttribute('data-course') || '';
      openBonusModal(courseName);
      return;
    }

    const transcriptBtn = (e.target as HTMLElement).closest('.btn-import-transcript-trigger') as HTMLElement | null;
    if (transcriptBtn) {
      void openTranscriptModal();
      return;
    }

    const bonusTriggerBtn = (e.target as HTMLElement).closest('.btn-add-bonus-trigger') as HTMLElement | null;
    if (bonusTriggerBtn) {
      openBonusModal();
      return;
    }

    const ignoreMarkBtn = (e.target as HTMLElement).closest('.btn-toggle-ignore-mark') as HTMLElement | null;
    if (ignoreMarkBtn) {
      const markId = ignoreMarkBtn.getAttribute('data-mark-id') || '';
      if (!markId) return;
      const res = toggleMarkIgnoredInTasks(hooks.getTasks(), markId);
      if (res.ignored === undefined) return;
      const saved = await hooks.saveTasks(res.tasks);
      renderGradeTracker(saved, hooks);
      hooks.renderTasks();
      hooks.refreshAllViews();
      hooks.syncCloud(saved, res.ignored ? 'Ignored Mark' : 'Included Mark');

      const label = (res.title || 'Mark').slice(0, 24);
      hooks.showToast(
        res.ignored ? `Ignored "${label}" from GPA` : `Included "${label}" in GPA`,
        'Undo',
        async () => {
          const undone = toggleMarkIgnoredInTasks(hooks.getTasks(), markId);
          const savedUndo = await hooks.saveTasks(undone.tasks);
          renderGradeTracker(savedUndo, hooks);
          hooks.renderTasks();
          hooks.refreshAllViews();
          hooks.syncCloud(savedUndo, 'Restored Mark Inclusion');
        }
      );
      return;
    }

    const delMarkBtn = (e.target as HTMLElement).closest('.btn-delete-mark') as HTMLElement | null;
    if (delMarkBtn) {
      const markId = delMarkBtn.getAttribute('data-mark-id') || '';
      if (!markId) return;
      const res = deleteMarkFromTasks(hooks.getTasks(), markId);
      if (res.action === 'none' || !res.previousTask) return;
      const prev = res.previousTask;

      if (res.action === 'deleted') {
        const prevTs = new Date(prev.updatedAt || prev.createdAt || 0).getTime() || 0;
        await recordLocalTombstone(markId, new Date(Math.max(Date.now(), prevTs + 1000)).toISOString());
      }
      const saved = await hooks.saveTasks(res.tasks);
      renderGradeTracker(saved, hooks);
      hooks.renderTasks();
      hooks.refreshAllViews();
      hooks.syncCloud(saved, res.action === 'deleted' ? 'Deleted Mark' : 'Cleared Mark');

      const label = (res.title || 'Mark').slice(0, 24);
      hooks.showToast(
        res.action === 'deleted' ? `Deleted mark "${label}"` : `Removed mark on "${label}"`,
        'Undo',
        async () => {
          if (res.action === 'deleted') {
            await removeLocalTombstone(prev.id);
          }
          const current = hooks.getTasks().filter(t => t.id !== prev.id);
          const restored = deduplicateTaskList([
            ...current,
            { ...prev, updatedAt: new Date().toISOString() }
          ]);
          restored.sort(compareTasksByTime);
          const savedRestore = await hooks.saveTasks(restored);
          renderGradeTracker(savedRestore, hooks);
          hooks.renderTasks();
          hooks.refreshAllViews();
          hooks.syncCloud(savedRestore, 'Restored Mark');
          hooks.showToast('Mark restored');
        }
      );
      return;
    }

    const enterScoreBtn = (e.target as HTMLElement).closest('.btn-enter-mark-score') as HTMLElement | null;
    if (enterScoreBtn) {
      const markId = enterScoreBtn.getAttribute('data-mark-id') || '';
      const task = hooks.getTasks().find(t => t.id === markId);
      if (task) openCompleteScoreModal(task, hooks);
      return;
    }

    const targetToggleBtn = (e.target as HTMLElement).closest('#target-breakdown-toggle-btn, .target-breakdown-header') as HTMLElement | null;
    if (targetToggleBtn) {
      const content = document.getElementById('target-breakdown-content');
      if (content) {
        const isCurrentlyOpen = !content.hidden;
        const nextOpen = !isCurrentlyOpen;
        content.hidden = !nextOpen;
        content.style.display = nextOpen ? 'flex' : 'none';
        targetToggleBtn.setAttribute('aria-expanded', String(nextOpen));
        try { localStorage.setItem('bbs_open_target_breakdown', nextOpen ? '1' : '0'); } catch {}
      }
      return;
    }

    const guideToggle = (e.target as HTMLElement).closest('#btn-toggle-gpa-guide') as HTMLElement | null;
    if (guideToggle) {
      const panel = document.getElementById('gpa-predictor-guide');
      if (panel) {
        guideOpenState = panel.style.display === 'none';
        panel.style.display = guideOpenState ? 'block' : 'none';
        guideToggle.setAttribute('aria-expanded', guideOpenState ? 'true' : 'false');
      }
      return;
    }

    const modeBtn = (e.target as HTMLElement).closest('.btn-goal-mode') as HTMLElement | null;
    if (modeBtn && modeBtn.dataset.mode) {
      const mode = modeBtn.dataset.mode as 'cgpa' | 'term';
      const prof = hooks.getProfile() || { universityId: 'uos', updatedAt: new Date().toISOString() };
      prof.targetGpaMode = mode;
      prof.updatedAt = new Date().toISOString();
      await hooks.saveProfile(prof);
      renderGradeTracker(hooks.getTasks(), hooks);
      hooks.renderTasks();
      return;
    }

    const chip = (e.target as HTMLElement).closest('.target-chip') as HTMLElement | null;
    if (chip) {
      const course = chip.getAttribute('data-course');
      const letter = chip.getAttribute('data-letter');
      if (course && letter) {
        selectedTargetGrades.set(course, letter);
        renderGradeTracker(hooks.getTasks(), hooks);
        hooks.renderTasks();
      }
      return;
    }

    const gpaChip = (e.target as HTMLElement).closest('.btn-target-chip-val') as HTMLElement | null;
    if (gpaChip && gpaChip.dataset.target) {
      const val = parseFloat(gpaChip.dataset.target);
      const mode = (gpaChip.dataset.mode || 'term') as 'term' | 'cgpa';
      if (!isNaN(val)) {
        const snap = snapTargetGpa(val, mode, hooks);
        const prof = hooks.getProfile() || { universityId: 'uos', updatedAt: new Date().toISOString() };
        if (mode === 'cgpa') {
          prof.targetCgpa = snap.snappedVal;
          if (snap.plannedTermGpa !== undefined) {
            prof.targetTermGpa = snap.plannedTermGpa;
          }
          prof.targetGpaMode = 'cgpa';
        } else {
          prof.targetTermGpa = snap.snappedVal;
          if (snap.projCgpaVal !== undefined) {
            prof.targetCgpa = snap.projCgpaVal;
          }
          prof.targetGpaMode = 'term';
        }
        prof.updatedAt = new Date().toISOString();
        await hooks.saveProfile(prof);
        lastAdjustedTarget = snap.adjusted ? { requested: val, snapped: snap.snappedVal, mode } : null;
        if (snap.adjusted) {
          hooks.showToast(snap.reason);
        }
        renderGradeTracker(hooks.getTasks(), hooks);
        hooks.renderTasks();
      }
      return;
    }

    const maxCgpaBtn = (e.target as HTMLElement).closest('.btn-set-max-cgpa') as HTMLElement | null;
    if (maxCgpaBtn && maxCgpaBtn.dataset.maxCgpa) {
      const val = parseFloat(maxCgpaBtn.dataset.maxCgpa);
      if (!isNaN(val)) {
        lastAdjustedTarget = null;
        const prof = hooks.getProfile() || { universityId: 'uos', updatedAt: new Date().toISOString() };
        prof.targetCgpa = Math.round(val * 100) / 100;
        prof.targetGpaMode = 'cgpa';
        prof.updatedAt = new Date().toISOString();
        await hooks.saveProfile(prof);
        renderGradeTracker(hooks.getTasks(), hooks);
        hooks.renderTasks();
      }
      return;
    }

    const maxGpaBtn = (e.target as HTMLElement).closest('.btn-set-max-gpa') as HTMLElement | null;
    if (maxGpaBtn && maxGpaBtn.dataset.maxGpa) {
      const val = parseFloat(maxGpaBtn.dataset.maxGpa);
      if (!isNaN(val)) {
        lastAdjustedTarget = null;
        const prof = hooks.getProfile() || { universityId: 'uos', updatedAt: new Date().toISOString() };
        prof.targetTermGpa = Math.round(val * 100) / 100;
        prof.targetGpaMode = 'term';
        prof.updatedAt = new Date().toISOString();
        await hooks.saveProfile(prof);
        renderGradeTracker(hooks.getTasks(), hooks);
        hooks.renderTasks();
      }
      return;
    }
  });

  gradesBody?.addEventListener('change', async (e) => {
    const target = e.target as HTMLInputElement;
    if (target && target.classList.contains('select-official-grade')) {
      const courseId = target.dataset.courseId || '';
      const courseName = target.dataset.course || '';
      const gradeVal = target.value.trim().toUpperCase();
      const nowIso = new Date().toISOString();
      const nextCourses = hooks.getUserCourses().map(c => {
        if ((courseId && c.id === courseId) || (!courseId && c.courseName.toLowerCase() === courseName.toLowerCase())) {
          const updated: UserCourseConfig = { ...c, officialGradeUpdatedAt: nowIso };
          if (gradeVal) updated.officialGrade = gradeVal;
          else delete updated.officialGrade;
          return updated;
        }
        return c;
      });
      await hooks.saveUserCourses(nextCourses, nowIso);
      renderGradeTracker(hooks.getTasks(), hooks);
      hooks.refreshAllViews();
      hooks.syncCloud(hooks.getTasks(), gradeVal ? `Set official grade ${gradeVal}` : 'Cleared official grade');
      hooks.showToast(gradeVal ? `Locked ${courseName || 'course'} grade to ${gradeVal}` : `Cleared official grade for ${courseName || 'course'}`);
      return;
    }
    if (target && (target.id === 'input-target-gpa-val' || target.id === 'input-target-term-gpa')) {
      const val = parseFloat(target.value);
      const mode = (target.dataset.mode || 'term') as 'term' | 'cgpa';
      const curScale = profileGradeScale(hooks.getProfile());
      const maxPts = curScale.length ? Math.max(...curScale.map(s => s.points), 0) || 4 : 4;
      const minPts = maxPts >= 50 ? 40 : 1.0;
      if (!isNaN(val) && val >= minPts && val <= maxPts) {
        const snap = snapTargetGpa(val, mode, hooks);
        const prof = hooks.getProfile() || { universityId: 'uos', updatedAt: new Date().toISOString() };
        if (mode === 'cgpa') {
          prof.targetCgpa = snap.snappedVal;
          if (snap.plannedTermGpa !== undefined) {
            prof.targetTermGpa = snap.plannedTermGpa;
          }
          prof.targetGpaMode = 'cgpa';
        } else {
          prof.targetTermGpa = snap.snappedVal;
          if (snap.projCgpaVal !== undefined) {
            prof.targetCgpa = snap.projCgpaVal;
          }
          prof.targetGpaMode = 'term';
        }
        prof.updatedAt = new Date().toISOString();
        await hooks.saveProfile(prof);
        target.value = snap.snappedVal.toFixed(2);
        lastAdjustedTarget = snap.adjusted ? { requested: val, snapped: snap.snappedVal, mode } : null;
        if (snap.adjusted) {
          hooks.showToast(snap.reason);
        }
        renderGradeTracker(hooks.getTasks(), hooks);
        hooks.renderTasks();
      }
    }
  });

  gradesBody?.addEventListener('keydown', (e) => {
    const target = e.target as HTMLInputElement;
    if (e.key === 'Enter' && target && (target.id === 'input-target-gpa-val' || target.id === 'input-target-term-gpa')) {
      target.blur();
    }
  });

  const select = document.getElementById('select-semester-view') as HTMLSelectElement | null;
  const coursesSelect = document.getElementById('select-courses-semester-view') as HTMLSelectElement | null;
  const onSemesterSelectChange = (sourceEl: HTMLSelectElement) => {
    const val = sourceEl.value || 'active';
    hooks.setSelectedSemesterId(val);
    if (select && select !== sourceEl) select.value = val;
    if (coursesSelect && coursesSelect !== sourceEl) coursesSelect.value = val;
    renderGradeTracker(hooks.getTasks(), hooks);
    hooks.refreshAllViews();
  };
  select?.addEventListener('change', () => onSemesterSelectChange(select));
  coursesSelect?.addEventListener('change', () => onSemesterSelectChange(coursesSelect));

  const autoPartitionBtn = document.getElementById('btn-auto-partition-semesters');
  autoPartitionBtn?.addEventListener('click', async () => {
    const profile = hooks.getProfile();
    const scale = profileGradeScale(profile);
    const res = autoPartitionPastSemesters({
      courses: hooks.getUserCourses(),
      tasks: hooks.getTasks(),
      scale,
      existingSemesters: hooks.getSemesters(),
      mode: 'full'
    });
    if (res.partitionedCoursesCount > 0) {
      await hooks.saveUserCourses(res.activeCourses, new Date().toISOString());
      const savedTasks = await hooks.saveTasks(res.activeTasks);
      await hooks.saveSemesters(res.archivedSemesters);
      await updateSemesterSelector(hooks);
      renderGradeTracker(savedTasks, hooks);
      hooks.refreshAllViews();
    }
  });
}

/** Opens and closes a card; the open state is remembered per card. */
export function wireCollapsible(btnId: string, bodyId: string): void {
  const toggleBtn = document.getElementById(btnId);
  const body = document.getElementById(bodyId);
  if (!toggleBtn || !body) return;
  const key = `bbs_open_${bodyId}`;
  const setOpen = (open: boolean) => {
    body.hidden = !open;
    toggleBtn.setAttribute('aria-expanded', String(open));
  };
  try { setOpen(localStorage.getItem(key) === '1'); } catch { setOpen(false); }
  toggleBtn.addEventListener('click', () => {
    const open = Boolean(body.hidden);
    setOpen(open);
    try { localStorage.setItem(key, open ? '1' : '0'); } catch { /* not saved in this browser */ }
  });
}
