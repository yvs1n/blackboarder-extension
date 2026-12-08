import type { ArchivedSemester, StudentProfile, UiLanguage, UserCourseConfig } from '../../types';
import {
  applyTranscriptImports,
  matchTranscriptEntriesToCourses,
  parseTranscriptText,
  type ParsedTranscriptEntry
} from '../../core/transcriptParser';
import { profileGradeScale } from '../../core/studentProfile';
import { getSavedUiLanguage } from '../../core/i18n';
import { escapeHtml } from '../../utils/ui/uiCommon';
import { closeModalEl, openModalEl, registerOverlayCloseHandler } from './overlayController';

export interface TranscriptModalDeps {
  getUserCourses: () => UserCourseConfig[];
  saveUserCourses: (courses: UserCourseConfig[], updatedAt: string) => Promise<void>;
  getSemesters: () => ArchivedSemester[];
  saveSemesters: (semesters: ArchivedSemester[]) => Promise<void>;
  getProfile: () => StudentProfile | null;
  refreshAfterSave: () => Promise<void> | void;
  showToast: (msg: string) => void;
  getLanguage?: () => UiLanguage;
}

const PENDING_TRANSCRIPT_KEY = 'bbs_pending_transcript_preview';

export function initTranscriptModal(deps: TranscriptModalDeps) {
  let parsedEntries: ParsedTranscriptEntry[] = [];

  const getModal = () => document.getElementById('modal-transcript-import');
  const getTextarea = () => document.getElementById('transcript-paste-text') as HTMLTextAreaElement | null;
  const getPreviewWrap = () => document.getElementById('transcript-preview-wrap');
  const getPreviewList = () => document.getElementById('transcript-preview-list');
  const getStatusEl = () => document.getElementById('transcript-import-status');
  const getConfirmBtn = () => document.getElementById('btn-confirm-transcript-save') as HTMLButtonElement | null;
  const getArchiveCheck = () => document.getElementById('transcript-save-unmatched-archived') as HTMLInputElement | null;

  function setStatus(msg: string, isError = false) {
    const el = getStatusEl();
    if (!el) return;
    el.textContent = msg;
    el.style.color = isError ? 'var(--danger, #e53935)' : 'var(--text-muted)';
  }

  function renderPreview() {
    const wrap = getPreviewWrap();
    const list = getPreviewList();
    const confirmBtn = getConfirmBtn();
    const lang = deps.getLanguage ? deps.getLanguage() : getSavedUiLanguage();
    const isAr = lang === 'ar';
    if (!wrap || !list) return;

    if (!parsedEntries.length) {
      wrap.hidden = true;
      wrap.style.display = 'none';
      list.innerHTML = '';
      if (confirmBtn) confirmBtn.disabled = true;
      return;
    }

    const scale = profileGradeScale(deps.getProfile());
    wrap.hidden = false;
    wrap.style.display = 'block';

    list.innerHTML = parsedEntries.map((entry, idx) => {
      const targetBadge = entry.matchedCourseName
        ? `<span class="settings-pill pill-green" style="font-size: 9px; padding: 1px 5px;">${isAr ? 'مساق نشط' : 'Active Course'}</span>`
        : `<span class="settings-pill pill-blue" style="font-size: 9px; padding: 1px 5px;">${escapeHtml(entry.termName)}</span>`;

      const gradeOptions = scale.map(s =>
        `<option value="${escapeHtml(s.letter)}" ${s.letter.toUpperCase() === entry.grade.toUpperCase() ? 'selected' : ''}>${escapeHtml(s.letter)} (${s.points.toFixed(1)})</option>`
      ).join('');
      const hasExact = scale.some(s => s.letter.toUpperCase() === entry.grade.toUpperCase());
      const customOpt = hasExact ? '' : `<option value="${escapeHtml(entry.grade)}" selected>${escapeHtml(entry.grade)}</option>`;

      return `
        <div class="transcript-preview-row" data-idx="${idx}" style="display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 8px; border: 1px solid var(--surface-border); background: var(--surface); margin-bottom: 5px;">
          <label style="display: flex; align-items: flex-start; gap: 7px; flex: 1; min-width: 0; cursor: pointer;">
            <input type="checkbox" class="transcript-entry-check" data-idx="${idx}" ${entry.selected ? 'checked' : ''} style="margin-top: 2px;">
            <div style="display: flex; flex-direction: column; gap: 2px; min-width: 0;">
              <div style="font-size: 11.5px; font-weight: 700; color: var(--text-main); overflow-wrap: anywhere;">
                ${entry.courseCode ? `<span>${escapeHtml(entry.courseCode)}</span> · ` : ''}${escapeHtml(entry.courseTitle)}
              </div>
              <div style="display: flex; align-items: center; gap: 5px; flex-wrap: wrap; font-size: 10px; color: var(--text-muted);">
                ${targetBadge}
                <span>${entry.creditHours} ${isAr ? 'ساعات' : 'cr'}</span>
                ${entry.matchedCourseName ? `<span>→ ${escapeHtml(entry.matchedCourseName)}</span>` : ''}
              </div>
            </div>
          </label>
          <select class="form-select transcript-entry-grade" data-idx="${idx}" aria-label="Grade for ${escapeHtml(entry.courseTitle)}" style="width: 86px; font-size: 11px; padding: 3px 5px; height: 28px; flex-shrink: 0;">
            ${customOpt}${gradeOptions}
          </select>
        </div>
      `;
    }).join('');

    const selectedCount = parsedEntries.filter(e => e.selected).length;
    if (confirmBtn) {
      confirmBtn.disabled = selectedCount === 0;
      confirmBtn.textContent = isAr
        ? `تأكيد وحفظ (${selectedCount})`
        : `Confirm & Save Grades (${selectedCount})`;
    }
  }

  function loadEntries(rawEntries: ParsedTranscriptEntry[], sourceNote: string) {
    const scale = profileGradeScale(deps.getProfile());
    parsedEntries = matchTranscriptEntriesToCourses(rawEntries, deps.getUserCourses(), scale);
    renderPreview();
    if (parsedEntries.length > 0) {
      setStatus(sourceNote);
    } else {
      setStatus('No completed letter grades found yet. Verify your transcript includes grade letters (e.g. A, B+) or paste rows below.', true);
    }
  }

  async function scanOpenBannerTab(): Promise<boolean> {
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
      setStatus('Tab access is unavailable here. Paste your Banner SSB transcript text below.', true);
      return false;
    }
    try {
      setStatus('Looking for an open Banner SSB Academic Transcript tab...');
      const tabs = await chrome.tabs.query({});
      // Prefer active tab in current window, otherwise scan tabs matching university portals
      const sortedTabs = [...tabs].sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)));
      for (const tab of sortedTabs) {
        if (!tab.id || !tab.url || !/^https?:/i.test(tab.url)) continue;
        const res = await new Promise<any>(resolve => {
          try {
            chrome.tabs.sendMessage(tab.id!, { type: 'READ_SSB_TRANSCRIPT' }, r => {
              void chrome.runtime.lastError;
              resolve(r || null);
            });
          } catch {
            resolve(null);
          }
        });
        if (res && Array.isArray(res.entries) && res.entries.length > 0) {
          loadEntries(res.entries, `Found ${res.entries.length} course grade(s) from your open SSB Transcript tab. Please confirm before saving.`);
          return true;
        }
      }
      setStatus('No open Banner SSB Transcript tab with grades was found. Open your SSB Academic Transcript page or paste the transcript text below.', true);
      return false;
    } catch {
      setStatus('Could not read the open tab. Paste your Banner SSB transcript text below.', true);
      return false;
    }
  }

  function closeModal() {
    parsedEntries = [];
    closeModalEl('modal-transcript-import', getModal());
  }

  async function openTranscriptModal() {
    const modal = getModal();
    if (!modal) return;
    parsedEntries = [];
    const ta = getTextarea();
    if (ta) ta.value = '';
    setStatus('');
    renderPreview();
    registerOverlayCloseHandler('modal-transcript-import', closeModal);
    openModalEl('modal-transcript-import', modal);

    // Load pending captured preview if student clicked Scan on Banner SSB Transcript page
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        const stored = await chrome.storage.local.get(PENDING_TRANSCRIPT_KEY) as Record<string, any>;
        const pending = stored?.[PENDING_TRANSCRIPT_KEY];
        if (pending && Array.isArray(pending.entries) && pending.entries.length > 0) {
          await chrome.storage.local.remove(PENDING_TRANSCRIPT_KEY);
          loadEntries(pending.entries, `Loaded ${pending.entries.length} grade(s) scanned from Banner SSB. Review & confirm before saving.`);
          return;
        }
      }
    } catch {}
  }

  document.getElementById('btn-close-transcript-import')?.addEventListener('click', closeModal);
  document.getElementById('btn-cancel-transcript-import')?.addEventListener('click', closeModal);
  getModal()?.addEventListener('click', e => {
    if (e.target === getModal()) closeModal();
  });

  document.getElementById('btn-read-ssb-tab')?.addEventListener('click', () => {
    void scanOpenBannerTab();
  });

  document.getElementById('btn-parse-transcript-text')?.addEventListener('click', () => {
    const raw = getTextarea()?.value || '';
    if (!raw.trim()) {
      setStatus('Paste your Banner SSB transcript text or click Read Open SSB Tab first.', true);
      return;
    }
    const entries = parseTranscriptText(raw);
    loadEntries(entries, `Found ${entries.length} course grade(s). Review & confirm each grade below before saving.`);
  });

  getPreviewList()?.addEventListener('change', e => {
    const target = e.target as HTMLElement;
    const idxStr = target.getAttribute('data-idx');
    if (idxStr === null) return;
    const idx = parseInt(idxStr, 10);
    if (isNaN(idx) || !parsedEntries[idx]) return;

    if (target.classList.contains('transcript-entry-check')) {
      parsedEntries[idx].selected = (target as HTMLInputElement).checked;
      renderPreview();
    } else if (target.classList.contains('transcript-entry-grade')) {
      parsedEntries[idx].grade = (target as HTMLSelectElement).value.trim().toUpperCase();
    }
  });

  getConfirmBtn()?.addEventListener('click', async () => {
    const chosen = parsedEntries.filter(e => e.selected);
    if (!chosen.length) return;
    const scale = profileGradeScale(deps.getProfile());
    const nowIso = new Date().toISOString();
    const res = applyTranscriptImports({
      entries: chosen,
      courses: deps.getUserCourses(),
      semesters: deps.getSemesters(),
      scale,
      saveUnmatchedAsArchived: Boolean(getArchiveCheck()?.checked ?? true),
      nowIso
    });
    if (res.updatedActiveCount > 0) {
      await deps.saveUserCourses(res.updatedCourses, nowIso);
    }
    if (res.addedArchivedTermsCount > 0 || res.archivedSemesters.length !== deps.getSemesters().length || res.updatedActiveCount === 0) {
      await deps.saveSemesters(res.archivedSemesters);
    }
    await deps.refreshAfterSave();
    closeModal();
    const parts: string[] = [];
    if (res.updatedActiveCount > 0) parts.push(`${res.updatedActiveCount} active course grade${res.updatedActiveCount === 1 ? '' : 's'}`);
    if (res.addedArchivedTermsCount > 0) parts.push(`${res.addedArchivedTermsCount} archived term${res.addedArchivedTermsCount === 1 ? '' : 's'}`);
    deps.showToast(parts.length ? `Saved ${parts.join(' & ')} from transcript` : 'Transcript grades confirmed & saved');
  });

  // If the student clicked Scan on an SSB Academic Transcript page right before opening the popup,
  // auto-open the confirmation dialog with the captured preview (without saving until confirmed).
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(PENDING_TRANSCRIPT_KEY).then((stored: Record<string, any>) => {
        const pending = stored?.[PENDING_TRANSCRIPT_KEY];
        if (pending && Array.isArray(pending.entries) && pending.entries.length > 0) {
          void openTranscriptModal();
        }
      }).catch(() => {});
    }
  } catch {}

  return { openTranscriptModal, closeTranscriptModal: closeModal };
}
