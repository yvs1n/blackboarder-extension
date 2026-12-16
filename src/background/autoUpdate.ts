import { BUILD_INFO } from '../buildInfo';
import { fetchRemoteVersion, isRemoteNewer } from '../utils/extension/updateChecker';

/*
 * Automatic updates for the unpacked extension, standing in for the Chrome Web Store.
 *
 * An unpacked extension cannot change its own files, so a small helper does it: update.bat /
 * update.sh registers updater/ as a native messaging host once. After that the extension checks
 * GitHub every 15 minutes (and whenever the popup opens); when the main branch has a newer build it asks the helper to download it into
 * the extension folder, then reloads itself as soon as no popup or side panel is open. In a git
 * clone the helper runs git pull --ff-only instead, and skips it when that could lose work.
 */

export const NATIVE_HOST_NAME = 'com.blackboarder.updater';
export const POPUP_PORT_NAME = 'bbs-popup';
const CHECK_ALARM = 'bbs-auto-update';
const RELOAD_ALARM = 'bbs-auto-update-reload';
// GitHub's raw files are cheap to read, so check often enough that a new build is offered quickly
const CHECK_PERIOD_MINUTES = 15;
export const AUTO_UPDATE_STATUS_KEY = 'bbs_auto_update_status';
export const AUTO_UPDATE_ENABLED_KEY = 'bbs_auto_update_enabled';
export const SHOW_CHANGELOG_KEY = 'bbs_show_changelog_after_update';
export const JUST_UPDATED_KEY = 'bbs_just_updated_from';
export const STORE_UPDATE_READY_KEY = 'bbs_store_update_ready';
const STATUS_KEY = AUTO_UPDATE_STATUS_KEY;

export type AutoUpdateState =
  | 'up-to-date'
  | 'updated' // new files are on disk; the extension reloads when idle
  | 'update-available' // newer build on GitHub, but the helper is not set up
  | 'dev-checkout' // loaded from a git clone: git pull + npm run build
  | 'offline'
  | 'error';

export interface AutoUpdateStatus {
  state: AutoUpdateState;
  /** Whether the update helper answered */
  helperInstalled: boolean;
  installedBuild: string;
  remoteBuild?: string;
  remoteShortCommit?: string;
  remoteMessage?: string;
  checkedAt: string;
  error?: string;
}

interface HelperReply {
  ok: boolean;
  changed?: boolean;
  build?: string;
  code?: string;
  error?: string;
  devCheckout?: boolean;
}

function sendToHelper(message: { type: 'ping' | 'update'; build?: string }): Promise<HelperReply | null> {
  return new Promise(resolve => {
    try {
      chrome.runtime.sendNativeMessage(NATIVE_HOST_NAME, message, reply => {
        // lastError means the helper is not registered for this extension
        if (chrome.runtime.lastError || !reply) resolve(null);
        else resolve(reply as HelperReply);
      });
    } catch {
      resolve(null);
    }
  });
}

/** The build whose files are in the extension folder right now (may be newer than the running code). */
async function readBuildOnDisk(): Promise<string | null> {
  try {
    const res = await fetch(chrome.runtime.getURL('version.json'), { cache: 'no-store' });
    const data = res.ok ? await res.json() : null;
    return typeof data?.build === 'string' ? data.build : null;
  } catch {
    return null;
  }
}

async function hasNewFilesOnDisk(): Promise<boolean> {
  const onDisk = await readBuildOnDisk();
  return Boolean(onDisk && BUILD_INFO.build && onDisk !== BUILD_INFO.build);
}

/** True while a popup, side panel or extension tab is open, so a reload would close it under the user. */
async function isExtensionUiOpen(): Promise<boolean> {
  try {
    const getContexts = (chrome.runtime as any).getContexts;
    if (typeof getContexts !== 'function') return false;
    const contexts = await getContexts({ contextTypes: ['POPUP', 'SIDE_PANEL', 'TAB'] });
    return Array.isArray(contexts) && contexts.length > 0;
  } catch {
    return false;
  }
}

/** Restarts into the new files now, or retries every minute until the extension's UI is closed. */
async function reloadWhenIdle(): Promise<void> {
  if (!(await hasNewFilesOnDisk())) return;
  if (await isExtensionUiOpen()) {
    chrome.alarms.create(RELOAD_ALARM, { delayInMinutes: 1 });
    return;
  }
  chrome.runtime.reload();
}

async function saveStatus(status: AutoUpdateStatus): Promise<AutoUpdateStatus> {
  try {
    await chrome.storage.local.set({ [STATUS_KEY]: status });
  } catch {}
  return status;
}

export async function isAutoUpdateEnabled(): Promise<boolean> {
  try {
    const res = await chrome.storage.local.get(AUTO_UPDATE_ENABLED_KEY);
    return res?.[AUTO_UPDATE_ENABLED_KEY] !== false;
  } catch {
    return true;
  }
}

async function markJustUpdated(remote?: { build?: string; version?: string } | null): Promise<void> {
  try {
    await chrome.storage.local.set({
      [JUST_UPDATED_KEY]: {
        fromBuild: BUILD_INFO.build,
        fromVersion: BUILD_INFO.version,
        toBuild: remote?.build ?? null,
        toVersion: remote?.version ?? null,
        updatedAt: new Date().toISOString()
      }
    });
  } catch {}
}

let runningCheck: Promise<AutoUpdateStatus> | null = null;

/** Checks GitHub and installs a newer build through the helper when it is set up. */
export function runAutoUpdate(): Promise<AutoUpdateStatus> {
  if (!runningCheck) {
    runningCheck = checkAndInstall().finally(() => {
      runningCheck = null;
    });
  }
  return runningCheck;
}

async function checkAndInstall(): Promise<AutoUpdateStatus> {
  const base = { installedBuild: BUILD_INFO.build, checkedAt: new Date().toISOString() };

  // Files already updated (by the helper or by running update.bat by hand): just restart into them
  if (await hasNewFilesOnDisk()) {
    await markJustUpdated(null);
    const saved = await saveStatus({ ...base, state: 'updated', helperInstalled: Boolean(await sendToHelper({ type: 'ping' })) });
    await reloadWhenIdle();
    return saved;
  }

  const remote = await fetchRemoteVersion();
  const ping = await sendToHelper({ type: 'ping' });
  const helperInstalled = Boolean(ping?.ok);
  const remoteFields = remote
    ? { remoteBuild: remote.build, remoteShortCommit: remote.shortCommit, remoteMessage: remote.message }
    : {};

  if (!remote) return saveStatus({ ...base, state: 'offline', helperInstalled });
  if (!isRemoteNewer(remote)) return saveStatus({ ...base, ...remoteFields, state: 'up-to-date', helperInstalled });

  const autoUpdate = await isAutoUpdateEnabled();
  if (autoUpdate && helperInstalled) {
    const reply = await sendToHelper({ type: 'update', build: remote.build });
    if (await hasNewFilesOnDisk()) {
      await markJustUpdated(remote);
      const saved = await saveStatus({ ...base, ...remoteFields, state: 'updated', helperInstalled: true });
      await reloadWhenIdle();
      return saved;
    }
    if (reply?.code === 'dev-checkout') {
      return saveStatus({ ...base, ...remoteFields, state: 'dev-checkout', helperInstalled: true, error: reply.error });
    }
    if (reply && !reply.ok) {
      return saveStatus({ ...base, ...remoteFields, state: 'error', helperInstalled: true, error: reply.error || 'Could not update extension files.' });
    }
  }

  // Automatic updates are off or helper is not set up: present the available update for manual action
  return saveStatus({ ...base, ...remoteFields, state: 'update-available', helperInstalled });
}

let runningUpdate: Promise<AutoUpdateStatus> | null = null;

/** Runs the updater helper to pull or download the new version when the user clicks "Update now". */
export function applyUpdate(): Promise<AutoUpdateStatus> {
  if (!runningUpdate) {
    runningUpdate = doApplyUpdate().finally(() => {
      runningUpdate = null;
    });
  }
  return runningUpdate;
}

function scheduleImmediateReload(): void {
  // Give sendResponse a moment to reach the popup/side panel before tearing down the service worker.
  setTimeout(() => {
    try {
      chrome.runtime.reload();
    } catch {
      /* ignore when runtime reload is unavailable */
    }
  }, 150);
}

async function doApplyUpdate(): Promise<AutoUpdateStatus> {
  const base = { installedBuild: BUILD_INFO.build, checkedAt: new Date().toISOString() };

  if (await hasNewFilesOnDisk()) {
    await markJustUpdated(null);
    const saved = await saveStatus({ ...base, state: 'updated', helperInstalled: Boolean(await sendToHelper({ type: 'ping' })) });
    scheduleImmediateReload();
    return saved;
  }

  const remote = await fetchRemoteVersion();
  const ping = await sendToHelper({ type: 'ping' });
  const helperInstalled = Boolean(ping?.ok);
  const remoteFields = remote
    ? { remoteBuild: remote.build, remoteShortCommit: remote.shortCommit, remoteMessage: remote.message }
    : {};

  if (!helperInstalled) {
    return saveStatus({ ...base, ...remoteFields, state: 'update-available', helperInstalled: false });
  }

  const reply = await sendToHelper({ type: 'update', build: remote?.build });
  if (!reply?.ok) {
    const state: AutoUpdateState = reply?.code === 'dev-checkout' ? 'dev-checkout' : 'error';
    return saveStatus({ ...base, ...remoteFields, state, helperInstalled, error: reply?.error || 'The update helper did not answer.' });
  }

  if (await hasNewFilesOnDisk()) {
    await markJustUpdated(remote);
    const saved = await saveStatus({ ...base, ...remoteFields, state: 'updated', helperInstalled });
    scheduleImmediateReload();
    return saved;
  }

  if (remote && remote.build === BUILD_INFO.build) {
    return saveStatus({ ...base, ...remoteFields, state: 'up-to-date', helperInstalled });
  }

  return saveStatus({
    ...base,
    ...remoteFields,
    state: 'error',
    helperInstalled,
    error: 'Files on disk did not update. Run update.bat in your Blackboarder folder or reload from chrome://extensions.',
  });
}

export async function getAutoUpdateStatus(): Promise<AutoUpdateStatus | null> {
  try {
    const res = await chrome.storage.local.get(STATUS_KEY);
    return (res?.[STATUS_KEY] as AutoUpdateStatus) || null;
  } catch {
    return null;
  }
}

async function ensureCheckAlarm(): Promise<void> {
  // Re-creating an alarm restarts its timer, and the service worker wakes often, so only create it once
  const existing = await chrome.alarms.get(CHECK_ALARM);
  // Older installs created this alarm with a 60-minute period; replace it
  if (!existing || existing.periodInMinutes !== CHECK_PERIOD_MINUTES) chrome.alarms.create(CHECK_ALARM, { delayInMinutes: 1, periodInMinutes: CHECK_PERIOD_MINUTES });
}

export interface StoreUpdateCheckResult {
  status: 'update_available' | 'no_update' | 'throttled' | 'unsupported';
  version?: string;
}

/** Triggers Chromium's native store update check (identical to clicking Update on chrome://extensions). */
export function checkStoreUpdate(): Promise<StoreUpdateCheckResult> {
  return new Promise(resolve => {
    try {
      const req = (chrome.runtime as any)?.requestUpdateCheck;
      if (typeof req !== 'function') {
        resolve({ status: 'unsupported' });
        return;
      }
      let settled = false;
      const finish = (res: StoreUpdateCheckResult) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };
      const maybePromise = req.call(chrome.runtime, (status: string, details?: { version?: string }) => {
        if (chrome.runtime.lastError) {
          finish({ status: 'unsupported' });
          return;
        }
        const norm = (status === 'update_available' || status === 'no_update' || status === 'throttled')
          ? status
          : 'no_update';
        if (norm === 'update_available' && details?.version) {
          try {
            chrome.storage?.local?.set({
              [STORE_UPDATE_READY_KEY]: { version: details.version, discoveredAt: new Date().toISOString() }
            }).catch(() => {});
          } catch {}
        }
        finish({ status: norm, version: details?.version });
      });
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise
          .then((r: { status?: string; version?: string }) => {
            const st = (r?.status === 'update_available' || r?.status === 'no_update' || r?.status === 'throttled')
              ? r.status
              : 'no_update';
            if (st === 'update_available' && r?.version) {
              try {
                chrome.storage?.local?.set({
                  [STORE_UPDATE_READY_KEY]: { version: r.version, discoveredAt: new Date().toISOString() }
                }).catch(() => {});
              } catch {}
            }
            finish({ status: st, version: r?.version });
          })
          .catch(() => finish({ status: 'unsupported' }));
      }
    } catch {
      resolve({ status: 'unsupported' });
    }
  });
}

/** Wires the update check into the background service worker. Call once at top level. */
export function initAutoUpdate(): void {
  ensureCheckAlarm().catch(() => {});

  try {
    (chrome.runtime as any)?.onUpdateAvailable?.addListener((details: { version?: string }) => {
      markJustUpdated({ version: details?.version }).catch(() => {});
      try {
        chrome.storage?.local?.set({
          [STORE_UPDATE_READY_KEY]: { version: details?.version || '', readyAt: new Date().toISOString() }
        }).catch(() => {});
      } catch {}
      isExtensionUiOpen()
        .then(open => {
          if (!open) {
            try { chrome.runtime.reload(); } catch {}
          }
        })
        .catch(() => {});
    });
  } catch {}

  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === CHECK_ALARM) runAutoUpdate().catch(() => {});
    else if (alarm.name === RELOAD_ALARM) reloadWhenIdle().catch(() => {});
  });

  chrome.runtime.onStartup?.addListener(() => {
    runAutoUpdate().catch(() => {});
  });

  // The popup holds a port open; when it closes, apply an update that was waiting for it
  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== POPUP_PORT_NAME) return;
    port.onDisconnect.addListener(() => {
      setTimeout(() => reloadWhenIdle().catch(() => {}), 500);
    });
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'RUN_AUTO_UPDATE') {
      runAutoUpdate()
        .then(status => sendResponse({ ok: true, status }))
        .catch(err => sendResponse({ ok: false, error: String(err) }));
      return true;
    }
    if (message?.type === 'CHECK_STORE_UPDATE') {
      checkStoreUpdate()
        .then(result => sendResponse({ ok: true, result }))
        .catch(err => sendResponse({ ok: false, error: String(err) }));
      return true;
    }
    if (message?.type === 'APPLY_UPDATE') {
      applyUpdate()
        .then(status => sendResponse({ ok: true, status }))
        .catch(err => sendResponse({ ok: false, error: String(err) }));
      return true;
    }
    if (message?.type === 'GET_AUTO_UPDATE_STATUS') {
      getAutoUpdateStatus()
        .then(status => sendResponse({ ok: true, status }))
        .catch(err => sendResponse({ ok: false, error: String(err) }));
      return true;
    }
    return false;
  });
}
