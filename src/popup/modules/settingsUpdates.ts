import {
  AUTO_UPDATE_ENABLED_KEY,
  AUTO_UPDATE_STATUS_KEY,
  JUST_UPDATED_KEY,
  POPUP_PORT_NAME,
  SHOW_CHANGELOG_KEY,
  STORE_UPDATE_READY_KEY,
  type AutoUpdateStatus,
  type StoreUpdateCheckResult
} from '../../background/autoUpdate';
import { BUILD_INFO } from '../../buildInfo';
import { createStateMachine } from '../../core/stateMachine';
import { IS_STORE_BUILD } from '../../utils/extension/storeBuild';
import { describeUpdateBanner, ENABLE_UPDATES_HINT, isUpdateStatusFresh } from '../../utils/extension/updateBanner';
import {
  compareSemver,
  EDGE_ADDONS_URL,
  CHROME_WEB_STORE_URL,
  FEEDBACK_URL,
  fetchLiveStoreVersions,
  fetchReleasedVersion,
  GITHUB_REPO_URL,
  GITHUB_ZIP_URL,
  PRIVACY_POLICY_URL,
  storeForBrowser,
  TERMS_OF_SERVICE_URL
} from '../../utils/extension/updateChecker';
import { closeModalEl, openModalEl, registerOverlayCloseHandler } from './overlayController';
import { popupActions } from './state';

const LAST_SEEN_BUILD_KEY = 'bbs_last_seen_build';

export type UpdateActionState = 'idle' | 'checking' | 'applying' | 'restarting';
export type UpdateActionEvent = 'CHECK' | 'APPLY' | 'RESTART' | 'FINISH';

export const updateActionMachine = createStateMachine<UpdateActionState, UpdateActionEvent>({
  initial: 'idle',
  transitions: {
    idle: { CHECK: 'checking', APPLY: 'applying', RESTART: 'restarting' },
    checking: { APPLY: 'applying', FINISH: 'idle' },
    applying: { RESTART: 'restarting', FINISH: 'idle' },
    restarting: { FINISH: 'idle' }
  }
});

export function resetUpdateActionState(): void {
  updateActionMachine.reset();
}

function getChangelogEntries(): string[] {
  const entries = (BUILD_INFO as { changelog?: readonly string[] }).changelog;
  if (Array.isArray(entries) && entries.length > 0) return [...entries];
  return ['Bug fixes and performance improvements.'];
}

function populateChangelogList(listEl: HTMLElement | null, entries: string[]): void {
  if (!listEl) return;
  listEl.replaceChildren(
    ...entries.map(item => {
      const li = document.createElement('li');
      // Match the heading divider ": " (not URL colons like "https://") up to generous heading lengths
      const colonIdx = item.indexOf(': ');
      if (colonIdx > 0 && colonIdx <= 120) {
        const strong = document.createElement('strong');
        strong.style.color = 'var(--text-main)';
        strong.textContent = item.slice(0, colonIdx + 1);
        li.appendChild(strong);
        li.appendChild(document.createTextNode(item.slice(colonIdx + 1)));
      } else {
        li.textContent = item;
      }
      return li;
    })
  );
}

function initChangelogUiAndModal(): void {
  const entries = getChangelogEntries();
  const versionLabel = `v${BUILD_INFO.version}`;

  const settingsVer = document.getElementById('ext-changelog-version');
  const settingsCommit = document.getElementById('ext-changelog-commit-summary');
  const settingsList = document.getElementById('ext-settings-changelog-list');
  if (settingsVer) settingsVer.textContent = versionLabel;
  if (settingsCommit) settingsCommit.textContent = `Highlights in Courseboarder ${versionLabel}`;
  populateChangelogList(settingsList, entries);

  const modalVer = document.getElementById('changelog-modal-version');
  const modalSub = document.getElementById('changelog-modal-subtitle');
  const modalCommit = document.getElementById('changelog-modal-commit');
  const modalList = document.getElementById('changelog-modal-list');
  if (modalVer) modalVer.textContent = versionLabel;
  if (modalSub) modalSub.textContent = `Courseboarder ${versionLabel} is ready to use`;
  if (modalCommit) modalCommit.textContent = "What's new in this update:";
  populateChangelogList(modalList, entries);

  const changelogModal = document.getElementById('modal-changelog');
  const closeChangelog = () => closeModalEl('modal-changelog', changelogModal);
  if (changelogModal) {
    registerOverlayCloseHandler('modal-changelog', closeChangelog);
    document.getElementById('btn-close-changelog-modal')?.addEventListener('click', closeChangelog);
    document.getElementById('btn-dismiss-changelog-modal')?.addEventListener('click', closeChangelog);
    changelogModal.addEventListener('click', e => {
      if (e.target === changelogModal) closeChangelog();
    });
  }

  const showChangelogInput = document.getElementById('setting-show-changelog') as HTMLInputElement | null;
  let localShowPref = true;
  try { localShowPref = localStorage.getItem(SHOW_CHANGELOG_KEY) !== 'false'; } catch {}
  if (showChangelogInput) {
    showChangelogInput.checked = localShowPref;
    try {
      chrome.storage?.local?.get([SHOW_CHANGELOG_KEY], res => {
        if (typeof res?.[SHOW_CHANGELOG_KEY] === 'boolean') {
          showChangelogInput.checked = res[SHOW_CHANGELOG_KEY];
          try { localStorage.setItem(SHOW_CHANGELOG_KEY, String(res[SHOW_CHANGELOG_KEY])); } catch {}
        }
      });
    } catch {}
    showChangelogInput.addEventListener('change', () => {
      const checked = showChangelogInput.checked;
      try { localStorage.setItem(SHOW_CHANGELOG_KEY, String(checked)); } catch {}
      try { chrome.storage?.local?.set({ [SHOW_CHANGELOG_KEY]: checked }); } catch {}
    });
  }

  const checkPostUpdateChangelog = async () => {
    if (!changelogModal || !BUILD_INFO.build) return;
    let prevSeenBuild: string | null = null;
    let walkthroughSeen = false;
    try {
      prevSeenBuild = localStorage.getItem(LAST_SEEN_BUILD_KEY);
      walkthroughSeen = Boolean(localStorage.getItem('bbs_walkthrough_seen'));
      localStorage.setItem(LAST_SEEN_BUILD_KEY, BUILD_INFO.build);
    } catch {}

    let justUpdated: unknown = null;
    let storageShowPref: unknown = undefined;
    try {
      const res = await new Promise<Record<string, any>>(resolve => {
        if (!chrome.storage?.local?.get) { resolve({}); return; }
        chrome.storage.local.get([JUST_UPDATED_KEY, SHOW_CHANGELOG_KEY], r => resolve(r || {}));
      });
      justUpdated = res[JUST_UPDATED_KEY];
      storageShowPref = res[SHOW_CHANGELOG_KEY];
      if (justUpdated) chrome.storage.local.remove(JUST_UPDATED_KEY);
    } catch {}

    const showEnabled = typeof storageShowPref === 'boolean' ? storageShowPref : localShowPref;
    const buildChanged = Boolean(prevSeenBuild && prevSeenBuild !== BUILD_INFO.build);
    if ((Boolean(justUpdated) || buildChanged) && showEnabled && walkthroughSeen) {
      openModalEl('modal-changelog', changelogModal);
    }
  };
  void checkPostUpdateChangelog();
}

export function initExtensionUpdateSystem() {
  const versionBadge = document.getElementById('ext-version-badge');
  const localCommitEl = document.getElementById('ext-local-commit');
  const localDateEl = document.getElementById('ext-local-date');
  const updateBanner = document.getElementById('ext-update-banner');
  const commitBadge = document.getElementById('eub-commit-badge');
  const bannerTitle = document.getElementById('eub-title');
  const bannerDesc = document.getElementById('eub-desc');
  const btnDismiss = document.getElementById('btn-ext-update-dismiss');
  const btnLater = document.getElementById('btn-ext-update-later');
  const btnApplyUpdateBanner = document.getElementById('btn-ext-apply-update');
  const btnApplyUpdateSettings = document.getElementById('btn-apply-update-settings');
  const btnDownloadBanner = document.getElementById('btn-ext-download-update');
  const btnReloadBanner = document.getElementById('btn-ext-reload');
  const btnCheckManual = document.getElementById('btn-check-ext-update');
  const btnReloadSettings = document.getElementById('btn-reload-ext-settings');
  const btnDownloadSettings = document.getElementById('btn-download-ext-zip');
  const btnOpenGithub = document.getElementById('btn-open-github-repo');
  const statusPill = document.getElementById('ext-update-status-pill');
  const statusDesc = document.getElementById('ext-update-status-desc');
  const autoUpdateInput = document.getElementById('setting-auto-update') as HTMLInputElement | null;
  const migrationBanner = document.getElementById('cws-migration-banner');
  const migrationCard = document.getElementById('card-cws-migration');

  const openUrl = (url: string) => {
    try { if (chrome.tabs?.create) { chrome.tabs.create({ url }); return; } } catch {}
    window.open(url, '_blank');
  };

  document.getElementById('btn-open-feedback')?.addEventListener('click', () => openUrl(FEEDBACK_URL));
  document.getElementById('btn-open-privacy')?.addEventListener('click', () => openUrl(PRIVACY_POLICY_URL));
  document.getElementById('btn-open-terms')?.addEventListener('click', () => openUrl(TERMS_OF_SERVICE_URL));

  if (versionBadge) versionBadge.textContent = 'v' + BUILD_INFO.version;
  initChangelogUiAndModal();
  if (IS_STORE_BUILD) {
    const store = storeForBrowser();
    const card = document.getElementById('card-extension-updates');
    const subtitle = card?.querySelector('.settings-card-subtitle');
    if (subtitle) subtitle.textContent = `Automatic updates via ${store.name}, or check and apply now.`;
    if (statusPill) {
      statusPill.textContent = store.shortName;
      statusPill.className = 'settings-pill pill-green';
    }
    if (statusDesc) statusDesc.textContent = `Installed version: v${BUILD_INFO.version}. Click Check for Update to download and install the latest ${store.shortName} release immediately.`;
    autoUpdateInput?.closest('.toggle-control-row')?.remove();
    migrationBanner?.remove();
    migrationCard?.remove();
    updateBanner?.remove();
    [btnDownloadSettings, btnOpenGithub].forEach(b => b?.remove());

    if (btnApplyUpdateSettings) {
      btnApplyUpdateSettings.style.display = 'none';
      const applySpan = btnApplyUpdateSettings.querySelector('span');
      if (applySpan) applySpan.textContent = 'Install & Reload';
    }

    const triggerStoreReload = () => {
      popupActions.showToast('Applying update and reloading Courseboarder...');
      setTimeout(() => {
        try { chrome.runtime.reload(); } catch {}
      }, 150);
    };

    try {
      chrome.storage?.local?.get(STORE_UPDATE_READY_KEY, res => {
        const ready = res?.[STORE_UPDATE_READY_KEY] as { version?: string } | undefined;
        if (ready && (!ready.version || ready.version !== BUILD_INFO.version)) {
          if (statusPill) {
            statusPill.textContent = `Update v${ready.version || 'ready'}`;
            statusPill.className = 'settings-pill pill-blue';
          }
          if (statusDesc) statusDesc.textContent = `Update${ready.version ? ` v${ready.version}` : ''} downloaded from ${store.shortName}. Click Install & Reload to switch to it now.`;
          if (btnApplyUpdateSettings) btnApplyUpdateSettings.style.display = '';
        }
      });
    } catch {}

    btnApplyUpdateSettings?.addEventListener('click', triggerStoreReload);
    btnReloadSettings?.addEventListener('click', triggerStoreReload);

    btnCheckManual?.addEventListener('click', async () => {
      if (!updateActionMachine.send('CHECK')) return;
      const span = btnCheckManual.querySelector('span');
      if (span) span.textContent = 'Checking Store...';
      btnCheckManual.setAttribute('disabled', 'true');
      try {
        const res = await new Promise<{ ok: boolean; result?: StoreUpdateCheckResult }>((resolve) => {
          try {
            chrome.runtime.sendMessage({ type: 'CHECK_STORE_UPDATE' }, r => {
              if (chrome.runtime.lastError || !r) resolve({ ok: false });
              else resolve(r);
            });
          } catch {
            resolve({ ok: false });
          }
        });
        const r = res?.result;
        let liveVer: string | undefined;
        let releasedVer: string | undefined;
        if (r?.status !== 'update_available') {
          const [stores, released] = await Promise.all([
            fetchLiveStoreVersions().catch(() => null),
            fetchReleasedVersion().catch(() => null)
          ]);
          liveVer = stores?.[store.key] ? String(stores[store.key]) : undefined;
          releasedVer = released || undefined;
        }
        const storeNewer = Boolean(liveVer && compareSemver(liveVer, BUILD_INFO.version) > 0);
        const releasedNewer = Boolean(releasedVer && compareSemver(releasedVer, BUILD_INFO.version) > 0);

        if (r?.status === 'update_available') {
          if (statusPill) {
            statusPill.textContent = `Installing ${r.version ? 'v' + r.version : 'update'}...`;
            statusPill.className = 'settings-pill pill-blue';
          }
          if (statusDesc) statusDesc.textContent = `Downloading ${r.version ? 'v' + r.version : 'new version'} from ${store.shortName} and reloading...`;
          if (btnApplyUpdateSettings) btnApplyUpdateSettings.style.display = '';
          popupActions.showToast(`Downloading ${r.version ? 'v' + r.version : 'update'} from ${store.shortName}...`);
          // Chrome downloads the update in background after requestUpdateCheck returns update_available
          setTimeout(() => {
            try { chrome.runtime.reload(); } catch {}
          }, 1800);
        } else if (storeNewer) {
          if (statusPill) {
            statusPill.textContent = `v${liveVer} Live`;
            statusPill.className = 'settings-pill pill-blue';
          }
          if (statusDesc) statusDesc.textContent = `v${liveVer} is live on ${store.shortName} (you have v${BUILD_INFO.version}). Opening ${store.shortName} or update in chrome://extensions.`;
          popupActions.showToast(`v${liveVer} is live on ${store.shortName} — update via extensions page.`);
          openUrl(store.url);
        } else if (releasedNewer) {
          if (statusPill) {
            statusPill.textContent = `v${releasedVer} Pending`;
            statusPill.className = 'settings-pill pill-orange';
          }
          if (statusDesc) statusDesc.textContent = `v${releasedVer} has been released on GitHub and is awaiting ${store.shortName} approval. Your installed v${BUILD_INFO.version} will update automatically once approved.`;
          popupActions.showToast(`v${releasedVer} is released and waiting for ${store.shortName} review.`);
        } else if (r?.status === 'throttled') {
          if (statusPill) {
            statusPill.textContent = 'Checked Recently';
            statusPill.className = 'settings-pill pill-gray';
          }
          if (statusDesc) statusDesc.textContent = `${store.shortName} throttled repeat checks briefly. Your extension updates automatically, or retry in a few minutes.`;
          popupActions.showToast('Checked store recently — try again in a few minutes.');
        } else if (r?.status === 'unsupported') {
          if (statusDesc) statusDesc.textContent = `Direct store check isn't supported in this browser. Opening ${store.shortName} listing to check v${BUILD_INFO.version}.`;
          popupActions.showToast(`Updates install automatically via ${store.shortName}.`);
          openUrl(store.url);
        } else {
          if (statusPill) {
            statusPill.textContent = 'Up to Date';
            statusPill.className = 'settings-pill pill-green';
          }
          if (statusDesc) statusDesc.textContent = `Installed v${BUILD_INFO.version} is already the latest approved release on ${store.shortName}.`;
          popupActions.showToast(`You are on the latest ${store.shortName} release (v${BUILD_INFO.version}).`);
        }
      } finally {
        updateActionMachine.send('FINISH');
        btnCheckManual.removeAttribute('disabled');
        if (span) span.textContent = 'Check for Update';
      }
    });
    return;
  }

  // Unpacked GitHub build: guide existing users to migrate smoothly to their browser's store without data loss
  const MIGRATION_DISMISSED_KEY = 'bbs_dismissed_cws_migration';
  const applyStoreBranding = (braveDetected = false) => {
    const activeStore = storeForBrowser(undefined, braveDetected);
    const storeUrl = activeStore.url || CHROME_WEB_STORE_URL || EDGE_ADDONS_URL;
    const bannerPill = document.getElementById('cws-banner-pill');
    const bannerTitle = document.getElementById('cws-banner-title');
    const bannerStep2 = document.getElementById('cws-banner-step2');
    const bannerCta = document.getElementById('cws-banner-store-label');
    if (bannerPill) bannerPill.textContent = activeStore.shortName;
    if (bannerTitle) bannerTitle.textContent = `Courseboarder is now on ${activeStore.name}`;
    if (bannerStep2) bannerStep2.textContent = `Install from ${activeStore.shortName} for automatic ${activeStore.browserName} updates`;
    if (bannerCta) bannerCta.textContent = `Get on ${activeStore.shortName}`;

    const cardTitle = document.getElementById('cws-card-title');
    const cardStep2 = document.getElementById('cws-card-step2');
    const cardExtCode = document.getElementById('cws-card-ext-code');
    const cardCta = document.getElementById('cws-card-store-label');
    if (cardTitle) cardTitle.textContent = `Switch to ${activeStore.name}`;
    if (cardStep2) cardStep2.textContent = `Install Courseboarder from ${activeStore.name} (${activeStore.browserName}).`;
    if (cardExtCode) cardExtCode.textContent = activeStore.extensionsUrl;
    if (cardCta) cardCta.textContent = `Get on ${activeStore.shortName}`;
    return storeUrl;
  };
  let storeUrl = applyStoreBranding(false);
  try {
    const braveApi = (navigator as Navigator & { brave?: { isBrave?: () => Promise<boolean> } }).brave;
    if (braveApi?.isBrave) {
      braveApi.isBrave().then(isBr => {
        if (isBr) storeUrl = applyStoreBranding(true);
      }).catch(() => {});
    }
  } catch {}
  if (migrationCard) migrationCard.style.display = 'block';
  const triggerBackup = () => document.getElementById('btn-backup-json')?.click();
  document.getElementById('btn-cws-migration-backup')?.addEventListener('click', triggerBackup);
  document.getElementById('btn-cws-banner-backup')?.addEventListener('click', triggerBackup);
  document.getElementById('btn-cws-migration-store')?.addEventListener('click', () => openUrl(storeUrl));
  document.getElementById('btn-cws-banner-store')?.addEventListener('click', () => openUrl(storeUrl));
  const dismissMigrationBanner = () => {
    if (migrationBanner) migrationBanner.style.display = 'none';
    try { localStorage.setItem(MIGRATION_DISMISSED_KEY, BUILD_INFO.version || '1.8.35'); } catch {}
  };
  document.getElementById('btn-cws-banner-dismiss')?.addEventListener('click', dismissMigrationBanner);
  document.getElementById('btn-cws-banner-later')?.addEventListener('click', dismissMigrationBanner);
  try {
    if (migrationBanner && localStorage.getItem(MIGRATION_DISMISSED_KEY) !== (BUILD_INFO.version || '1.8.35')) {
      migrationBanner.style.display = 'flex';
    }
  } catch {}
  if (localCommitEl) localCommitEl.textContent = BUILD_INFO.shortCommit;
  if (localDateEl) {
    const d = new Date(BUILD_INFO.timestamp);
    localDateEl.textContent = isNaN(d.getTime()) ? 'latest build' : d.toLocaleDateString();
  }

  try { chrome.runtime.connect({ name: POPUP_PORT_NAME }); } catch {}

  const DISMISSED_KEY = 'bbs_dismissed_update_build';
  const ENABLE_HINT = ENABLE_UPDATES_HINT;
  let shownStatus: AutoUpdateStatus | null = null;
  let autoUpdatePref = true;
  const downloadUpdatePackage = () => openUrl(GITHUB_ZIP_URL);
  const setLabel = (btn: HTMLElement | null, text: string) => {
    const span = btn?.querySelector('span');
    if (span) span.textContent = text;
  };
  const setPill = (text: string, color: 'green' | 'blue' | 'orange' | 'gray') => {
    if (!statusPill) return;
    statusPill.textContent = text;
    statusPill.className = `settings-pill pill-${color}`;
  };
  const showBanner = (title: string, desc: string, primary: 'download' | 'restart' | 'update' | 'none', dismissible = true) => {
    if (!updateBanner) return;
    updateBanner.style.display = 'flex';
    if (commitBadge) commitBadge.textContent = shownStatus?.remoteShortCommit || shownStatus?.remoteBuild || 'new';
    if (bannerTitle) bannerTitle.textContent = title;
    if (bannerDesc) bannerDesc.textContent = desc;
    if (btnApplyUpdateBanner) btnApplyUpdateBanner.style.display = primary === 'update' ? '' : 'none';
    if (btnDownloadBanner) btnDownloadBanner.style.display = primary === 'download' ? '' : 'none';
    if (btnReloadBanner) {
      btnReloadBanner.style.display = (primary === 'none' || primary === 'update') ? 'none' : '';
      btnReloadBanner.className = primary === 'restart' ? 'btn-eub-primary' : 'btn-eub-secondary';
    }
    setLabel(btnReloadBanner, primary === 'restart' ? 'Restart now' : 'Reload');
    if (btnLater) btnLater.style.display = dismissible ? '' : 'none';
    if (btnDismiss) btnDismiss.style.display = dismissible ? '' : 'none';
  };
  const hideBanner = () => { if (updateBanner) updateBanner.style.display = 'none'; };

  const render = (status: AutoUpdateStatus | null, manual: boolean) => {
    shownStatus = status;
    const installed = `build ${BUILD_INFO.build || 'dev'} (${BUILD_INFO.shortCommit})`;
    if (!status) { setPill('Checking...', 'blue'); return; }
    const remoteNote = status.remoteMessage ? ` - "${status.remoteMessage}"` : '';
    const dismissedBuild = (() => { try { return localStorage.getItem(DISMISSED_KEY); } catch { return null; } })();
    const banner = describeUpdateBanner(status, manual ? null : dismissedBuild);
    if (banner) showBanner(banner.title, banner.desc, banner.primary, banner.dismissible);
    else hideBanner();

    if (btnApplyUpdateSettings) btnApplyUpdateSettings.style.display = 'none';
    switch (status.state) {
      case 'updated':
        setPill('Restart pending', 'blue');
        if (statusDesc) statusDesc.textContent = `A new version${remoteNote} was installed. Courseboarder restarts into it when you close this window. Your data stays intact.`;
        break;
      case 'update-available':
        setPill('Update Available', 'orange');
        if (btnApplyUpdateSettings) btnApplyUpdateSettings.style.display = status.helperInstalled ? '' : 'none';
        if (statusDesc) {
          statusDesc.textContent = status.helperInstalled
            ? `A new version${remoteNote} is on GitHub. Click Update Now to download and install. Your data stays intact.`
            : `A new version${remoteNote} is on GitHub. To install it and every future update automatically, ${ENABLE_HINT}.`;
        }
        break;
      case 'dev-checkout':
        setPill('Update waiting', 'orange');
        if (statusDesc) statusDesc.textContent = `Git clone: a new version${remoteNote} is on GitHub but was not pulled automatically. ${status.error || 'Run git pull.'}`;
        break;
      case 'offline':
        setPill('Offline', 'gray');
        if (statusDesc) statusDesc.textContent = `Could not reach GitHub. Installed ${installed}; Courseboarder checks again in 15 minutes.`;
        break;
      case 'error':
        setPill('Update failed', 'orange');
        if (statusDesc) statusDesc.textContent = `The automatic update failed (${status.error || 'unknown error'}). It retries every 15 minutes, or ${ENABLE_HINT} to update by hand.`;
        break;
      default:
        setPill('Up to Date', 'green');
        if (statusDesc) {
          statusDesc.textContent = status.helperInstalled
            ? (autoUpdatePref
              ? `Automatic updates are on. You have the latest version (${installed}).`
              : `Automatic updates are paused. You have the latest version (${installed}).`)
            : `You have the latest version (${installed}). Automatic updates are off: ${ENABLE_HINT} to turn them on.`;
        }
    }
  };

  const askBackground = (type: 'RUN_AUTO_UPDATE' | 'GET_AUTO_UPDATE_STATUS'): Promise<AutoUpdateStatus | null> =>
    new Promise(resolve => {
      try {
        chrome.runtime.sendMessage({ type }, res => {
          if (chrome.runtime.lastError) resolve(null);
          else resolve(res?.ok ? (res.status as AutoUpdateStatus) || null : null);
        });
      } catch {
        resolve(null);
      }
    });

  const applyUpdateNow = async (btn: HTMLElement | null) => {
    if (!updateActionMachine.send('APPLY')) return;
    if (btn) {
      btn.setAttribute('disabled', 'true');
      const span = btn.querySelector('span');
      if (span) span.textContent = 'Updating...';
    }
    popupActions.showToast('Updating Courseboarder... Please wait');
    try {
      const res = await new Promise<{ ok: boolean; status?: AutoUpdateStatus; error?: string }>(resolve => {
        try {
          chrome.runtime.sendMessage({ type: 'APPLY_UPDATE' }, r => {
            if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
            else resolve(r || { ok: false });
          });
        } catch (err) {
          resolve({ ok: false, error: String(err) });
        }
      });
      if (btn) {
        btn.removeAttribute('disabled');
        const span = btn.querySelector('span');
        if (span) {
          if (btn.id === 'btn-check-ext-update') span.textContent = 'Check for Updates';
          else if (btn.id === 'btn-ext-apply-update') span.textContent = 'Update now';
          else span.textContent = 'Update Now';
        }
      }
      if (res?.ok && res.status) {
        render(res.status, true);
        if (res.status.state === 'updated') {
          updateActionMachine.send('RESTART');
          if (btn) {
            btn.setAttribute('disabled', 'true');
            const span = btn.querySelector('span');
            if (span) span.textContent = 'Restarting...';
          }
          popupActions.showToast('Update installed! Restarting Courseboarder...');
          setTimeout(() => {
            try {
              chrome.runtime.reload();
            } catch {
              /* ignore if background worker already initiated reload */
            }
          }, 120);
          return;
        } else if (res.status.state === 'up-to-date') {
          popupActions.showToast('Courseboarder is already up to date!');
        } else if (res.status.state === 'error' || res.status.state === 'dev-checkout') {
          popupActions.showToast(res.status.error || 'Update failed. Check Settings > Updates.');
        } else if (res.status.state === 'update-available' && !res.status.helperInstalled) {
          popupActions.showToast('Auto-updater is not connected. Run update.bat in your Courseboarder folder.');
        }
      } else if (res?.error && /message port closed/i.test(res.error)) {
        updateActionMachine.send('RESTART');
        popupActions.showToast('Update installed! Restarting Courseboarder...');
        return;
      } else {
        popupActions.showToast(res?.error || 'Update failed. Check Settings or update manually.');
      }
    } finally {
      if (updateActionMachine.state() !== 'restarting') {
        updateActionMachine.send('FINISH');
      }
    }
  };

  const performCheck = async (manual: boolean) => {
    if (manual && !updateActionMachine.send('CHECK')) return;
    if (manual) {
      setPill('Checking...', 'blue');
      if (statusDesc) statusDesc.textContent = 'Checking GitHub for a newer version...';
      if (btnCheckManual) {
        btnCheckManual.setAttribute('disabled', 'true');
        setLabel(btnCheckManual, 'Checking...');
      }
    }
    try {
      const status = await askBackground('RUN_AUTO_UPDATE');
      if (status) {
        render(status, manual);
        if (manual) {
          switch (status.state) {
            case 'update-available':
              if (status.helperInstalled) {
                await applyUpdateNow(btnCheckManual);
                return;
              }
              popupActions.showToast('New version available! Open Settings > Updates or download ZIP.');
              break;
            case 'updated': popupActions.showToast('Update installed. It applies when you close this window.'); break;
            case 'dev-checkout': popupActions.showToast('New version on GitHub. Run git pull to update.'); break;
            case 'offline': popupActions.showToast('Could not reach GitHub right now.'); break;
            case 'error': popupActions.showToast('Update check failed. See Settings for details.'); break;
            default: popupActions.showToast(BUILD_INFO.version ? `Courseboarder is up to date (v${BUILD_INFO.version})!` : 'Courseboarder is up to date!'); break;
          }
        }
      } else if (manual) {
        popupActions.showToast('Could not check for updates right now.');
      }
    } finally {
      if (manual) {
        if (btnCheckManual && updateActionMachine.state() !== 'restarting') {
          btnCheckManual.removeAttribute('disabled');
          setLabel(btnCheckManual, 'Check for Updates');
        }
        if (updateActionMachine.state() === 'checking') {
          updateActionMachine.send('FINISH');
        }
      }
    }
  };

  const restart = () => chrome.runtime.reload();
  btnApplyUpdateBanner?.addEventListener('click', () => applyUpdateNow(btnApplyUpdateBanner));
  btnApplyUpdateSettings?.addEventListener('click', () => applyUpdateNow(btnApplyUpdateSettings));
  btnDownloadBanner?.addEventListener('click', downloadUpdatePackage);
  btnDownloadSettings?.addEventListener('click', downloadUpdatePackage);
  btnOpenGithub?.addEventListener('click', () => openUrl(GITHUB_REPO_URL));
  btnReloadBanner?.addEventListener('click', restart);
  btnReloadSettings?.addEventListener('click', restart);
  btnCheckManual?.addEventListener('click', () => performCheck(true));

  const dismissCurrentBanner = () => {
    hideBanner();
    if (shownStatus?.remoteBuild) {
      try { localStorage.setItem(DISMISSED_KEY, shownStatus.remoteBuild); } catch {}
    }
  };
  btnDismiss?.addEventListener('click', dismissCurrentBanner);
  btnLater?.addEventListener('click', dismissCurrentBanner);

  if (autoUpdateInput) {
    try {
      chrome.storage?.local?.get([AUTO_UPDATE_ENABLED_KEY], res => {
        autoUpdatePref = res?.[AUTO_UPDATE_ENABLED_KEY] !== false;
        autoUpdateInput.checked = autoUpdatePref;
        if (shownStatus) render(shownStatus, false);
      });
    } catch {}
    autoUpdateInput.addEventListener('change', () => {
      autoUpdatePref = autoUpdateInput.checked;
      try { chrome.storage?.local?.set({ [AUTO_UPDATE_ENABLED_KEY]: autoUpdatePref }); } catch {}
      if (autoUpdatePref && shownStatus?.state === 'update-available' && shownStatus.helperInstalled) {
        void applyUpdateNow(btnApplyUpdateSettings);
      } else if (shownStatus) {
        render(shownStatus, false);
      }
    });
  }

  setTimeout(async () => {
    const saved = await askBackground('GET_AUTO_UPDATE_STATUS');
    if (saved && saved.installedBuild === BUILD_INFO.build) render(saved, false);
    if (!isUpdateStatusFresh(saved, BUILD_INFO.build)) performCheck(false);
  }, 350);

  try {
    chrome.storage?.onChanged?.addListener((changes, area) => {
      if (area !== 'local' || !changes[AUTO_UPDATE_STATUS_KEY]) return;
      const next = changes[AUTO_UPDATE_STATUS_KEY].newValue as AutoUpdateStatus | undefined;
      if (next && next.installedBuild === BUILD_INFO.build) render(next, false);
    });
  } catch {}
}
