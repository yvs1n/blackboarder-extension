import {
  deleteSiteRecipe,
  getSiteRecipes,
  normalizeRecipeOrigin,
  saveSiteRecipe,
  syncLoadedRecipesToRegistry,
  type LearnedCandidate,
  type LearnerRole,
  type SiteRecipe
} from '../../adapters';
import type { TabLearnSnapshot } from '../../content/learnObserver';
import {
  getExtraSites,
  normalizeBlackboardOrigin,
  originPattern,
  registerExtraSiteScripts,
  saveExtraSites
} from '../../utils/extension/blackboardSites';
import { esc } from '../../utils/ui/uiCommon';
import { closeModalEl, openModalEl, registerOverlayCloseHandler } from './overlayController';
import { popupActions } from './state';

type WizardStage = 'observe' | 'confirm' | 'done';

const ROLE_ORDER: LearnerRole[] = ['courses', 'deadlines', 'grades', 'announcements'];

const ROLE_PROMPTS: Record<LearnerRole, { question: string; hint: string }> = {
  courses: {
    question: 'Do these look like your enrolled courses?',
    hint: 'Confirming your course list lets Courseboarder learn your portal structure for future semesters too.'
  },
  deadlines: {
    question: 'Do these look like your assignments or deadlines?',
    hint: 'Confirmed dates are added straight to your Calendar and Deadlines tabs.'
  },
  grades: {
    question: 'Do these look like your released marks or grades?',
    hint: 'Confirmed marks automatically sync into Marks and GPA calculation.'
  },
  announcements: {
    question: 'Are these your course announcements or notices?',
    hint: 'Announcement text is parsed locally for dates, quizzes, rooms, and syllabus weights.'
  }
};

function defaultPortalName(host: string): string {
  const firstPart = (host || '').split('.')[0] || 'University';
  const label = firstPart.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  return `${label} Portal`;
}

export async function renderLearnedRecipesList(): Promise<void> {
  const listEl = document.getElementById('learned-recipes-list');
  if (!listEl) return;
  const recipes = await getSiteRecipes().catch(() => [] as SiteRecipe[]);
  if (!recipes.length) {
    listEl.innerHTML = '<div style="font-size: 11px; color: var(--text-muted); margin-top: 8px;">No custom portals taught yet. Open any university LMS tab and launch the Portal Learner above.</div>';
    return;
  }
  listEl.innerHTML = recipes.map(r => {
    const caps = [
      r.courses ? '<span class="lms-cap-pill">Courses</span>' : '',
      r.deadlines ? '<span class="lms-cap-pill">Deadlines</span>' : '',
      r.grades ? '<span class="lms-cap-pill">Grades</span>' : '',
      r.announcements ? '<span class="lms-cap-pill">Announcements</span>' : ''
    ].filter(Boolean).join('');
    return `<div class="lms-learned-row" data-recipe-host="${esc(r.host)}">
      <div class="lms-learned-info">
        <div class="lms-learned-name">${esc(r.name)} <span style="font-weight: 400; color: var(--text-muted);">(${esc(r.host)})</span></div>
        <div class="lms-learned-meta">${caps}</div>
      </div>
      <div class="lms-learned-actions">
        <button type="button" class="btn-secondary btn-lms-scan-recipe" data-host="${esc(r.host)}" style="font-size: 10.5px; padding: 3px 8px;">Scan</button>
        <button type="button" class="grade-scale-remove btn-lms-delete-recipe" data-host="${esc(r.host)}" aria-label="Remove ${esc(r.host)}">✕</button>
      </div>
    </div>`;
  }).join('');
}

export function initLmsWizardModal(): void {
  const modal = document.getElementById('modal-lms-wizard');
  if (!modal) return;

  const originInput = document.getElementById('lms-wizard-origin') as HTMLInputElement | null;
  const countersEl = document.getElementById('lms-learn-counters');
  const errorEl = document.getElementById('lms-wizard-error');

  const stepObserve = document.getElementById('lms-wizard-step-observe');
  const stepConfirm = document.getElementById('lms-wizard-step-confirm');
  const stepDone = document.getElementById('lms-wizard-step-done');

  const roleBadge = document.getElementById('lms-confirm-role-badge');
  const questionEl = document.getElementById('lms-confirm-question');
  const hintEl = document.getElementById('lms-confirm-hint');
  const endpointEl = document.getElementById('lms-confirm-endpoint');
  const templatePill = document.getElementById('lms-confirm-template-pill');
  const previewBox = document.getElementById('lms-confirm-preview');

  const btnStart = document.getElementById('btn-lms-start-observe') as HTMLButtonElement | null;
  const btnAnalyze = document.getElementById('btn-lms-analyze') as HTMLButtonElement | null;
  const btnYes = document.getElementById('btn-lms-confirm-yes') as HTMLButtonElement | null;
  const btnNext = document.getElementById('btn-lms-confirm-next') as HTMLButtonElement | null;
  const btnSkip = document.getElementById('btn-lms-confirm-skip') as HTMLButtonElement | null;
  const btnBackObserve = document.getElementById('btn-lms-back-observe') as HTMLButtonElement | null;
  const btnSaveScan = document.getElementById('btn-lms-save-scan') as HTMLButtonElement | null;
  const nameInput = document.getElementById('input-lms-recipe-name') as HTMLInputElement | null;
  const doneSummaryEl = document.getElementById('lms-done-summary');

  let activeTabId: number | null = null;
  let activeOrigin = '';
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let lastSnapshot: TabLearnSnapshot | null = null;
  let confirmedCourseIds: string[] = [];
  let roleQueue: LearnerRole[] = [];
  let roleCursor = 0;
  let candCursor = 0;
  let chosenByRole: Partial<Record<LearnerRole, LearnedCandidate>> = {};

  const showError = (msg: string) => {
    if (!errorEl) return;
    errorEl.textContent = msg;
    errorEl.style.display = msg ? 'block' : 'none';
  };

  const setStage = (stage: WizardStage) => {
    if (stepObserve) stepObserve.hidden = stage !== 'observe';
    if (stepConfirm) stepConfirm.hidden = stage !== 'confirm';
    if (stepDone) stepDone.hidden = stage !== 'done';
    const order: WizardStage[] = ['observe', 'confirm', 'done'];
    const activeIdx = order.indexOf(stage);
    modal.querySelectorAll<HTMLElement>('[data-lms-step]').forEach((el) => {
      const idx = order.indexOf((el.dataset.lmsStep || 'observe') as WizardStage);
      el.classList.toggle('active', idx === activeIdx);
      el.classList.toggle('completed', idx >= 0 && idx < activeIdx);
    });
  };

  const stopPolling = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const stopTabLearn = (clear = false) => {
    stopPolling();
    if (activeTabId !== null && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'STOP_TAB_LEARN', tabId: activeTabId, clear }, () => {
        void chrome.runtime.lastError;
      });
    }
  };

  const closeWizard = () => {
    stopTabLearn(false);
    closeModalEl('modal-lms-wizard', modal);
  };

  registerOverlayCloseHandler('modal-lms-wizard', closeWizard);
  document.getElementById('btn-close-lms-wizard')?.addEventListener('click', closeWizard);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeWizard();
  });

  const refreshTabLearnState = async (): Promise<TabLearnSnapshot | null> => {
    if (activeTabId === null || typeof chrome === 'undefined' || !chrome.tabs?.sendMessage) return null;
    try {
      const snap = await chrome.tabs.sendMessage(activeTabId, {
        type: 'LEARN_GET_STATE',
        confirmedCourseIds
      }) as TabLearnSnapshot | undefined;
      if (snap) lastSnapshot = snap;
      if (countersEl && snap) {
        const totalCands =
          snap.candidates.courses.length +
          snap.candidates.deadlines.length +
          snap.candidates.grades.length +
          snap.candidates.announcements.length;
        countersEl.textContent = `Captured ${snap.captureCount} API response${snap.captureCount === 1 ? '' : 's'} · Found ${totalCands} candidate source${totalCands === 1 ? '' : 's'}`;
        if (btnAnalyze) btnAnalyze.disabled = totalCands === 0;
      }
      return snap || null;
    } catch {
      return null;
    }
  };

  const renderCurrentCandidate = () => {
    if (!lastSnapshot) return;
    while (roleCursor < roleQueue.length) {
      const role = roleQueue[roleCursor];
      const list = lastSnapshot.candidates[role] || [];
      if (list.length > 0) {
        if (candCursor >= list.length) candCursor = 0;
        const cand = list[candCursor];
        const meta = ROLE_PROMPTS[role];
        if (roleBadge) roleBadge.textContent = `${role.toUpperCase()} (${candCursor + 1}/${list.length})`;
        if (questionEl) questionEl.textContent = meta.question;
        if (hintEl) hintEl.textContent = meta.hint;
        if (endpointEl) endpointEl.textContent = `${cand.sourceKind === 'dom' ? 'Page DOM' : (cand.spec.method || 'GET')} ${cand.endpointLabel}`;
        if (templatePill) templatePill.hidden = !cand.templatedWithCourseId;
        if (btnNext) btnNext.disabled = list.length <= 1;
        if (previewBox) {
          previewBox.innerHTML = cand.previewItems.map(item => `
            <div class="lms-preview-item">
              <span class="lms-preview-title">${esc(item.title)}</span>
              <span class="lms-preview-sub">${esc(item.subtitle || '')}</span>
            </div>
          `).join('');
        }
        return;
      }
      roleCursor++;
      candCursor = 0;
    }

    // Done reviewing all available roles -> Stage 3
    if (nameInput && !nameInput.value.trim()) {
      const host = normalizeRecipeOrigin(activeOrigin) || '';
      nameInput.value = defaultPortalName(host);
    }
    if (doneSummaryEl) {
      const chosenEntries = ROLE_ORDER
        .map(r => (chosenByRole[r] ? `<li><strong>${esc(r.charAt(0).toUpperCase() + r.slice(1))}:</strong> ${esc(chosenByRole[r]!.endpointLabel)}</li>` : ''))
        .filter(Boolean);
      doneSummaryEl.innerHTML = chosenEntries.length
        ? `<ul style="margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 4px;">${chosenEntries.join('')}</ul>`
        : '<div style="color: var(--text-muted);">No sources confirmed yet. Go back and confirm at least one list.</div>';
    }
    if (btnSaveScan) btnSaveScan.disabled = Object.keys(chosenByRole).length === 0;
    setStage('done');
  };

  const openWizard = async () => {
    showError('');
    stopPolling();
    confirmedCourseIds = [];
    chosenByRole = {};
    roleQueue = [];
    roleCursor = 0;
    candCursor = 0;
    lastSnapshot = null;
    if (countersEl) countersEl.textContent = 'Ready to connect your open university portal tab.';
    if (btnAnalyze) btnAnalyze.disabled = true;
    if (nameInput) nameInput.value = '';
    setStage('observe');

    try {
      if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const tab = tabs?.[0];
        if (tab?.url && tab.url.startsWith('https://')) {
          activeTabId = typeof tab.id === 'number' ? tab.id : null;
          activeOrigin = new URL(tab.url).origin;
          if (originInput) originInput.value = activeOrigin;
        }
      }
    } catch {}

    openModalEl('modal-lms-wizard', modal);
  };

  document.getElementById('btn-open-lms-wizard')?.addEventListener('click', () => {
    void openWizard();
  });
  document.getElementById('btn-open-lms-wizard-from-general')?.addEventListener('click', () => {
    void openWizard();
  });

  btnStart?.addEventListener('click', async () => {
    showError('');
    const normalized = normalizeBlackboardOrigin(originInput?.value || '');
    if (!normalized) {
      showError('Enter your portal URL (https://...) or open your portal tab first.');
      return;
    }
    activeOrigin = normalized;
    if (originInput) originInput.value = normalized;

    let granted = false;
    try {
      granted = await chrome.permissions.request({ origins: [originPattern(normalized)] });
    } catch {}
    if (!granted) {
      showError('Browser permission was not granted for that site. Click Start Observing Portal to allow it.');
      return;
    }

    await saveExtraSites([...(await getExtraSites()), normalized]);
    await registerExtraSiteScripts().catch(() => {});

    // Locate tab matching that origin if current active tab differs
    try {
      const tabs = await chrome.tabs.query({ url: [`${normalized}/*`] });
      if (tabs?.[0] && typeof tabs[0].id === 'number') {
        activeTabId = tabs[0].id;
      }
    } catch {}

    if (activeTabId === null) {
      showError('Open a logged-in tab of that portal in your browser first, then click Start Observing Portal.');
      return;
    }

    btnStart.disabled = true;
    try {
      const startRes = await chrome.runtime.sendMessage({
        type: 'START_TAB_LEARN',
        tabId: activeTabId,
        reset: true
      });
      if (!startRes?.ok) {
        showError(startRes?.error || 'Could not start portal observer. Try reloading your portal tab.');
        return;
      }
      if (countersEl) {
        countersEl.textContent = `Observing ${normalized.replace('https://', '')}... Click around Courses, Assignments & Grades in that tab.`;
      }
      await refreshTabLearnState();
      stopPolling();
      pollTimer = setInterval(() => {
        void refreshTabLearnState();
      }, 1200);
    } finally {
      btnStart.disabled = false;
    }
  });

  btnAnalyze?.addEventListener('click', async () => {
    showError('');
    stopPolling();
    const snap = await refreshTabLearnState();
    if (!snap) {
      showError('Could not read candidates from the portal tab.');
      return;
    }
    roleQueue = [...ROLE_ORDER];
    roleCursor = 0;
    candCursor = 0;
    chosenByRole = {};
    setStage('confirm');
    renderCurrentCandidate();
  });

  btnBackObserve?.addEventListener('click', () => {
    showError('');
    setStage('observe');
    stopPolling();
    pollTimer = setInterval(() => {
      void refreshTabLearnState();
    }, 1200);
  });

  btnNext?.addEventListener('click', () => {
    if (!lastSnapshot) return;
    const role = roleQueue[roleCursor];
    const list = lastSnapshot.candidates[role] || [];
    if (list.length > 1) {
      candCursor = (candCursor + 1) % list.length;
      renderCurrentCandidate();
    }
  });

  btnSkip?.addEventListener('click', () => {
    roleCursor++;
    candCursor = 0;
    renderCurrentCandidate();
  });

  btnYes?.addEventListener('click', async () => {
    if (!lastSnapshot) return;
    const role = roleQueue[roleCursor];
    const list = lastSnapshot.candidates[role] || [];
    const cand = list[candCursor];
    if (!cand) return;

    chosenByRole[role] = cand;
    if (role === 'courses' && cand.extractedCourseIds?.length) {
      confirmedCourseIds = cand.extractedCourseIds;
      await refreshTabLearnState();
    }
    roleCursor++;
    candCursor = 0;
    renderCurrentCandidate();
  });

  btnSaveScan?.addEventListener('click', async () => {
    const host = normalizeRecipeOrigin(activeOrigin);
    if (!host) return;
    const modes = Object.values(chosenByRole).map(c => c?.sourceKind).filter(Boolean);
    const hasJson = modes.includes('json_api');
    const hasDom = modes.includes('dom');
    const kind: SiteRecipe['kind'] = hasJson && hasDom ? 'hybrid' : (hasDom ? 'dom' : 'json_api');
    const now = new Date().toISOString();

    const recipe: SiteRecipe = {
      schemaVersion: 1,
      id: `recipe_${host}`,
      host,
      name: (nameInput?.value || '').trim() || defaultPortalName(host),
      kind,
      ...(chosenByRole.courses ? { courses: chosenByRole.courses.spec as SiteRecipe['courses'] } : {}),
      ...(chosenByRole.announcements ? { announcements: chosenByRole.announcements.spec as SiteRecipe['announcements'] } : {}),
      ...(chosenByRole.deadlines ? { deadlines: chosenByRole.deadlines.spec as SiteRecipe['deadlines'] } : {}),
      ...(chosenByRole.grades ? { grades: chosenByRole.grades.spec as SiteRecipe['grades'] } : {}),
      confirmedByUser: true,
      createdAt: now,
      updatedAt: now
    };

    const saved = await saveSiteRecipe(recipe);
    if (!saved) {
      showError('Could not validate portal configuration. Confirm at least one source.');
      return;
    }
    await syncLoadedRecipesToRegistry();
    await registerExtraSiteScripts().catch(() => {});
    stopTabLearn(true);
    closeModalEl('modal-lms-wizard', modal);
    await renderLearnedRecipesList();
    popupActions.showToast(`Connected ${saved.name}. Scanning your portal now...`);

    chrome.runtime.sendMessage({
      type: 'RUN_HTTP_SCAN',
      interactive: true,
      senderTabId: activeTabId ?? undefined,
      senderTabUrl: activeOrigin
    }, () => {
      void chrome.runtime.lastError;
    });
  });

  document.getElementById('learned-recipes-list')?.addEventListener('click', async (e) => {
    const target = e.target as HTMLElement;
    const scanBtn = target.closest('.btn-lms-scan-recipe') as HTMLElement | null;
    if (scanBtn?.dataset.host) {
      const origin = `https://${scanBtn.dataset.host}`;
      popupActions.showToast(`Scanning ${scanBtn.dataset.host}...`);
      chrome.runtime.sendMessage({ type: 'RUN_HTTP_SCAN', interactive: true, senderTabUrl: origin }, () => {
        void chrome.runtime.lastError;
      });
      return;
    }
    const delBtn = target.closest('.btn-lms-delete-recipe') as HTMLElement | null;
    if (delBtn?.dataset.host) {
      await deleteSiteRecipe(delBtn.dataset.host);
      await syncLoadedRecipesToRegistry();
      await registerExtraSiteScripts().catch(() => {});
      await renderLearnedRecipesList();
      popupActions.showToast(`Removed portal ${delBtn.dataset.host}.`);
    }
  });

  void renderLearnedRecipesList();
}
