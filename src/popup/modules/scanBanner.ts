import { createStateMachine } from '../../core/stateMachine';
import { isFinancePortalPage } from '../../core/financePageParser';
import { isBuiltInBlackboardHost, isLikelyBlackboardUrl, originPattern } from '../../utils/extension/blackboardSites';
import { resolveLmsAdapter } from '../../adapters/registry';
import { syncLoadedRecipesToRegistry } from '../../adapters/recipeAdapter';
import { getScanStatus, setScanStatus, SCAN_STALE_MS, type ScanStatus } from '../../utils/storage/index';
import { getSvgIcon } from '../../utils/ui/uiCommon';
import { maybeRunFirstScanCalibration } from './calibrationModal';
import { dom, popupActions, popupState } from './state';

export type ScanUiPhase = 'idle' | 'scanning' | 'cancelling' | 'succeeded' | 'failed';

export const scanUiMachine = createStateMachine<
  ScanUiPhase,
  'START' | 'CANCEL' | 'SUCCEED' | 'FAIL' | 'RESET'
>({
  initial: 'idle',
  transitions: {
    idle: { START: 'scanning', SUCCEED: 'succeeded', FAIL: 'failed' },
    scanning: { START: 'scanning', CANCEL: 'cancelling', SUCCEED: 'succeeded', FAIL: 'failed', RESET: 'idle' },
    cancelling: { RESET: 'idle', START: 'scanning' },
    succeeded: { START: 'scanning', RESET: 'idle', SUCCEED: 'succeeded', FAIL: 'failed' },
    failed: { START: 'scanning', RESET: 'idle', SUCCEED: 'succeeded', FAIL: 'failed' }
  }
});

let scanBannerTimer: ReturnType<typeof setTimeout> | null = null;
let scanButtonResetTimer: ReturnType<typeof setTimeout> | null = null;
let scanWatchTimer: ReturnType<typeof setTimeout> | null = null;

function clearBannerTimer() {
  if (scanBannerTimer !== null) {
    clearTimeout(scanBannerTimer);
    scanBannerTimer = null;
  }
}

function clearButtonResetTimer() {
  if (scanButtonResetTimer !== null) {
    clearTimeout(scanButtonResetTimer);
    scanButtonResetTimer = null;
  }
}

function clearWatchTimer() {
  if (scanWatchTimer !== null) {
    clearTimeout(scanWatchTimer);
    scanWatchTimer = null;
  }
}

function clearAllScanTimers() {
  clearBannerTimer();
  clearButtonResetTimer();
  clearWatchTimer();
}

function scheduleScanButtonReset(delayMs: number) {
  clearButtonResetTimer();
  scanButtonResetTimer = setTimeout(() => {
    scanButtonResetTimer = null;
    if (scanUiMachine.matches('scanning')) return;
    resetScanButton();
  }, delayMs);
}

/** True when an interactive or background-synced scan is actively running in the popup UI. */
export function isScanUiActive(): boolean {
  return scanUiMachine.matches('scanning') || Boolean(dom.btnScanTab()?.disabled);
}

export function showScanBanner(
  text: string,
  type: 'active' | 'success' | 'info' | 'warning' = 'active',
  autoHideMs?: number
) {
  const headerScanBanner = dom.headerScanBanner();
  const hsbText = dom.hsbText();
  const hsbIcon = dom.hsbIcon();
  if (!headerScanBanner || !hsbText) return;
  clearBannerTimer();

  const closeBtn = document.getElementById('hsb-close');
  if (closeBtn) {
    closeBtn.title = type === 'active' ? 'Cancel scan' : 'Dismiss';
    closeBtn.setAttribute('aria-label', type === 'active' ? 'Cancel scan' : 'Dismiss notification');
  }

  hsbText.textContent = text;
  headerScanBanner.className = `header-scan-banner is-active is-${type}`;

  const spinner = headerScanBanner.querySelector('.hsb-spinner');
  if (hsbIcon) {
    if (type === 'active') {
      spinner?.classList.add('is-spinning');
      hsbIcon.innerHTML = `<use href="#icon-sparkles"></use>`;
    } else if (type === 'success') {
      spinner?.classList.remove('is-spinning');
      hsbIcon.innerHTML = `<use href="#icon-check"></use>`;
    } else if (type === 'warning') {
      spinner?.classList.remove('is-spinning');
      hsbIcon.innerHTML = `<use href="#icon-urgent"></use>`;
    } else {
      spinner?.classList.remove('is-spinning');
      hsbIcon.innerHTML = `<use href="#icon-sparkles"></use>`;
    }
  }

  if (autoHideMs && autoHideMs > 0) {
    scanBannerTimer = setTimeout(() => {
      scanBannerTimer = null;
      hideScanBanner();
    }, autoHideMs);
  }
}

export function hideScanBanner() {
  const headerScanBanner = dom.headerScanBanner();
  if (!headerScanBanner) return;
  clearBannerTimer();
  headerScanBanner.classList.remove('is-active');
  const spinner = headerScanBanner.querySelector('.hsb-spinner');
  spinner?.classList.remove('is-spinning');
}

export function resetScanButton() {
  clearButtonResetTimer();
  scanUiMachine.send('RESET');
  const btnScanTab = dom.btnScanTab();
  if (!btnScanTab) return;
  btnScanTab.disabled = false;
  btnScanTab.style.background = '';
  btnScanTab.innerHTML = `${getSvgIcon('bolt', 'mr-1')}<span>Scan</span>`;
}

export function stopActiveScan() {
  popupState.scanCancelledByUser = true;
  clearAllScanTimers();
  scanUiMachine.send('CANCEL');
  hideScanBanner();
  resetScanButton();
  try {
    if (chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'ABORT_SCAN' }, () => {
        void chrome.runtime.lastError;
      });
    }
  } catch {}
  setScanStatus({ state: 'done', message: 'Scan cancelled.', newCount: 0 }).catch(() => {});
}

export function renderScanStatus(status: ScanStatus | null) {
  const btnScanTab = dom.btnScanTab();
  if (!status || popupState.scanCancelledByUser || status.message === 'Scan cancelled.') {
    hideScanBanner();
    resetScanButton();
    return;
  }
  const age = Date.now() - new Date(status.updatedAt).getTime();
  clearButtonResetTimer();

  if (status.state === 'running') {
    if (age > SCAN_STALE_MS) {
      hideScanBanner();
      resetScanButton();
      return;
    }
    scanUiMachine.send('START');
    btnScanTab.disabled = true;
    const label = status.total ? 'Parse...' : 'Scan...';
    btnScanTab.innerHTML = `${getSvgIcon(status.total ? 'sparkles' : 'refresh', 'mr-1 is-spinning')}<span>${label}</span>`;
    showScanBanner(status.message, 'active');
    return;
  }

  if (age > 15 * 1000) {
    hideScanBanner();
    resetScanButton();
    return;
  }

  clearWatchTimer();
  if (status.state === 'done') {
    scanUiMachine.send('SUCCEED');
    const added = status.newCount || 0;
    btnScanTab.disabled = false;
    btnScanTab.style.background = '';
    btnScanTab.innerHTML = `${getSvgIcon('check', 'mr-1')}<span>${added > 0 ? `+${added}` : 'Synced'}</span>`;
    const doneMsg = status.message || (added > 0 ? `Scan complete · ${added} new deadline${added > 1 ? 's' : ''} added` : 'Scan complete · All deadlines up to date');
    showScanBanner(doneMsg, 'success', 3500);
    if (added > 0) {
      popupActions.switchView('calendar');
    }
    scheduleScanButtonReset(2200);
  } else if (status.state === 'error') {
    scanUiMachine.send('FAIL');
    btnScanTab.disabled = false;
    btnScanTab.style.background = '';
    btnScanTab.innerHTML = `${getSvgIcon('urgent', 'mr-1')}<span>Failed</span>`;
    showScanBanner(status.message || 'Scan could not complete. Try again.', 'warning', 4000);
    scheduleScanButtonReset(3000);
  } else {
    hideScanBanner();
    resetScanButton();
  }
}

export async function scanActiveTab(fullRescan: boolean = false, refreshDataInBackground: () => Promise<void>) {
  const btnScanTab = dom.btnScanTab();
  popupState.scanCancelledByUser = false;
  clearAllScanTimers();
  scanUiMachine.send('START');

  btnScanTab.disabled = true;
  btnScanTab.style.background = '';
  btnScanTab.innerHTML = `${getSvgIcon('refresh', 'mr-1 is-spinning')}<span>Scan...</span>`;
  showScanBanner(
    fullRescan ? 'Full re-scanning Blackboard stream & courses...' : 'Scanning Blackboard page for deadlines...',
    'active'
  );

  const fail = (message: string) => {
    clearWatchTimer();
    scanUiMachine.send('FAIL');
    btnScanTab.disabled = false;
    btnScanTab.innerHTML = `${getSvgIcon('urgent', 'mr-1')}<span>Error</span>`;
    showScanBanner(message, 'warning', 4500);
    scheduleScanButtonReset(3500);
  };

  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    fail('Background scanner unavailable.');
    return;
  }

  const startedAt = Date.now();

  let activeBbTab: { id: number; url: string } | undefined;

  const runNormalHttpScan = () => {
    chrome.runtime.sendMessage({
      type: 'RUN_HTTP_SCAN',
      fullRescan,
      senderTabId: activeBbTab?.id,
      senderTabUrl: activeBbTab?.url
    }, async res => {
      void chrome.runtime.lastError;
      if (popupState.scanCancelledByUser || res?.message === 'Scan cancelled.') {
        resetScanButton();
        hideScanBanner();
        return;
      }
      if (res && !res.ok && res.message) {
        fail(res.message);
        return;
      }
      const status = await getScanStatus().catch(() => null);
      if (status && new Date(status.updatedAt).getTime() >= startedAt) {
        renderScanStatus(status);
      } else {
        resetScanButton();
        hideScanBanner();
      }
      await refreshDataInBackground();
      if (!status || status.state === 'done') {
        void maybeRunFirstScanCalibration(true);
      }
    });
  };

  const runDirectTabScan = (tabId: number, bannerText: string, defaultDoneMsg: string) => {
    showScanBanner(bannerText, 'active');
    const sendTabScan = () => {
      chrome.tabs.sendMessage(tabId, { type: 'RUN_TAB_SCAN', fullRescan, interactive: true }, async res => {
        void chrome.runtime.lastError;
        if (popupState.scanCancelledByUser || res?.message === 'Scan cancelled.') {
          resetScanButton();
          hideScanBanner();
          return;
        }
        const status = await getScanStatus().catch(() => null);
        if (status && new Date(status.updatedAt).getTime() >= startedAt) {
          renderScanStatus(status);
        } else if (res?.ok) {
          clearWatchTimer();
          scanUiMachine.send('SUCCEED');
          btnScanTab.disabled = false;
          btnScanTab.innerHTML = `${getSvgIcon('check', 'mr-1')}<span>Done</span>`;
          showScanBanner(res.message || defaultDoneMsg, 'success', 4000);
          scheduleScanButtonReset(3500);
        } else {
          resetScanButton();
          hideScanBanner();
        }
        await refreshDataInBackground();
        if (res?.ok || status?.state === 'done') {
          void maybeRunFirstScanCalibration(true);
        }
      });
    };

    chrome.tabs.sendMessage(tabId, { type: 'PING_SCANNER' }, async pingRes => {
      if (chrome.runtime.lastError || !pingRes?.ok) {
        try {
          await chrome.scripting.executeScript({
            target: { tabId, allFrames: true },
            files: ['content.js']
          });
          setTimeout(sendTabScan, 300);
        } catch {
          runNormalHttpScan();
        }
      } else {
        sendTabScan();
      }
    });
    watchScanEnd(startedAt, refreshDataInBackground);
  };

  try {
    const tabs = await chrome.tabs?.query?.({ active: true, currentWindow: true }).catch(() => []) || [];
    const activeTab = tabs[0];
    const isExamTab = Boolean(activeTab?.url && (
      /studentexampage|examschedule|banner.*exam|bannerextensibility|\bexam\b|\bfinal\b/i.test(activeTab.url)
    ));
    const isFinanceTab = Boolean(activeTab?.url && isFinancePortalPage({ href: activeTab.url }));

    if ((isExamTab || isFinanceTab) && activeTab?.id) {
      runDirectTabScan(
        activeTab.id,
        isFinanceTab ? 'Reading payment deadlines from this page...' : 'Reading exam schedule from this page...',
        'Exam schedule scanned.'
      );
      return;
    }

    await syncLoadedRecipesToRegistry().catch(() => {});
    const tabOrigin = activeTab?.url ? (() => { try { return new URL(activeTab.url).origin; } catch { return ''; } })() : '';
    const matchedAdapter = tabOrigin ? resolveLmsAdapter(tabOrigin, activeTab?.url) : null;
    const isPortalTab = Boolean(activeTab?.id && activeTab?.url && (isLikelyBlackboardUrl(activeTab.url) || matchedAdapter));
    if (isPortalTab && activeTab?.id && activeTab?.url) {
      activeBbTab = { id: activeTab.id, url: activeTab.url };
      const parsed = new URL(activeTab.url);
      if (!isBuiltInBlackboardHost(parsed.hostname)) {
        const hasPerm = await chrome.permissions?.contains?.({ origins: [originPattern(parsed.origin)] }).catch(() => false);
        if (!hasPerm) {
          // Scan an un-added LMS portal tab immediately via activeTab access
          const label = matchedAdapter?.name || 'Portal';
          runDirectTabScan(
            activeTab.id,
            `Scanning ${label} page for deadlines & marks...`,
            'Scan complete.'
          );
          return;
        }
      }
    }
  } catch {}

  runNormalHttpScan();
  watchScanEnd(startedAt, refreshDataInBackground);
}

export function watchScanEnd(startedAt: number, refreshDataInBackground: () => Promise<void>) {
  const check = () => {
    scanWatchTimer = null;
    if (popupState.scanCancelledByUser || !scanUiMachine.matches('scanning') || scanButtonResetTimer) return;
    chrome.runtime.sendMessage({ type: 'PING_HTTP_SCANNER' }, async res => {
      if (popupState.scanCancelledByUser || !scanUiMachine.matches('scanning')) return;
      const lost = Boolean(chrome.runtime.lastError) || !res?.ok;
      if (!lost && res.scanning) {
        scanWatchTimer = setTimeout(check, 1500);
        return;
      }
      const status = await getScanStatus().catch(() => null);
      if (popupState.scanCancelledByUser || !scanUiMachine.matches('scanning') || scanButtonResetTimer) return;
      if (status && status.state !== 'running' && new Date(status.updatedAt).getTime() >= startedAt) {
        renderScanStatus(status);
        await refreshDataInBackground();
        if (status.state === 'done') {
          void maybeRunFirstScanCalibration(true);
        }
        return;
      }
      resetScanButton();
      hideScanBanner();
      if (lost) {
        await refreshDataInBackground();
      }
    });
  };
  clearWatchTimer();
  scanWatchTimer = setTimeout(check, 1500);
}

/** Resets in-memory scan UI machine and timers (for isolated unit tests). */
export function resetScanBannerState() {
  clearAllScanTimers();
  popupState.scanCancelledByUser = false;
  scanUiMachine.reset();
}
