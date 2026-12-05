import type { MarkGroupConfig, UiLanguage } from '../../types';
import {
  buildAutoGroupsForDetectedRollups,
  detectUnorganizedRollupMarks,
  nestMarkGroup,
  sanitizeMarkGroups,
  suggestMembersForMarkGroup
} from '../../core/markGroups';
import { setActiveUserCourses } from '../../core/userCourses';
import { buildMarksSummary, formatScore, type MarkRow } from '../../utils/marks/marks';
import { escapeHtml } from '../../utils/ui/uiCommon';
import type { MarksControllerHooks } from '../marksViewController';
import { closeModalEl, openModalEl, registerOverlayCloseHandler } from './overlayController';

interface MarkGroupsModalDeps {
  hooks: MarksControllerHooks;
  renderGradeTracker: (tasks: import('../../types').DeadlineTask[], hooks: MarksControllerHooks) => void;
}

function getDescendantGroupIds(groups: MarkGroupConfig[], rootId: string): Set<string> {
  const out = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const g of groups) {
      if (g.parentGroupId && out.has(g.parentGroupId) && !out.has(g.id)) {
        out.add(g.id);
        added = true;
      }
    }
  }
  return out;
}

function ensureModalHost(): HTMLDivElement {
  let backdrop = document.getElementById('modal-mark-groups') as HTMLDivElement | null;
  if (backdrop) return backdrop;
  backdrop = document.createElement('div');
  backdrop.id = 'modal-mark-groups';
  backdrop.className = 'modal-backdrop hidden';
  backdrop.style.display = 'none';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'mg-modal-title');
  backdrop.innerHTML = `
    <div class="modal-dialog" style="max-width: 420px; width: 100%;">
      <div class="modal-header">
        <h3 id="mg-modal-title" class="modal-title">Organize Mark Groups</h3>
        <button type="button" class="modal-close-btn" id="btn-close-mg-modal" aria-label="Close">✕</button>
      </div>
      <div id="mg-modal-body" class="modal-body" style="padding: 4px 0 2px;"></div>
    </div>
  `;
  document.body.appendChild(backdrop);
  return backdrop;
}

export function initMarkGroupsOrganizer(deps: MarkGroupsModalDeps) {
  const { hooks, renderGradeTracker } = deps;

  const persistCourseGroups = async (courseName: string, nextGroups: MarkGroupConfig[], dismissed?: boolean) => {
    const courses = hooks.getUserCourses().map(c => ({ ...c }));
    const idx = courses.findIndex(c => c.courseName.toLowerCase() === courseName.toLowerCase());
    if (idx === -1) return;
    const clean = sanitizeMarkGroups(nextGroups);
    const nowIso = new Date().toISOString();
    courses[idx] = {
      ...courses[idx],
      markGroups: clean.length > 0 ? clean : undefined,
      ...(dismissed !== undefined ? { markGroupsPromptDismissed: dismissed } : {}),
      markGroupsUpdatedAt: nowIso
    };
    setActiveUserCourses(courses);
    await hooks.saveUserCourses(courses, nowIso);
    renderGradeTracker(hooks.getTasks(), hooks);
    hooks.refreshAllViews();
    hooks.syncCloud(hooks.getTasks(), 'Updated Mark Groups');
  };

  const dismissRollupPrompt = async (courseName: string) => {
    const course = hooks.getUserCourses().find(c => c.courseName.toLowerCase() === courseName.toLowerCase());
    if (!course) return;
    await persistCourseGroups(courseName, course.markGroups || [], true);
  };

  const openMarkGroupsModal = (courseName: string, initialEditGroupId?: string) => {
    const backdrop = ensureModalHost();
    const titleEl = document.getElementById('mg-modal-title');
    const bodyEl = document.getElementById('mg-modal-body');
    const closeBtn = document.getElementById('btn-close-mg-modal');
    if (!bodyEl) return;

    const lang: UiLanguage = hooks.getLanguage ? hooks.getLanguage() : 'en';
    const isAr = lang === 'ar';
    if (titleEl) {
      titleEl.textContent = isAr ? `تنظيم مجموعات الدرجات · ${courseName}` : `Mark Groups · ${courseName}`;
    }

    let editingId: string | null = initialEditGroupId || null;

    const close = () => {
      closeModalEl('modal-mark-groups', backdrop);
    };
    if (closeBtn) closeBtn.onclick = close;
    backdrop.onclick = (ev) => { if (ev.target === backdrop) close(); };

    const renderContent = () => {
      const course = hooks.getUserCourses().find(c => c.courseName.toLowerCase() === courseName.toLowerCase());
      if (!course) { close(); return; }
      const groups = sanitizeMarkGroups(course.markGroups || []);
      const marksSummary = buildMarksSummary(hooks.getTasks(), hooks.getAllSyllabi());
      const courseMarks = marksSummary.courses.find(c => c.courseName.toLowerCase() === courseName.toLowerCase());
      const allMarks: MarkRow[] = courseMarks ? courseMarks.marks : [];
      const detectedRollups = detectUnorganizedRollupMarks(allMarks, groups);
      const editingGroup = editingId ? groups.find(g => g.id === editingId) || null : null;
      const blockedParents = editingGroup ? getDescendantGroupIds(groups, editingGroup.id) : new Set<string>();
      const parentOptions = groups.filter(g => !blockedParents.has(g.id));

      const groupById = new Map(groups.map(g => [g.id, g]));
      const existingHtml = groups.length > 0
        ? `<div class="mg-existing-list">${groups.map(g => {
            const parent = g.parentGroupId ? groupById.get(g.parentGroupId) : null;
            const rollup = g.rollupMarkId ? allMarks.find(m => m.id === g.rollupMarkId || m.gradeSourceId === g.rollupMarkId) : null;
            const meta = [
              parent ? `${isAr ? 'داخل' : 'Inside'}: ${escapeHtml(parent.name)}` : (isAr ? 'مستوى رئيسي' : 'Top-level'),
              g.weight ? `${g.weight}%` : '',
              rollup ? `${isAr ? 'الإجمالي' : 'Rollup'}: ${escapeHtml(rollup.title)}` : '',
              `${g.memberMarkIds.length} ${isAr ? 'عناصر' : 'marks'}`
            ].filter(Boolean).join(' · ');
            return `
              <div class="mg-existing-item" draggable="true" data-gid="${escapeHtml(g.id)}">
                <span class="marks-drag-handle" aria-hidden="true">⋮⋮</span>
                <div class="mg-existing-info">
                  <strong>${escapeHtml(g.name)}</strong>
                  <span class="mg-existing-meta">${meta}</span>
                </div>
                <div class="mg-existing-actions">
                  <button type="button" class="btn-outline-action mg-btn-edit" data-gid="${escapeHtml(g.id)}" style="font-size:10px;padding:2px 7px;min-height:22px;height:auto;">${isAr ? 'تعديل' : 'Edit'}</button>
                  <button type="button" class="btn-outline-action mg-btn-del" data-gid="${escapeHtml(g.id)}" style="font-size:10px;padding:2px 7px;min-height:22px;height:auto;">${isAr ? 'حذف' : 'Delete'}</button>
                </div>
              </div>`;
          }).join('')}</div>`
        : `<div style="font-size:11px;color:var(--text-muted);margin-bottom:10px;">${isAr ? 'لا توجد مجموعات بعد. أنشئ مجموعة (مثل أعمال السنة أو متوسط الكويزات) واختر الدرجات التابعة لها.' : 'No groups yet. Create a group (e.g. Coursework, Quizzes Average, HW Average) and pick the marks that fall under it.'}</div>`;

      const quickHtml = detectedRollups.length > 0 && !editingGroup
        ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
             <span style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">${isAr ? 'إنشاء سريع من درجات الإجمالي المكتشفة:' : 'Quick-fill from detected summary marks:'}</span>
             <button type="button" id="mg-auto-setup" class="btn-outline-action" style="font-size:10px;padding:2px 7px;min-height:22px;height:auto;font-weight:700;">${isAr ? 'تنظيم تلقائي الكل' : 'Auto-Group All'}</button>
           </div>
           <div class="mg-quick-rollups">${detectedRollups.map(m => `<button type="button" class="mg-quick-chip" data-mid="${escapeHtml(m.id)}">+ ${escapeHtml(m.title)}${m.maxScore ? ` (${m.maxScore})` : ''}</button>`).join('')}</div>`
        : '';

      const rollupOpts = [
        `<option value="">${isAr ? 'بدون درجة إجمالية (مجلد تنظيم فقط)' : 'None (organizing folder, children calculate)'}</option>`,
        ...allMarks.map(m => {
          const sel = editingGroup && (editingGroup.rollupMarkId === m.id || (m.gradeSourceId && editingGroup.rollupMarkId === m.gradeSourceId)) ? 'selected' : '';
          const sc = m.status === 'graded' ? ` (${formatScore(m.score, m.maxScore)})` : '';
          return `<option value="${escapeHtml(m.id)}" ${sel}>${escapeHtml(m.title)}${escapeHtml(sc)}</option>`;
        })
      ].join('');

      const parentOpts = [
        `<option value="">${isAr ? 'مستوى رئيسي (بدون مجموعة أب)' : 'Top-level (no parent group)'}</option>`,
        ...parentOptions.map(g => `<option value="${escapeHtml(g.id)}" ${editingGroup?.parentGroupId === g.id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`)
      ].join('');

      const selectedRollupId = editingGroup?.rollupMarkId || '';
      const membersHtml = allMarks.map(m => {
        const checked = editingGroup ? editingGroup.memberMarkIds.includes(m.id) || Boolean(m.gradeSourceId && editingGroup.memberMarkIds.includes(m.gradeSourceId)) : false;
        const isRollup = selectedRollupId && (m.id === selectedRollupId || m.gradeSourceId === selectedRollupId);
        const sc = m.status === 'graded' ? formatScore(m.score, m.maxScore) : m.status;
        return `
          <label class="mg-member-check" data-member-row="${escapeHtml(m.id)}" style="${isRollup ? 'display:none;' : ''}">
            <span class="mg-member-check-left">
              <input type="checkbox" class="mg-member-cb" value="${escapeHtml(m.id)}" ${checked ? 'checked' : ''} />
              <span>${escapeHtml(m.title)}</span>
            </span>
            <span class="mg-member-score">${escapeHtml(sc)}</span>
          </label>`;
      }).join('');

      bodyEl.innerHTML = `
        ${existingHtml}
        ${quickHtml}
        <form id="mg-form" style="display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--surface-border);padding-top:10px;">
          <div style="font-size:11px;font-weight:700;color:var(--text-main);">
            ${editingGroup ? (isAr ? `تعديل المجموعة: ${escapeHtml(editingGroup.name)}` : `Edit Group: ${escapeHtml(editingGroup.name)}`) : (isAr ? 'إضافة مجموعة جديدة' : 'Add New Group')}
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" for="mg-name">${isAr ? 'اسم المجموعة' : 'Group Name'}</label>
            <input id="mg-name" class="form-input" type="text" required placeholder="${isAr ? 'مثال: أعمال السنة / متوسط الكويزات' : 'e.g. Coursework, Quizzes Average, Out of 55'}" value="${escapeHtml(editingGroup?.name || '')}" />
          </div>
          <div style="display:grid;grid-template-columns:1fr 90px;gap:8px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" for="mg-rollup">${isAr ? 'الدرجة الإجمالية (اختياري)' : 'Official Summary / Rollup Mark'}</label>
              <select id="mg-rollup" class="form-select">${rollupOpts}</select>
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label" for="mg-weight">${isAr ? 'الوزن %' : 'Weight %'}</label>
              <input id="mg-weight" class="form-input" type="number" min="0.5" max="100" step="0.5" placeholder="e.g. 55" value="${editingGroup?.weight ?? ''}" />
            </div>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label" for="mg-parent">${isAr ? 'تداخل داخل مجموعة أخرى (اختياري)' : 'Nest Inside Parent Group (optional)'}</label>
            <select id="mg-parent" class="form-select">${parentOpts}</select>
          </div>
          <div class="form-group" style="margin:0;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
              <label class="form-label" style="margin:0;">${isAr ? 'الدرجات التي تندرج تحت هذه المجموعة' : 'Marks Included in This Group'}</label>
              <button type="button" id="mg-smart-pick" class="btn-outline-action" style="font-size:10px;padding:2px 7px;min-height:22px;height:auto;">${isAr ? 'اختيار ذكي' : 'Smart Match'}</button>
            </div>
            <div id="mg-smart-note" style="display:none;font-size:10px;color:var(--text-muted);margin-bottom:4px;"></div>
            <div class="mg-members-checklist">${membersHtml || `<div style="font-size:11px;color:var(--text-muted);">${isAr ? 'لا توجد درجات' : 'No marks available'}</div>`}</div>
          </div>
          <div class="modal-footer" style="display:flex;justify-content:flex-end;gap:6px;padding:10px 0 0;margin-top:4px;border-top:1px solid var(--surface-border);">
            ${editingGroup ? `<button type="button" id="mg-cancel-edit" class="btn-secondary">${isAr ? 'إلغاء التعديل' : 'Cancel Edit'}</button>` : `<button type="button" id="mg-close-btn-footer" class="btn-secondary">${isAr ? 'إغلاق' : 'Close'}</button>`}
            <button type="submit" class="btn-primary" style="font-weight:700;">${editingGroup ? (isAr ? 'حفظ التعديلات' : 'Save Group') : (isAr ? '+ حفظ المجموعة' : '+ Save Group')}</button>
          </div>
        </form>
      `;

      bodyEl.querySelector('#mg-close-btn-footer')?.addEventListener('click', close);

      const nameInput = bodyEl.querySelector<HTMLInputElement>('#mg-name');
      const rollupSel = bodyEl.querySelector<HTMLSelectElement>('#mg-rollup');
      const weightInput = bodyEl.querySelector<HTMLInputElement>('#mg-weight');
      const parentSel = bodyEl.querySelector<HTMLSelectElement>('#mg-parent');

      const syncRollupVisibility = () => {
        const chosen = rollupSel?.value || '';
        bodyEl.querySelectorAll<HTMLElement>('[data-member-row]').forEach(row => {
          const isSame = chosen && row.getAttribute('data-member-row') === chosen;
          row.style.display = isSame ? 'none' : '';
          if (isSame) {
            const cb = row.querySelector<HTMLInputElement>('.mg-member-cb');
            if (cb) cb.checked = false;
          }
        });
      };

      const applySmartPick = () => {
        const gName = (nameInput?.value || '').trim();
        const rId = (rollupSel?.value || '').trim() || undefined;
        const wRaw = parseFloat(weightInput?.value || '');
        const w = Number.isFinite(wRaw) && wRaw > 0 && wRaw <= 100 ? wRaw : undefined;
        const suggestion = suggestMembersForMarkGroup({
          groupName: gName,
          rollupMarkId: rId,
          weight: w,
          marks: allMarks,
          existingGroups: groups,
          editingGroupId: editingGroup?.id
        });
        const pickedSet = new Set(suggestion.memberMarkIds);
        bodyEl.querySelectorAll<HTMLInputElement>('.mg-member-cb').forEach(cb => {
          cb.checked = pickedSet.has(cb.value);
        });
        const noteEl = bodyEl.querySelector<HTMLElement>('#mg-smart-note');
        if (noteEl) {
          noteEl.style.display = 'block';
          const base = isAr ? `تم اختيار ${suggestion.memberMarkIds.length} درجة مطابقة` : `Matched ${suggestion.memberMarkIds.length} item${suggestion.memberMarkIds.length === 1 ? '' : 's'}`;
          noteEl.textContent = suggestion.excludedSummary
            ? `${base} (${isAr ? 'تم استبعاد:' : 'excluded:'} ${suggestion.excludedSummary})`
            : base;
        }
      };

      rollupSel?.addEventListener('change', () => {
        syncRollupVisibility();
        const m = allMarks.find(x => x.id === rollupSel.value);
        if (m) {
          if (nameInput && !nameInput.value.trim()) nameInput.value = m.title;
          if (weightInput && !weightInput.value.trim() && m.maxScore && m.maxScore <= 100) {
            weightInput.value = String(m.maxScore);
          }
          if (!editingGroup) applySmartPick();
        }
      });

      bodyEl.querySelector('#mg-smart-pick')?.addEventListener('click', applySmartPick);

      bodyEl.querySelector('#mg-auto-setup')?.addEventListener('click', async () => {
        const nextGroups = buildAutoGroupsForDetectedRollups(allMarks, groups);
        editingId = null;
        await persistCourseGroups(courseName, nextGroups, true);
        hooks.showToast(isAr ? 'تم إنشاء المجموعات تلقائياً' : 'Auto-grouped detected summary marks');
        renderContent();
      });

      bodyEl.querySelectorAll<HTMLButtonElement>('.mg-quick-chip').forEach(chip => {
        chip.addEventListener('click', () => {
          const mid = chip.getAttribute('data-mid') || '';
          const m = allMarks.find(x => x.id === mid);
          if (!m) return;
          if (nameInput) nameInput.value = m.title.replace(/_/g, ' ');
          if (rollupSel) rollupSel.value = m.id;
          if (weightInput && m.maxScore && m.maxScore <= 100) weightInput.value = String(m.maxScore);
          syncRollupVisibility();
          applySmartPick();
        });
      });

      // Drag existing group cards onto each other to nest inside the modal
      let draggedModalGid: string | null = null;
      bodyEl.querySelectorAll<HTMLElement>('.mg-existing-item[data-gid]').forEach(card => {
        card.addEventListener('dragstart', ev => {
          draggedModalGid = card.getAttribute('data-gid');
          card.classList.add('is-dragging');
          ev.dataTransfer?.setData('text/plain', draggedModalGid || '');
        });
        card.addEventListener('dragend', () => {
          draggedModalGid = null;
          bodyEl.querySelectorAll('.is-dragging, .is-drop-target').forEach(el => el.classList.remove('is-dragging', 'is-drop-target'));
        });
        card.addEventListener('dragover', ev => {
          const targetGid = card.getAttribute('data-gid');
          if (!draggedModalGid || !targetGid || draggedModalGid === targetGid) return;
          ev.preventDefault();
          card.classList.add('is-drop-target');
        });
        card.addEventListener('dragleave', () => card.classList.remove('is-drop-target'));
        card.addEventListener('drop', async ev => {
          ev.preventDefault();
          card.classList.remove('is-drop-target');
          const targetGid = card.getAttribute('data-gid');
          if (!draggedModalGid || !targetGid || draggedModalGid === targetGid) return;
          const next = nestMarkGroup(groups, draggedModalGid, targetGid);
          await persistCourseGroups(courseName, next);
          hooks.showToast(isAr ? 'تم تضمين المجموعة' : 'Nested group updated');
          renderContent();
        });
      });

      bodyEl.querySelectorAll<HTMLButtonElement>('.mg-btn-edit').forEach(btn => {
        btn.addEventListener('click', () => {
          editingId = btn.getAttribute('data-gid') || null;
          renderContent();
        });
      });

      bodyEl.querySelectorAll<HTMLButtonElement>('.mg-btn-del').forEach(btn => {
        btn.addEventListener('click', async () => {
          const gid = btn.getAttribute('data-gid') || '';
          const next = groups
            .filter(g => g.id !== gid)
            .map(g => g.parentGroupId === gid ? { ...g, parentGroupId: undefined } : g);
          if (editingId === gid) editingId = null;
          await persistCourseGroups(courseName, next);
          hooks.showToast(isAr ? 'تم حذف المجموعة' : 'Mark group deleted');
          renderContent();
        });
      });

      bodyEl.querySelector('#mg-cancel-edit')?.addEventListener('click', () => {
        editingId = null;
        renderContent();
      });

      bodyEl.querySelector('#mg-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const name = (nameInput?.value || '').trim();
        if (!name) return;
        const rollupMarkId = (rollupSel?.value || '').trim() || undefined;
        const parentGroupId = (parentSel?.value || '').trim() || undefined;
        const wRaw = parseFloat(weightInput?.value || '');
        const weight = Number.isFinite(wRaw) && wRaw > 0 && wRaw <= 100 ? wRaw : undefined;
        const memberMarkIds = Array.from(bodyEl.querySelectorAll<HTMLInputElement>('.mg-member-cb:checked'))
          .map(cb => cb.value)
          .filter(id => id && id !== rollupMarkId);

        const nextGroup: MarkGroupConfig = {
          id: editingGroup ? editingGroup.id : `mg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          name,
          ...(rollupMarkId ? { rollupMarkId } : {}),
          ...(parentGroupId ? { parentGroupId } : {}),
          ...(weight !== undefined ? { weight } : {}),
          memberMarkIds
        };

        const nextGroups = editingGroup
          ? groups.map(g => g.id === editingGroup.id ? nextGroup : g)
          : [...groups, nextGroup];

        editingId = null;
        await persistCourseGroups(courseName, nextGroups);
        hooks.showToast(isAr ? `تم حفظ المجموعة "${name}"` : `Saved group "${name}"`);
        renderContent();
      });
    };

    renderContent();
    registerOverlayCloseHandler('modal-mark-groups', close);
    openModalEl('modal-mark-groups', backdrop);
  };

  return { openMarkGroupsModal, dismissRollupPrompt, persistCourseGroups };
}
