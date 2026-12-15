import { resolveBlackboardLaunchUrl } from '../../utils/extension/blackboardSites';
import { describeSessionBanner, SESSION_STATUS_KEY, type SessionStatus } from '../../utils/extension/sessionStatus';
import { getSettings } from '../../utils/storage/index';
import { getCachedProfile } from '../universitySettings';
import { maybeRunFirstScanCalibration } from './calibrationModal';
import { closeModalEl, openModalEl, registerOverlayCloseHandler } from './overlayController';
import { popupActions } from './state';

/** Opens the active university's Blackboard tab, or guides "Other university" users to add their LMS address. */
export async function openConfiguredBlackboard(): Promise<void> {
  const url = await resolveBlackboardLaunchUrl(getCachedProfile());
  if (url) {
    try { chrome.tabs.create({ url }); } catch { window.open(url, '_blank', 'noopener'); }
    return;
  }
  popupActions.switchView('settings');
  popupActions.showSettingsPage('general');
  const details = document.getElementById('details-custom-blackboard') as HTMLDetailsElement | null;
  if (details) details.open = true;
  const input = document.getElementById('setting-blackboard-url') as HTMLInputElement | null;
  requestAnimationFrame(() => input?.focus());
  popupActions.showToast('Enter your LMS portal web address to connect.');
}

export async function initWalkthroughModal() {
  const modal = document.getElementById('modal-walkthrough');
  if (!modal) return;
  const btnClose = document.getElementById('btn-close-walkthrough');
  const btnNext = document.getElementById('btn-walkthrough-next');
  const btnBack = document.getElementById('btn-walkthrough-back');
  const btnSkip = document.getElementById('btn-walkthrough-skip');
  const btnReplay = document.getElementById('btn-replay-walkthrough');
  const keyDisplay = document.getElementById('wt-key-display');
  const btnCopyKey = document.getElementById('btn-wt-copy-key');
  const stepButtons = modal.querySelectorAll<HTMLButtonElement>('.walkthrough-step-btn');
  const panes = modal.querySelectorAll<HTMLDivElement>('.walkthrough-pane');

  let currentStep = 1;
  const totalSteps = 3;

  document.getElementById('btn-wt-open-bb')?.addEventListener('click', () => {
    closeModal(true);
    void openConfiguredBlackboard();
  });

  document.getElementById('btn-wt-setup-ai')?.addEventListener('click', () => {
    closeModal(true);
    popupActions.switchView('settings');
    popupActions.showSettingsPage('scanning');
  });

  const settings = await getSettings();
  if (keyDisplay && settings.syncKey) keyDisplay.textContent = settings.syncKey;

  function setStep(step: number) {
    currentStep = Math.max(1, Math.min(totalSteps, step));
    stepButtons.forEach(btn => {
      const s = parseInt(btn.getAttribute('data-step') || '1', 10);
      btn.classList.toggle('active', s === currentStep);
      btn.classList.toggle('completed', s < currentStep);
    });
    panes.forEach(pane => pane.classList.remove('active'));
    document.getElementById(`walkthrough-pane-${currentStep}`)?.classList.add('active');
    if (btnBack) btnBack.style.visibility = currentStep > 1 ? 'visible' : 'hidden';
    if (btnNext) {
      const isAr = (localStorage.getItem('bbs_lang') || 'en') === 'ar';
      btnNext.textContent = currentStep === totalSteps
        ? (isAr ? 'ابدأ الآن' : 'Get Started')
        : (isAr ? '← الخطوة التالية' : 'Next Step →');
    }
  }

  function openModal() {
    if (!modal) return;
    getSettings().then(s => {
      if (keyDisplay && s.syncKey) keyDisplay.textContent = s.syncKey;
    }).catch(() => {});
    setStep(1);
    registerOverlayCloseHandler('modal-walkthrough', () => closeModal(true));
    openModalEl('modal-walkthrough', modal);
  }

  function closeModal(markSeen = true) {
    closeModalEl('modal-walkthrough', modal);
    if (markSeen) {
      try { localStorage.setItem('bbs_walkthrough_seen', 'true'); } catch {}
      void maybeRunFirstScanCalibration(true);
    }
  }

  btnNext?.addEventListener('click', () => {
    if (currentStep < totalSteps) setStep(currentStep + 1);
    else {
      closeModal(true);
      popupActions.showToast('Welcome to Courseboarder! Ready to scan your courses.');
    }
  });
  btnBack?.addEventListener('click', () => { if (currentStep > 1) setStep(currentStep - 1); });
  btnSkip?.addEventListener('click', () => closeModal(true));
  btnClose?.addEventListener('click', () => closeModal(true));
  modal.addEventListener('click', e => { if (e.target === modal) closeModal(true); });
  stepButtons.forEach(btn => btn.addEventListener('click', () => setStep(parseInt(btn.getAttribute('data-step') || '1', 10))));
  btnCopyKey?.addEventListener('click', async () => {
    const s = await getSettings();
    if (s.syncKey) {
      try { await navigator.clipboard.writeText(s.syncKey); popupActions.showToast(`Copied Sync Key: ${s.syncKey}`); } catch { popupActions.showToast(`Sync Key: ${s.syncKey}`); }
    }
  });
  document.getElementById('btn-wt-copy-pairing-link')?.addEventListener('click', () => document.getElementById('btn-copy-pairing-link')?.click());
  btnReplay?.addEventListener('click', openModal);

  if (!localStorage.getItem('bbs_walkthrough_seen')) openModal();
}

export function initSessionBanner() {
  const banner = document.getElementById('session-banner');
  const title = document.getElementById('session-banner-title');
  const text = document.getElementById('session-banner-text');
  const open = document.getElementById('btn-session-open-bb');
  if (!banner) return;
  const render = (status: SessionStatus | null | undefined) => {
    const info = describeSessionBanner(status);
    banner.style.display = info ? 'flex' : 'none';
    if (info) {
      if (title) title.textContent = info.title;
      if (text) text.textContent = info.text;
    }
  };
  try {
    chrome.storage.local.get(SESSION_STATUS_KEY, res => render(res?.[SESSION_STATUS_KEY] as SessionStatus | undefined));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[SESSION_STATUS_KEY]) render(changes[SESSION_STATUS_KEY].newValue as SessionStatus | undefined);
    });
  } catch {}
  open?.addEventListener('click', () => {
    void openConfiguredBlackboard();
  });
}
