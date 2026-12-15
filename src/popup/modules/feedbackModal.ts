import { BUILD_INFO } from '../../buildInfo';
import { getCachedProfile } from '../universitySettings';
import { closeModalEl, openModalEl, registerOverlayCloseHandler } from './overlayController';
import { popupActions, popupState } from './state';

const CONTACT_ENDPOINTS = ['https://courseboarder.pages.dev/api/contact'];

const MAX_SCREENSHOT_DATA_URL_LEN = 260000;
const PII_ELEMENT_IDS = new Set([
  'setting-student-name',
  'setting-student-id',
  'student-profile-name',
  'student-profile-id',
  'setting-sync-key',
  'wt-key-display',
  'setting-openrouter-key',
  'setting-ifm-key',
  'setting-custom-ai-key',
  'cal-ai-key-input',
]);

/** Masks emails, sync keys, and institutional IDs before rendering diagnostics or snapshots. */
export function redactFeedbackText(raw: string): string {
  return (raw || '')
    .replace(/\b(?:CBD|BBS)-[A-Z0-9]{6,}\b/gi, '[SYNC-KEY]')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[EMAIL]')
    .replace(/\bU\d{6,}\b/g, '[STUDENT-ID]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[API-KEY]');
}

function activeViewName(): string {
  const activeNav = document.querySelector<HTMLElement>('.nav-tab.active');
  if (activeNav?.dataset.view) return activeNav.dataset.view;
  const activeSection = document.querySelector<HTMLElement>('.view-panel.active');
  return activeSection?.id || 'calendar';
}

/** Collects non-PII diagnostic context (never sync keys, passwords, cookies, or raw grades). */
export function collectFeedbackDiagnostics(): string {
  const profile = getCachedProfile();
  const view = activeViewName();
  const lms = profile?.detectedLmsType || profile?.lmsType || 'auto';
  const preset = profile?.universityId || 'none';
  const theme = document.documentElement.getAttribute('data-theme') || 'light';
  const parts = [
    `v${BUILD_INFO.version || '2.0.0'}`,
    `view=${view}`,
    `lms=${lms}`,
    `preset=${preset}`,
    `lang=${popupState.currentLanguage}`,
    `theme=${theme}`,
    `courses=${popupState.currentUserCourses.length}`,
    `tasks=${popupState.currentTasks.length}`,
    `payments=${popupState.currentPayments.length}`,
  ];
  return parts.join(' | ');
}

function getSafeTextLabel(el: HTMLElement): string {
  if (el.id && PII_ELEMENT_IDS.has(el.id)) return '[REDACTED]';
  if (el.closest('#student-profile-card, .student-identity-banner, .walkthrough-key-display')) {
    return '[REDACTED]';
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.type === 'password' || PII_ELEMENT_IDS.has(el.id)) return '[REDACTED]';
    return redactFeedbackText(el.value || el.placeholder || '');
  }
  if (el instanceof HTMLSelectElement) {
    return el.options[el.selectedIndex]?.text || '';
  }
  const hasChildElements = Array.from(el.childNodes).some(n => n.nodeType === Node.ELEMENT_NODE);
  if (hasChildElements) return '';
  return redactFeedbackText((el.textContent || '').replace(/\s+/g, ' ').trim());
}

/**
 * Renders a privacy-redacted vector snapshot of only the Courseboarder extension popup DOM
 * directly to a local PNG data URL (zero external tab capture or background surveillance).
 */
export function captureSanitizedPopupSnapshot(): string | null {
  try {
    const scale = 0.75;
    const width = 480;
    const height = 600;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.scale(scale, scale);
    const rootStyle = getComputedStyle(document.body);
    ctx.fillStyle = rootStyle.backgroundColor || '#141417';
    ctx.fillRect(0, 0, width, height);

    const nodes = document.querySelectorAll<HTMLElement>(
      'header.header, .nav-tab, .view-panel.active, .view-panel.active .settings-card, .view-panel.active .task-card, .view-panel.active .calendar-day, .view-panel.active button, .view-panel.active input, .view-panel.active select, .view-panel.active h3, .view-panel.active h4, .view-panel.active span, .view-panel.active p, .modal-backdrop:not(.hidden) .modal-dialog, .modal-backdrop:not(.hidden) .modal-dialog *'
    );

    let drawn = 0;
    for (const el of nodes) {
      if (drawn > 260) break;
      if (el.closest('#modal-feedback')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2 || rect.bottom < 0 || rect.top > height) continue;

      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;

      const bg = style.backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
        ctx.fillStyle = bg;
        ctx.fillRect(rect.left, rect.top, rect.width, rect.height);
      }

      const bw = parseFloat(style.borderTopWidth || '0');
      if (bw > 0 && style.borderTopColor && style.borderTopColor !== 'rgba(0, 0, 0, 0)') {
        ctx.strokeStyle = style.borderTopColor;
        ctx.lineWidth = Math.min(bw, 2);
        ctx.strokeRect(rect.left, rect.top, rect.width, rect.height);
      }

      const label = getSafeTextLabel(el);
      if (label) {
        const fontSize = Math.max(8, Math.min(18, parseFloat(style.fontSize || '11')));
        ctx.fillStyle = style.color || '#f4f4f6';
        ctx.font = `${style.fontWeight || '500'} ${fontSize}px sans-serif`;
        ctx.textBaseline = 'middle';
        const maxTextWidth = Math.max(12, rect.width - 8);
        const clipped = label.length > 48 ? `${label.slice(0, 46)}..` : label;
        ctx.fillText(clipped, rect.left + 4, rect.top + rect.height / 2, maxTextWidth);
      }
      drawn++;
    }

    // Try high-compression JPEG first if PNG exceeds limit
    const pngUrl = canvas.toDataURL('image/png');
    if (pngUrl.length <= MAX_SCREENSHOT_DATA_URL_LEN) return pngUrl;
    const jpgUrl = canvas.toDataURL('image/jpeg', 0.82);
    return jpgUrl.length <= MAX_SCREENSHOT_DATA_URL_LEN ? jpgUrl : null;
  } catch {
    return null;
  }
}

export function initFeedbackModal(): void {
  const modal = document.getElementById('modal-feedback');
  if (!modal) return;

  const subjectEl = document.getElementById('feedback-subject') as HTMLInputElement | null;
  const emailEl = document.getElementById('feedback-email') as HTMLInputElement | null;
  const messageEl = document.getElementById('feedback-message') as HTMLTextAreaElement | null;
  const attachCb = document.getElementById('feedback-attach-screenshot') as HTMLInputElement | null;
  const previewWrap = document.getElementById('feedback-preview-wrap');
  const previewImg = document.getElementById('feedback-screenshot-preview') as HTMLImageElement | null;
  const diagEl = document.getElementById('feedback-diagnostics-line');
  const statusEl = document.getElementById('feedback-status');
  const submitBtn = document.getElementById('btn-feedback-submit') as HTMLButtonElement | null;

  let capturedDataUrl: string | null = null;
  let capturedDiagnostics = '';
  let lastMainDataUrl: string | null = null;
  let lastMainDiagnostics = '';

  const settingsToggle = document.getElementById('btn-settings-toggle');
  settingsToggle?.addEventListener('pointerdown', () => {
    const view = activeViewName();
    if (view !== 'view-settings') {
      lastMainDiagnostics = collectFeedbackDiagnostics();
      lastMainDataUrl = captureSanitizedPopupSnapshot();
    }
  });

  const closeModal = () => closeModalEl('modal-feedback', modal);

  const openFeedback = () => {
    capturedDiagnostics = lastMainDiagnostics || collectFeedbackDiagnostics();
    capturedDataUrl = lastMainDataUrl || captureSanitizedPopupSnapshot();
    lastMainDataUrl = null;
    lastMainDiagnostics = '';
    if (diagEl) diagEl.textContent = `Diagnostics: ${capturedDiagnostics}`;
    if (previewImg && previewWrap) {
      if (capturedDataUrl) {
        previewImg.src = capturedDataUrl;
        previewWrap.hidden = false;
      } else {
        previewImg.removeAttribute('src');
        previewWrap.hidden = true;
      }
    }
    if (attachCb) {
      attachCb.checked = Boolean(capturedDataUrl);
      attachCb.disabled = !capturedDataUrl;
    }
    if (statusEl) {
      statusEl.textContent = '';
      statusEl.className = 'feedback-status';
    }
    registerOverlayCloseHandler('modal-feedback', closeModal);
    openModalEl('modal-feedback', modal);
    requestAnimationFrame(() => messageEl?.focus());
  };

  for (const id of ['btn-feedback-toggle', 'btn-settings-feedback']) {
    document.getElementById(id)?.addEventListener('click', openFeedback);
  }
  document.getElementById('btn-close-feedback')?.addEventListener('click', closeModal);
  document.getElementById('btn-feedback-cancel')?.addEventListener('click', closeModal);
  modal.addEventListener('click', e => {
    if (e.target === modal) closeModal();
  });

  attachCb?.addEventListener('change', () => {
    if (previewWrap) previewWrap.style.opacity = attachCb.checked ? '1' : '0.4';
  });

  document.getElementById('form-feedback')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const message = (messageEl?.value || '').trim();
    if (message.length < 4) {
      if (statusEl) {
        statusEl.textContent = 'Please describe what happened (at least 4 characters).';
        statusEl.className = 'feedback-status is-error';
      }
      return;
    }

    if (submitBtn) submitBtn.disabled = true;
    if (statusEl) {
      statusEl.textContent = 'Sending report...';
      statusEl.className = 'feedback-status';
    }

    const payload = {
      type: 'feedback',
      subject: (subjectEl?.value || '').trim() || 'Extension Issue Report',
      email: (emailEl?.value || '').trim(),
      message,
      diagnostics: attachCb?.checked ? capturedDiagnostics : '',
      screenshotDataUrl: attachCb?.checked && capturedDataUrl ? capturedDataUrl : '',
    };

    try {
      let sent = false;
      let lastErr = '';
      for (const endpoint of CONTACT_ENDPOINTS) {
        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.ok) {
            sent = true;
            break;
          }
          lastErr = data?.error || `HTTP ${res.status}`;
        } catch {
          lastErr = 'Network unreachable';
        }
      }

      if (sent) {
        if (subjectEl) subjectEl.value = '';
        if (messageEl) messageEl.value = '';
        closeModal();
        popupActions.showToast('Thank you! Feedback report sent.');
      } else if (statusEl) {
        statusEl.textContent = `Could not send automatically (${lastErr || 'offline'}). Please try again or email via courseboarder.pages.dev/#contact.`;
        statusEl.className = 'feedback-status is-error';
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}
