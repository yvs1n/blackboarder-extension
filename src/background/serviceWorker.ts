import { DeadlineTask, UserSettings, DEFAULT_SETTINGS, QuickLink } from '../types';
import { pushTasksToFirebase, fetchTasksFromFirebase, markCloudScanRequestCompleted, overwriteCloudVault, CLOUD_ACTIVE_KEY, markCloudSyncActive } from '../utils/sync/firebaseSync';
import { applyCloudSnapshotAuthoritatively, getLocalBackupEpoch, isCloudBackupEpochNewer, isLocalBackupEpochNewer } from '../utils/storage/backupRestore';
import { deduplicateTaskList, mergeCloudTasks, mergeTombstones } from '../utils/tasks/taskMerge';
import { pruneSupersededTombstones } from '../utils/storage/tombstones';
import { pickNewerList, mergeCoursesMarkGroups } from '../utils/sync/syncMerge';
import { OPENROUTER_CHAT_URL, aiRequestHeaders, isAllowedAiChatUrl, ifmOriginRule, IFM_ORIGIN_RULE_ID } from '../engine/aiProviders';
import { getTasks, getUserCourses, getCoursesUpdatedAt, saveUserCourses, getQuickLinks, getQuickLinksUpdatedAt, saveQuickLinks, getStoredPayments, mergeCloudPaymentsStorage, getStoredSemesters, getStoredSemestersUpdatedAt, getStoredPaymentsUpdatedAt, getLocalSharedPreferences } from '../utils/storage/index';
import { paymentsAsDeadlineTasks } from '../core/payments';
import { initAutoUpdate } from './autoUpdate';
import { IS_STORE_BUILD } from '../utils/extension/storeBuild';
import { registerExtraSiteScripts, getExtraSites, originPattern, EXTRA_SITES_KEY } from '../utils/extension/blackboardSites';
import { SITE_RECIPES_KEY } from '../adapters/recipes';
import { syncLoadedRecipesToRegistry } from '../adapters/recipeAdapter';
import { dueClassReminders, nextClassReminderAt, classReminderText } from '../core/classSchedule';
import { formatNotificationPayload } from '../utils/tasks/calendar';
import { refreshExamSchedule } from './examRefresh';
import { scanOrchestrator } from './scanOrchestrator';
import { GET_BLACKBOARD_XSRF, readBlackboardXsrf } from '../utils/extension/blackboardXsrf';
import { fetchCloudScanRequest, isScanRequestStale, SCAN_REQUEST_EXPIRED_MESSAGE } from '../utils/sync/cloudScanRequest';
import { notifyPendingAdminAnnouncements, syncAdminState } from '../utils/extension/adminSync';
import { getProfile } from '../utils/storage/profile';
import { loadCachedRemoteUniversityCatalog, refreshRemoteUniversityCatalog } from '../core/remoteCatalog';
import { syncSidePanelBehaviorFromSettings } from '../utils/extension/sidePanel';
import { profileLmsType, profileUniversity } from '../core/studentProfile';
import { normalizeUiLanguage } from '../core/i18n';
import { startTabLearnSession, stopTabLearnSession } from './learnController';

const ALARM_NAME = 'bbs_check_deadlines';
const DEADLINE_ALARM_NAME = 'bbs_exact_deadline_reminder';
const MIDNIGHT_ALARM_NAME = 'bbs_midnight_sync';
const CLASS_ALARM_NAME = 'bbs_class_reminder';
const CLOUD_SCAN_ALARM = 'bbs_cloud_scan_poll';
const CLASS_NOTIFIED_KEY = 'bbs_class_notified';

async function scheduleDeadlineReminderAlarm() {
  try {
    const data = await chrome.storage.local.get(['bbs_tasks', 'bbs_settings']) as {
      bbs_tasks?: DeadlineTask[];
      bbs_settings?: UserSettings;
    };
    const settings: UserSettings = data.bbs_settings || DEFAULT_SETTINGS;
    const reminderHours = typeof settings.reminderHoursBefore === 'number' ? settings.reminderHoursBefore : 24;
    await chrome.alarms.clear(DEADLINE_ALARM_NAME);
    if (reminderHours <= 0) return;

    const paymentTasks = settings.showPaymentsInCalendar !== false
      ? paymentsAsDeadlineTasks(await getStoredPayments().catch(() => []))
      : [];
    const now = Date.now();
    const thresholdMs = reminderHours * 3600 * 1000;
    let nextAt = Infinity;

    for (const t of [...(data.bbs_tasks || []), ...paymentTasks]) {
      if (!t || t.status !== 'pending' || t.visibility === 'hidden') continue;
      const dueMs = new Date(t.dueDate).getTime();
      if (isNaN(dueMs) || dueMs < now) continue;
      const advAt = dueMs - thresholdMs;
      if (advAt > now + 2000 && advAt < nextAt) nextAt = advAt;
      const dueAlertAt = dueMs - 2 * 60 * 1000;
      if (dueAlertAt > now + 2000 && dueAlertAt < nextAt) nextAt = dueAlertAt;
      else if (dueMs > now + 2000 && dueMs < nextAt) nextAt = dueMs;
    }
    if (Number.isFinite(nextAt)) {
      chrome.alarms.create(DEADLINE_ALARM_NAME, { when: nextAt });
    }
  } catch {}
}

async function classReminderMinutes(): Promise<number> {
  const data = await chrome.storage.local.get(['bbs_settings']) as { bbs_settings?: UserSettings };
  const minutes = data.bbs_settings?.classReminderMinutes;
  return typeof minutes === 'number' && minutes >= 0 ? minutes : DEFAULT_SETTINGS.classReminderMinutes ?? 15;
}

/** Sets one alarm for the next class reminder; it sets the following one when it rings. */
async function scheduleClassReminder() {
  try {
    const minutes = await classReminderMinutes();
    const courses = await getUserCourses();
    const at = nextClassReminderAt(courses, new Date(), minutes);
    await chrome.alarms.clear(CLASS_ALARM_NAME);
    if (at) chrome.alarms.create(CLASS_ALARM_NAME, { when: at.getTime() + 1000 });
  } catch (err) {
    console.error('[Classes] Could not schedule the next class reminder:', err);
  }
}

/** Shows each class reminder that is due and not shown yet. Also run by the 30-minute alarm, in case Chrome was asleep. */
async function showDueClassReminders() {
  try {
    const minutes = await classReminderMinutes();
    if (!minutes) return;
    const courses = await getUserCourses();
    const data = await chrome.storage.local.get([CLASS_NOTIFIED_KEY]) as { [CLASS_NOTIFIED_KEY]?: Record<string, number> };
    const now = new Date();
    const notified: Record<string, number> = {};
    // Keep two days of history; older keys can never be due again
    for (const [k, t] of Object.entries(data[CLASS_NOTIFIED_KEY] || {})) {
      if (now.getTime() - t < 2 * 86400000) notified[k] = t;
    }
    for (const o of dueClassReminders(courses, now, minutes, notified)) {
      notified[o.key] = now.getTime();
      const text = classReminderText(o, now);
      chrome.notifications.create(`class_${o.key}`, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: text.title,
        message: text.body,
        priority: 2
      });
    }
    await chrome.storage.local.set({ [CLASS_NOTIFIED_KEY]: notified });
  } catch (err) {
    console.error('[Classes] Class reminders failed:', err);
  }
}

// Schedule daily 12:00 AM midnight alarm for automated sync
function scheduleMidnightAlarm() {
  const now = new Date();
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5).getTime();
  chrome.alarms.create(MIDNIGHT_ALARM_NAME, {
    when: nextMidnight,
    periodInMinutes: 24 * 60
  });
  console.log(`[Auto-Sync] Scheduled daily midnight sync for ${new Date(nextMidnight).toLocaleString()}`);
}

/**
 * Periodically pulls freshest tasks and user customizations from Firebase into chrome.storage.local.
 * Reconciles tasks field-by-field, ensuring course name modifications, room updates, and student notes
 * made on the phone or web app are never lost.
 */
async function pullTasksFromFirebaseToLocal(options: { background?: boolean } = { background: true }): Promise<boolean> {
  try {
    const settingsData = await chrome.storage.local.get(['bbs_settings', 'bbs_tombstones', CLOUD_ACTIVE_KEY]) as {
      bbs_settings?: UserSettings;
      bbs_tombstones?: Record<string, string>;
      bbs_cloud_active?: string;
    };
    const syncKey = settingsData.bbs_settings?.syncKey;
    if (options?.background && settingsData[CLOUD_ACTIVE_KEY] !== '1') {
      return false;
    }
    const res = await fetchTasksFromFirebase(syncKey, { useEtag: true });
    if (res.notModified) {
      return false;
    }
    if (res.deleted && syncKey) {
      console.info('[Background Sync] Cloud sync key was deleted. Unpairing extension...');
      const updatedSettings = { ...(settingsData.bbs_settings || {}), syncKey: '' };
      await chrome.storage.local.set({ bbs_settings: updatedSettings });
      await chrome.storage.sync?.set?.({ bbs_settings: updatedSettings }).catch(() => {});
      return false;
    }
    if (!res.success || !Array.isArray(res.tasks)) {
      return false;
    }

    const localEpoch = await getLocalBackupEpoch();
    if (isCloudBackupEpochNewer(res.backupEpoch, localEpoch)) {
      await applyCloudSnapshotAuthoritatively(res);
      await updateExtensionBadge();
      console.log('[Background Sync] Adopted authoritative restored backup from Firebase');
      return true;
    }
    if (isLocalBackupEpochNewer(localEpoch, res.backupEpoch) && syncKey) {
      const [tasks, courses, quickLinks, coursesUpdatedAt, quickLinksUpdatedAt, payments, paymentsUpdatedAt, semesters, semestersUpdatedAt, profile, preferences] = await Promise.all([
        getTasks(),
        getUserCourses(),
        getQuickLinks(),
        getCoursesUpdatedAt(),
        getQuickLinksUpdatedAt(),
        getStoredPayments().catch(() => []),
        getStoredPaymentsUpdatedAt().catch(() => null),
        getStoredSemesters().catch(() => []),
        getStoredSemestersUpdatedAt().catch(() => null),
        getProfile().catch(() => null),
        getLocalSharedPreferences().catch(() => undefined)
      ]);
      await overwriteCloudVault({
        tasks,
        courses,
        coursesUpdatedAt: coursesUpdatedAt || localEpoch,
        quickLinks,
        quickLinksUpdatedAt: quickLinksUpdatedAt || localEpoch,
        tombstones: settingsData.bbs_tombstones || {},
        profile,
        semesters,
        semestersUpdatedAt: semestersUpdatedAt || localEpoch,
        payments,
        paymentsUpdatedAt: paymentsUpdatedAt || localEpoch,
        preferences,
        backupEpoch: localEpoch
      }, 'Background Backup Push', syncKey).catch(() => {});
      return false;
    }

    if (Array.isArray(res.courses)) {
      const localCourses = await getUserCourses().catch(() => []);
      const localUpdatedAt = await getCoursesUpdatedAt();
      const coursesPick = pickNewerList(
        { items: localCourses, updatedAt: localUpdatedAt },
        { items: res.courses, updatedAt: res.coursesUpdatedAt },
        true
      );
      const mergedCourses = mergeCoursesMarkGroups(
        coursesPick.items,
        coursesPick.fromCloud ? localCourses : res.courses
      );
      if (mergedCourses && JSON.stringify(mergedCourses) !== JSON.stringify(localCourses)) {
        await saveUserCourses(mergedCourses, coursesPick.updatedAt || res.coursesUpdatedAt);
      }
    }

    // Quick links: the newer list wins, so a change on the phone reaches the extension
    const stored = await chrome.storage.local.get(['bbs_quick_links']) as { bbs_quick_links?: QuickLink[] };
    const localLinks = Array.isArray(stored.bbs_quick_links) ? stored.bbs_quick_links : undefined;
    const linksPick = pickNewerList({ items: localLinks, updatedAt: await getQuickLinksUpdatedAt() }, { items: res.quickLinks, updatedAt: res.quickLinksUpdatedAt }, true);
    if (linksPick.fromCloud && linksPick.items && JSON.stringify(linksPick.items) !== JSON.stringify(localLinks)) {
      await saveQuickLinks(linksPick.items, linksPick.updatedAt);
    }

    await getUserCourses().catch(() => []);
    const data = await chrome.storage.local.get(['bbs_tasks']) as { bbs_tasks?: DeadlineTask[] };
    const localTasks: DeadlineTask[] = data.bbs_tasks || [];
    const localTombs = settingsData.bbs_tombstones || {};
    const tombstones = mergeTombstones(localTombs, res.tombstones || {});
    if (JSON.stringify(tombstones) !== JSON.stringify(localTombs)) {
      await chrome.storage.local.set({ bbs_tombstones: tombstones });
    }

    const { tasks: mergedRaw, changed: mergeChanged } = mergeCloudTasks(localTasks, res.tasks, tombstones);
    const tasks = deduplicateTaskList(mergedRaw);
    const cleanedTombstones = pruneSupersededTombstones(tasks, tombstones);
    if (JSON.stringify(cleanedTombstones) !== JSON.stringify(localTombs)) {
      await chrome.storage.local.set({ bbs_tombstones: cleanedTombstones });
    }
    const ruleChanged = JSON.stringify(tasks) !== JSON.stringify(localTasks);
    const changed = mergeChanged || ruleChanged;
    const paymentsChanged = await mergeCloudPaymentsStorage(res.payments, res.paymentsUpdatedAt, tombstones).catch(() => false);
    if (changed || paymentsChanged) {
      if (changed) await chrome.storage.local.set({ bbs_tasks: tasks });
      await updateExtensionBadge();
      console.log('[Background Sync] Pulled and merged latest deadlines & changes from Firebase into storage');
    }

    return changed || paymentsChanged;
  } catch (err) {
    console.info('[Background Sync] Could not pull tasks from Firebase:', err);
    return false;
  }
}

/** After a scan: refresh the badge and push the new tasks to Firebase. */
async function afterScanSync() {
  await updateExtensionBadge();
  await syncDeadlinesToMobileServer();
}

/**
 * Runs a scan the phone asked for. The 1-minute alarm reads only the scanRequest field; the full
 * pull and merge stay on the 30-minute alarm. A request older than 15 minutes is closed unrun.
 */
async function pollCloudScanRequest() {
  try {
    const data = await chrome.storage.local.get(['bbs_settings', CLOUD_ACTIVE_KEY]) as {
      bbs_settings?: UserSettings;
      bbs_cloud_active?: string;
    };
    const syncKey = (data.bbs_settings?.syncKey || '').trim();
    if (!syncKey || data[CLOUD_ACTIVE_KEY] !== '1' || scanOrchestrator().isRunning()) return;
    const req = await fetchCloudScanRequest(syncKey);
    if (!req || req.state !== 'pending') return;
    if (isScanRequestStale(req)) {
      await markCloudScanRequestCompleted(syncKey, req.requestedAt, SCAN_REQUEST_EXPIRED_MESSAGE);
      return;
    }
    console.info('[Background Sync] Running the scan the phone asked for...');
    const scanRes = await scanOrchestrator().requestScan({ fullRescan: false, interactive: true, onSync: afterScanSync })
      .catch(err => ({ ok: false, message: String(err) }));
    await markCloudScanRequestCompleted(
      syncKey,
      req.requestedAt,
      scanRes.ok ? (scanRes.message || 'Scan complete! Deadlines updated.') : (scanRes.message || 'Scan failed.')
    );
  } catch (err) {
    console.error('[Background Sync] Phone scan request failed:', err);
  }
}

// Automatically sync latest tasks to mobile sync server & Firebase Cloud
async function syncDeadlinesToMobileServer(isMidnight: boolean = false) {
  try {
    if (isMidnight) {
      const gate = await chrome.storage.local.get([CLOUD_ACTIVE_KEY]) as { bbs_cloud_active?: string };
      if (gate[CLOUD_ACTIVE_KEY] !== '1') {
        return { ok: false, reason: 'unpaired' };
      }
    }
    // Proactively pull freshest updates from Firebase BEFORE pushing to prevent overwriting mobile edits
    await pullTasksFromFirebaseToLocal(isMidnight ? { background: true } : { background: false });

    const data = await chrome.storage.local.get(['bbs_tasks', 'bbs_settings', 'bbs_quick_links']) as {
      bbs_quick_links?: any[];
      bbs_tasks?: DeadlineTask[];
      bbs_settings?: UserSettings;
    };
    const tasks: DeadlineTask[] = data.bbs_tasks || [];
    const settings: UserSettings = data.bbs_settings || DEFAULT_SETTINGS;

    if (isMidnight && settings.autoSyncMidnight === false) {
      console.log('[Auto-Sync] Skipped: autoSyncMidnight is disabled in settings');
      return { ok: false, reason: 'disabled' };
    }

    const tombstonesData = await chrome.storage.local.get(['bbs_tombstones']) as { bbs_tombstones?: Record<string, string> };
    const tombstones = tombstonesData.bbs_tombstones || {};
    const userCourses = await getUserCourses();
    const coursesUpdatedAt = await getCoursesUpdatedAt();

    const fbResult = await pushTasksToFirebase(tasks, isMidnight ? 'Midnight Extension Sync' : 'Extension Auto-Sync', settings.syncKey, data.bbs_quick_links, tombstones, userCourses, coursesUpdatedAt || undefined, (await getQuickLinksUpdatedAt()) || undefined);
    console.log('[Auto-Sync] Firebase Result:', fbResult);
    return { ok: fbResult.success, fbResult };
  } catch (err) {
    console.error('[Auto-Sync] Failed syncing to mobile server:', err);
    return { ok: false, error: err };
  }
}

// Update extension icon badge
async function updateExtensionBadge() {
  try {
    const data = await chrome.storage.local.get(['bbs_tasks', 'bbs_settings']) as {
      bbs_tasks?: DeadlineTask[];
      bbs_settings?: UserSettings;
    };
    const settings = data.bbs_settings || DEFAULT_SETTINGS;
    if (settings.badgeNotification === false) {
      await chrome.action.setBadgeText({ text: '' });
      return;
    }

    const tasks: DeadlineTask[] = data.bbs_tasks || [];
    const paymentTasks = settings.showPaymentsInCalendar !== false
      ? paymentsAsDeadlineTasks(await getStoredPayments().catch(() => []))
      : [];

    const now = Date.now();
    const urgentTasks = [...tasks, ...paymentTasks].filter(t => {
      if (t.status !== 'pending' || t.visibility === 'hidden') return false;
      const dueTime = new Date(t.dueDate).getTime();
      const hoursLeft = (dueTime - now) / (1000 * 3600);
      return hoursLeft > -12 && hoursLeft <= 48; // Overdue recently or due in next 48h
    });

    if (urgentTasks.length > 0) {
      await chrome.action.setBadgeText({ text: String(urgentTasks.length) });
      await chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
    } else {
      await chrome.action.setBadgeText({ text: '' });
    }
  } catch (err) {
    console.error('Failed to update extension badge:', err);
  }
}

// Check for approaching deadlines and send notifications
async function checkUpcomingDeadlines() {
  try {
    const data = await chrome.storage.local.get(['bbs_tasks', 'bbs_settings', 'bbs_notified']) as {
      bbs_tasks?: DeadlineTask[];
      bbs_settings?: UserSettings;
      bbs_notified?: Record<string, number>;
    };
    const tasks: DeadlineTask[] = data.bbs_tasks || [];
    const settings: UserSettings = data.bbs_settings || DEFAULT_SETTINGS;
    const notifiedMap: Record<string, number> = data.bbs_notified || {};
    const paymentTasks = settings.showPaymentsInCalendar !== false
      ? paymentsAsDeadlineTasks(await getStoredPayments().catch(() => []))
      : [];

    const reminderHours = typeof settings.reminderHoursBefore === 'number' ? settings.reminderHoursBefore : 24;
    if (reminderHours <= 0) return;

    const now = Date.now();
    const alertThresholdMs = reminderHours * 3600 * 1000;
    const DUE_EARLY_MS = 2 * 60 * 1000;

    let notificationsTriggered = 0;
    const MAX_NOTIFICATIONS_PER_CHECK = 4;
    const candidates: Array<{ task: DeadlineTask; dueTime: number; timeRemaining: number; isDue: boolean; key: string }> = [];

    for (const task of [...tasks, ...paymentTasks]) {
      if (task.status !== 'pending' || task.visibility === 'hidden') continue;
      const dueTime = new Date(task.dueDate).getTime();
      if (isNaN(dueTime)) continue;
      const timeRemaining = dueTime - now;

      // Past deadlines older than 15 minutes are stale; mark them acknowledged silently
      // so waking Chrome or the computer later never bursts old "Due now" notifications.
      if (timeRemaining < -15 * 60 * 1000) {
        if (!notifiedMap[task.id]) {
          notifiedMap[task.id] = now;
        }
        continue;
      }

      // If within notification window (up to 15 minutes overdue on wake) and hasn't been notified in past 12 hours
      if (timeRemaining >= -15 * 60 * 1000 && timeRemaining <= alertThresholdMs) {
        const isDue = timeRemaining <= DUE_EARLY_MS;
        const key = isDue ? `${task.id}_due` : task.id;
        const lastNotified = notifiedMap[key] || 0;
        if (now - lastNotified > 12 * 3600 * 1000) {
          candidates.push({ task, dueTime, timeRemaining, isDue, key });
        }
      }
    }

    candidates.sort((a, b) => (Number(b.isDue) - Number(a.isDue)) || (a.dueTime - b.dueTime));
    for (const { task, timeRemaining, isDue, key } of candidates) {
      if (notificationsTriggered >= MAX_NOTIFICATIONS_PER_CHECK) break;
      notifiedMap[key] = now;
      notificationsTriggered++;
      const windowLabel = isDue
        ? 'due'
        : reminderHours >= 24
          ? `${Math.round(reminderHours / 24)}d`
          : `${reminderHours}h`;
      const { title, body } = formatNotificationPayload(task, windowLabel, timeRemaining);

      chrome.notifications.create(`reminder_${task.id}`, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title,
        message: body,
        priority: 2
      });
    }

    await chrome.storage.local.set({ bbs_notified: notifiedMap });
    await updateExtensionBadge();
    await scheduleDeadlineReminderAlarm();
  } catch (err) {
    console.error('Failed checking upcoming deadlines:', err);
  }
}

// Re-inject dark mode CSS and script into any already-open Blackboard tabs so extension reloads never leave tabs unstyled
async function reinjectDarkModeIntoOpenBlackboardTabs() {
  try {
    if (!chrome.tabs?.query || !chrome.scripting) return;
    const extra = (await getExtraSites()).map(originPattern);
    const tabs = await chrome.tabs.query({
      url: [
        '*://*.sharjah.ac.ae/*',
        '*://*.blackboard.com/*',
        'file:///*',
        ...extra
      ]
    });
    for (const tab of tabs) {
      if (!tab.id) continue;
      try {
        await chrome.scripting.insertCSS({
          target: { tabId: tab.id, allFrames: true },
          files: ['blackboard-dark.css']
        });
      } catch {}
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ['blackboard-dark.js']
        });
      } catch {}
    }
  } catch {}
}

/*
 * After an update or reload, Chrome cuts already-open tabs off from the extension. Their old
 * scraper stops working (its button says "reload tab"), so load a fresh copy into those tabs.
 */
async function reinjectScraperIntoOpenBlackboardTabs() {
  try {
    if (!chrome.tabs?.query || !chrome.scripting) return;
    const entry = chrome.runtime.getManifest().content_scripts?.find(cs => cs.js?.includes('content.js'));
    if (!entry?.matches || !entry.js) return;
    const tabs = await chrome.tabs.query({ url: [...entry.matches, ...(await getExtraSites()).map(originPattern)] });
    for (const tab of tabs) {
      if (!tab.id || tab.discarded) continue;
      try {
        if (entry.css?.length) await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: entry.css });
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: entry.js });
      } catch {}
    }
  } catch {}
}

// Run immediately when service worker wakes/reloads
reinjectDarkModeIntoOpenBlackboardTabs();
registerExtraSiteScripts().catch(() => {});
scheduleClassReminder();
syncSidePanelBehaviorFromSettings().catch(() => {});
chrome.permissions?.onAdded?.addListener(() => { registerExtraSiteScripts().catch(() => {}); });
chrome.permissions?.onRemoved?.addListener(() => { registerExtraSiteScripts().catch(() => {}); });

// Updates itself from GitHub (see autoUpdate.ts); the store build leaves updating to the store
if (!IS_STORE_BUILD) initAutoUpdate();

// IFM blocks requests with a browser Origin header; drop it from our own requests to api.ifm.ai
chrome.declarativeNetRequest?.updateDynamicRules({
  removeRuleIds: [IFM_ORIGIN_RULE_ID],
  addRules: [ifmOriginRule(chrome.runtime.id)]
}).catch(err => console.error('[AI] Could not set the IFM header rule:', err));

async function syncAdminAnnouncementsInBackground(force = false) {
  try {
    const snap = await syncAdminState(force);
    if (!snap) return;
    const [stored, profile] = await Promise.all([
      chrome.storage.local.get(['bbs_settings']).catch(() => ({} as Record<string, any>)),
      getProfile().catch(() => null)
    ]);
    const lang = normalizeUiLanguage((stored?.bbs_settings as UserSettings | undefined)?.language);
    const universityId = profile ? profileUniversity(profile).id : '';
    const lms = profileLmsType(profile);
    await notifyPendingAdminAnnouncements(snap, { lang, universityId, lms });
  } catch {}
}

// Listeners
chrome.runtime.onInstalled.addListener((details) => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 30 });
  chrome.alarms.create(CLOUD_SCAN_ALARM, { periodInMinutes: 3 });
  scheduleMidnightAlarm();
  scheduleDeadlineReminderAlarm();
  getUserCourses().catch(() => {});
  reinjectDarkModeIntoOpenBlackboardTabs();
  // A Chrome update keeps content scripts alive, so reload them only after our own install or update
  if (details?.reason === 'install' || details?.reason === 'update') reinjectScraperIntoOpenBlackboardTabs();
  const prevVer = String(details?.previousVersion || '').trim();
  if (details?.reason === 'update' && prevVer && /^1\./.test(prevVer)) {
    chrome.storage.local.set({ bbs_user_cohort: 'legacy' }).catch(() => {});
  } else if (details?.reason === 'install') {
    chrome.storage.local.get(['bbs_user_cohort', 'bbs_settings']).then((s: any) => {
      if (s?.bbs_user_cohort) return;
      const key = String(s?.bbs_settings?.syncKey || '').trim().toUpperCase();
      chrome.storage.local.set({ bbs_user_cohort: key.startsWith('BBS-') ? 'legacy' : 'v2' }).catch(() => {});
    }).catch(() => {});
  }
  const activateThenPull = (details?.reason === 'update'
    ? chrome.storage.local.get(['bbs_settings', CLOUD_ACTIVE_KEY]).then(async (s: any) => {
        if (s?.bbs_settings?.syncKey && s?.[CLOUD_ACTIVE_KEY] !== '1') {
          await markCloudSyncActive();
        }
      }).catch(() => {})
    : Promise.resolve()
  ).then(() => pullTasksFromFirebaseToLocal());
  activateThenPull.then(() => updateExtensionBadge()).then(() => scheduleDeadlineReminderAlarm());
  loadCachedRemoteUniversityCatalog().then(() => refreshRemoteUniversityCatalog()).catch(() => {});
  syncAdminAnnouncementsInBackground(details?.reason === 'install');
});

chrome.runtime.onStartup?.addListener(() => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 30 });
  chrome.alarms.create(CLOUD_SCAN_ALARM, { periodInMinutes: 3 });
  scheduleMidnightAlarm();
  scheduleDeadlineReminderAlarm();
  getUserCourses().catch(() => {});
  reinjectDarkModeIntoOpenBlackboardTabs();
  pullTasksFromFirebaseToLocal().then(() => checkUpcomingDeadlines());
  loadCachedRemoteUniversityCatalog().then(() => refreshRemoteUniversityCatalog()).catch(() => {});
  syncAdminAnnouncementsInBackground(false);
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.bbs_user_courses) {
    getUserCourses().then(() => scheduleClassReminder()).catch(() => {});
  }
  if (areaName === 'local' && (changes.bbs_tasks || changes.bbs_payments)) {
    scheduleDeadlineReminderAlarm();
  }
  if (areaName === 'local' && changes.bbs_settings) {
    const before = changes.bbs_settings.oldValue as Partial<UserSettings> | undefined;
    const after = changes.bbs_settings.newValue as Partial<UserSettings> | undefined;
    if (before?.classReminderMinutes !== after?.classReminderMinutes) scheduleClassReminder();
    if (before?.reminderHoursBefore !== after?.reminderHoursBefore || before?.showPaymentsInCalendar !== after?.showPaymentsInCalendar) {
      scheduleDeadlineReminderAlarm();
    }
    if (before?.badgeNotification !== after?.badgeNotification) updateExtensionBadge().catch(() => {});
    if (before?.openInSidePanel !== after?.openInSidePanel) syncSidePanelBehaviorFromSettings().catch(() => {});
  }
  if (areaName === 'local' && changes[EXTRA_SITES_KEY]) {
    registerExtraSiteScripts().catch(() => {});
  }
  if (areaName === 'local' && changes[SITE_RECIPES_KEY]) {
    syncLoadedRecipesToRegistry().then(() => registerExtraSiteScripts()).catch(() => {});
  }
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === CLASS_ALARM_NAME) {
    showDueClassReminders().then(() => scheduleClassReminder());
  } else if (alarm.name === DEADLINE_ALARM_NAME) {
    checkUpcomingDeadlines();
  } else if (alarm.name === ALARM_NAME) {
    pullTasksFromFirebaseToLocal().then(() => checkUpcomingDeadlines());
    showDueClassReminders().then(() => scheduleClassReminder());
    syncAdminAnnouncementsInBackground(false);
  } else if (alarm.name === CLOUD_SCAN_ALARM) {
    pollCloudScanRequest();
  } else if (alarm.name === MIDNIGHT_ALARM_NAME) {
    syncDeadlinesToMobileServer(true);
    scheduleMidnightAlarm();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // The tab scanner's POSTs need the HttpOnly session token; a tab only ever gets its own site's
  if (message.type === GET_BLACKBOARD_XSRF) {
    let origin = '';
    try {
      origin = sender.id === chrome.runtime.id && sender.tab?.url ? new URL(sender.tab.url).origin : '';
    } catch {}
    if (!origin.startsWith('https://')) {
      sendResponse({ token: null });
      return false;
    }
    readBlackboardXsrf(origin).then(token => sendResponse({ token }));
    return true;
  }

  // 2. Content Script Proxy: generative AI chat (bypasses Blackboard page CSP).
  // OpenRouter by default; IFM or a custom OpenAI-compatible URL when the student picked one.
  if (message.type === 'PROXY_OPENROUTER_CHAT') {
    const provider = message.provider === 'ifm' || message.provider === 'custom' ? message.provider : 'openrouter';
    const url = provider === 'openrouter' ? OPENROUTER_CHAT_URL : message.url;
    if (!isAllowedAiChatUrl(url)) {
      sendResponse({ ok: false, error: 'AI URL not allowed' });
      return false;
    }
    const post = (body: any) => fetch(url, {
      method: 'POST',
      headers: aiRequestHeaders(provider, message.apiKey),
      body: JSON.stringify(body)
    });
    post(message.body)
      .then(async res => {
        // Some OpenAI-compatible services refuse JSON mode; ask again without it
        if (res.status === 400 && provider !== 'openrouter' && message.body?.response_format) {
          const { response_format: _omit, ...plain } = message.body;
          res = await post(plain);
        }
        return res;
      })
      .then(async res => {
        const data = await res.json().catch(() => null);
        sendResponse({ ok: res.ok, status: res.status, data });
      })
      .catch(err => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  // 3. Trigger Firebase background pull
  if (message.type === 'PULL_FIREBASE') {
    pullTasksFromFirebaseToLocal({ background: false })
      .then(changed => sendResponse({ ok: true, changed }))
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === 'UPDATE_BADGE') {
    updateExtensionBadge()
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (message.type === 'CHECK_DEADLINES') {
    checkUpcomingDeadlines()
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (message.type === 'SYNC_TO_SERVER') {
    syncDeadlinesToMobileServer()
      .then(res => sendResponse(res))
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (message.type === 'REFRESH_EXAM_SCHEDULE') {
    refreshExamSchedule(Boolean(message.force))
      .then(res => sendResponse(res))
      .catch(() => sendResponse({ state: 'error' }));
    return true;
  }
  if (message.type === 'RUN_HTTP_SCAN') {
    // HTTP first; the tab scanner takes over when Blackboard does not answer (the asking tab, an
    // open Blackboard tab, or a background tab). Automatic scans stay quiet and never open a tab.
    const auto = Boolean(message.auto);
    scanOrchestrator().requestScan({
      fullRescan: Boolean(message.fullRescan),
      interactive: !auto && message.interactive !== false,
      auto,
      senderTabId: typeof sender?.tab?.id === 'number'
        ? sender.tab.id
        : (typeof message.senderTabId === 'number' ? message.senderTabId : undefined),
      senderTabUrl: typeof message.senderTabUrl === 'string' ? message.senderTabUrl : sender?.tab?.url,
      onSync: afterScanSync
    })
      .then(res => sendResponse(res))
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (message.type === 'PING_HTTP_SCANNER') {
    sendResponse({ ok: true, scanning: scanOrchestrator().isRunning() });
    return false;
  }
  if (message.type === 'ABORT_SCAN') {
    scanOrchestrator().abortScan()
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (message.type === 'OPEN_POPUP') {
    chrome.action.openPopup?.().catch(() => {});
    sendResponse({ ok: true });
    return true;
  }
  if (message.type === 'START_TAB_LEARN') {
    const tabId = typeof message.tabId === 'number' ? message.tabId : undefined;
    if (tabId === undefined) {
      sendResponse({ ok: false, error: 'Missing active portal tab' });
      return false;
    }
    startTabLearnSession(tabId, Boolean(message.reset))
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (message.type === 'STOP_TAB_LEARN') {
    const tabId = typeof message.tabId === 'number' ? message.tabId : undefined;
    stopTabLearnSession(tabId, Boolean(message.clear));
    sendResponse({ ok: true });
    return false;
  }
  return false;
});
