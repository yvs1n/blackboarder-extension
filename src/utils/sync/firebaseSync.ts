import { DeadlineTask, QuickLink, UserCourseConfig, StudentProfile, ArchivedSemester, PaymentItem, SharedPreferences } from '../../types';
import { sanitizeCloudTasks, encodeCloudKeys, decodeCloudKeys, sanitizeCloudQuickLinks, sanitizeCloudCourses, sanitizeScanRequest } from './cloudSanitize';
import type { CloudScanRequest } from './cloudSanitize';
import { sanitizeSharedPreferences } from '../../core/sharedPreferences';
import { getProfile, mergeCloudProfile } from '../storage/profile';
import { getStoredSemesters, getStoredSemestersUpdatedAt, mergeCloudSemesters, saveStoredSemesters } from '../storage/semestersStorage';
import { getStoredPayments, getStoredPaymentsUpdatedAt, mergeCloudPaymentsStorage, saveStoredPayments } from '../storage/paymentsStorage';
import { applyCloudSharedPreferences, getLocalSharedPreferences } from '../storage/settingsStorage';
import { saveQuickLinks, saveUserCourses } from '../storage/index';
import { isExtensionContextValid, safeGetLocalStorage, safeSetLocalStorage } from '../storage/env';
import { mergeForCloudWrite, readCloudSide } from './syncMerge';
import { wrapCloudVault, unwrapCloudVault } from './vaultCrypto';
import { getSiteRecipes, getSiteRecipesUpdatedAt, sanitizeSiteRecipesList, saveSiteRecipesList } from '../../adapters/recipes';
import { syncLoadedRecipesToRegistry } from '../../adapters/recipeAdapter';
import type { SiteRecipe } from '../../adapters/types';

export const FIREBASE_CONFIG = {
  authDomain: 'blackboard-sidekick.firebaseapp.com',
  databaseURL: 'https://blackboard-sidekick-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'blackboard-sidekick',
  storageBucket: 'blackboard-sidekick.firebasestorage.app'
};

export const FIREBASE_DB_URL = FIREBASE_CONFIG.databaseURL;

export const NO_SYNC_KEY_MESSAGE = 'No sync key is set. Pair this device in Settings > Sync first.';

/**
 * Normalizes a sync key or pairing link into a valid clean sync key string.
 * Supports direct keys ("BBS-ABC..."), lowercase ("bbs-abc..."), or full pairing URLs.
 */
export function extractSyncKey(raw?: string): string {
  const text = String(raw || '').trim();
  if (!text) return '';
  if (text.includes('://') || text.startsWith('//') || text.startsWith('?') || text.startsWith('#') || text.includes('/')) {
    try {
      let urlStr = text;
      if (text.startsWith('?') || text.startsWith('#')) {
        urlStr = `https://courseboarder.pages.dev/${text}`;
      } else if (!text.includes('://') && !text.startsWith('//')) {
        urlStr = `https://${text}`;
      }
      const url = new URL(urlStr, 'https://courseboarder.pages.dev');
      const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
      const key = url.searchParams.get('key') || url.searchParams.get('sync') || url.searchParams.get('code') || hashParams.get('key') || hashParams.get('sync') || hashParams.get('code') || '';
      if (key) return key.trim().replace(/[^a-zA-Z0-9_-]/g, '');
    } catch {}
  }
  return text.trim().replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * The Firebase data URL for a sync key: /users/{key}/data.json. Characters a key cannot hold are
 * removed first; what is left must be a valid key (the database.rules.json rule), else null.
 * There is no fallback to the database root: every read and write stays inside users/{syncKey}.
 */
export function getFirebaseDataUrl(syncKey?: string): string | null {
  const cleanKey = extractSyncKey(syncKey);
  return /^[A-Za-z0-9_-]{8,64}$/.test(cleanKey) ? `${FIREBASE_DB_URL}/users/${cleanKey}/data.json` : null;
}

/** Persisted opt-in flag indicating sync/pairing/calendar/widget was actually used on this install. */
export const CLOUD_ACTIVE_KEY = 'bbs_cloud_active';

export function cloudEtagStorageKey(syncKey: string): string {
  return `bbs_cloud_etag_${extractSyncKey(syncKey)}`;
}

export async function markCloudSyncActive(): Promise<void> {
  try {
    if (isExtensionContextValid() && typeof chrome !== 'undefined' && chrome.storage?.local?.set) {
      await chrome.storage.local.set({ [CLOUD_ACTIVE_KEY]: '1' });
    }
  } catch {}
  safeSetLocalStorage(CLOUD_ACTIVE_KEY, '1');
}

export async function readStoredCloudEtag(syncKey: string): Promise<string | null> {
  const key = cloudEtagStorageKey(syncKey);
  if (!key || key === 'bbs_cloud_etag_') return null;
  if (isExtensionContextValid() && typeof chrome !== 'undefined' && chrome.storage?.local?.get) {
    try {
      const res = await chrome.storage.local.get([key]);
      if (typeof res?.[key] === 'string' && res[key]) return res[key];
    } catch {}
  }
  const ls = safeGetLocalStorage(key);
  return ls || null;
}

export async function writeStoredCloudEtag(syncKey: string, etag: string | null): Promise<void> {
  const key = cloudEtagStorageKey(syncKey);
  if (!key || key === 'bbs_cloud_etag_') return;
  const val = typeof etag === 'string' && etag.trim() ? etag.trim() : '';
  if (isExtensionContextValid() && typeof chrome !== 'undefined' && chrome.storage?.local) {
    try {
      if (val) await chrome.storage.local.set({ [key]: val });
      else await chrome.storage.local.remove?.(key);
    } catch {}
  }
  safeSetLocalStorage(key, val);
}

/** A response header, or null (some test doubles and old runtimes have no headers object). */
function headerOf(res: Response, name: string): string | null {
  const headers: any = res && (res as any).headers;
  return headers && typeof headers.get === 'function' ? headers.get(name) : null;
}

/** How many times a write is tried again after another device wrote between the read and the write. */
const ETAG_RETRIES = 3;

/**
 * Deletes everything stored online under a sync key: deadlines, courses, quick links, the encrypted AI
 * key and the push subscription. Only that key's own folder is touched.
 */
export async function deleteSyncDataFromFirebase(syncKey: string): Promise<{ success: boolean; message: string }> {
  const cleanKey = (syncKey || '').trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(cleanKey)) return { success: false, message: 'There is no valid sync key to delete.' };
  try {
    const res = await fetch(`${FIREBASE_DB_URL}/users/${cleanKey}.json`, { method: 'DELETE' });
    if (!res.ok) return { success: false, message: `The server refused the request (${res.status}).` };
    await writeStoredCloudEtag(cleanKey, null);
    return { success: true, message: 'Cloud data deleted.' };
  } catch (err) {
    return { success: false, message: 'Could not reach the server. Check your connection and try again.' };
  }
}

export type { CloudScanRequest };

export interface FirebaseSyncPayload {
  tasks: DeadlineTask[];
  lastSync: string;
  device?: string;
  count: number;
  syncKey?: string;
  quickLinks?: QuickLink[];
  courses?: UserCourseConfig[];
  coursesUpdatedAt?: string;
  quickLinksUpdatedAt?: string;
  tombstones?: Record<string, string>;
  profile?: StudentProfile;
  semesters?: ArchivedSemester[];
  semestersUpdatedAt?: string;
  payments?: PaymentItem[];
  paymentsUpdatedAt?: string;
  recipes?: SiteRecipe[];
  recipesUpdatedAt?: string;
  preferences?: SharedPreferences;
  scanRequest?: CloudScanRequest;
  backupEpoch?: string;
}

export { sanitizeCloudTasks };

/**
 * Writes this device's deadlines, courses, quick links and profile to Firebase under the sync key.
 * The write replaces the whole cloud document, so the cloud copy is read first and merged in
 * (`mergeForCloudWrite`): nothing another device saved in the meantime is lost. If the cloud copy
 * cannot be read, nothing is written; the next sync tries again.
 * The read asks Firebase for the document's ETag and the write sends it back as `if-match`, so a
 * write made by another device in between is refused (412) instead of overwritten; then the copy is
 * read, merged and written again, up to ETAG_RETRIES times.
 */
async function readBackupEpochDirect(): Promise<string | undefined> {
  if (isExtensionContextValid()) {
    try {
      const res = await chrome.storage.local.get(['bbs_backup_epoch']);
      if (typeof res?.bbs_backup_epoch === 'string' && res.bbs_backup_epoch) {
        return res.bbs_backup_epoch;
      }
    } catch {}
  }
  const raw = safeGetLocalStorage('bbs_backup_epoch');
  return raw || undefined;
}

export async function pushTasksToFirebase(
  tasks: DeadlineTask[],
  device: string = 'Chrome Extension',
  syncKey?: string,
  quickLinks?: QuickLink[],
  tombstones?: Record<string, string>,
  courses?: UserCourseConfig[],
  coursesUpdatedAt?: string,
  quickLinksUpdatedAt?: string
): Promise<{ success: boolean; message: string; lastSync?: string; count?: number }> {
  const cleanKey = extractSyncKey(syncKey);
  const targetUrl = getFirebaseDataUrl(cleanKey);
  if (!targetUrl) return { success: false, message: NO_SYNC_KEY_MESSAGE };
  try {
    const profile = await getProfile();
    const semesters = await getStoredSemesters();
    const semestersUpdatedAt = await getStoredSemestersUpdatedAt();
    const payments = await getStoredPayments();
    const paymentsUpdatedAt = await getStoredPaymentsUpdatedAt();
    const localRecipes = await getSiteRecipes().catch(() => [] as SiteRecipe[]);
    const localRecipesUpdatedAt = await getSiteRecipesUpdatedAt().catch(() => '');
    const localPreferences = await getLocalSharedPreferences().catch(() => undefined);
    const localBackupEpoch = await readBackupEpochDirect().catch(() => undefined);
    for (let attempt = 0; ; attempt++) {
      const cloudRes = await fetch(targetUrl, { cache: 'no-store', headers: { 'X-Firebase-ETag': 'true' } });
      if (!cloudRes || !cloudRes.ok) {
        return { success: false, message: `Could not read the cloud copy before saving (${cloudRes ? cloudRes.status : 'no response'})` };
      }
      const etag = headerOf(cloudRes, 'ETag');
      const rawCloud = await cloudRes.json().catch(() => null);
      const unwrappedCloud = await unwrapCloudVault(rawCloud, cleanKey);
      const cloud = readCloudSide(unwrappedCloud);
      const hasLocalRecipes = localRecipes.length > 0 || Boolean(localRecipesUpdatedAt);
      const merged = mergeForCloudWrite({
        tasks,
        tombstones,
        courses: Array.isArray(courses) ? courses : undefined,
        coursesUpdatedAt,
        quickLinks,
        quickLinksUpdatedAt,
        profile,
        semesters,
        semestersUpdatedAt,
        payments,
        paymentsUpdatedAt: paymentsUpdatedAt || undefined,
        ...(hasLocalRecipes ? { recipes: localRecipes, recipesUpdatedAt: localRecipesUpdatedAt || undefined } : {}),
        preferences: localPreferences,
        backupEpoch: localBackupEpoch
      }, cloud);

      if (merged.profile && merged.profile.updatedAt !== profile?.updatedAt) {
        await mergeCloudProfile(merged.profile).catch(() => false);
      }
      if (merged.courses && JSON.stringify(merged.courses) !== JSON.stringify(courses)) {
        await saveUserCourses(merged.courses, merged.coursesUpdatedAt).catch(() => {});
      }
      if (merged.quickLinksFromCloud && merged.quickLinks) {
        await saveQuickLinks(merged.quickLinks, merged.quickLinksUpdatedAt).catch(() => {});
      }
      if (merged.semestersFromCloud && merged.semesters) {
        await saveStoredSemesters(merged.semesters, merged.semestersUpdatedAt);
      }
      if (merged.paymentsFromCloud && merged.payments) {
        await saveStoredPayments(merged.payments, merged.paymentsUpdatedAt);
      }
      if (merged.recipesFromCloud && Array.isArray(merged.recipes)) {
        await saveSiteRecipesList(merged.recipes, merged.recipesUpdatedAt).catch(() => []);
        await syncLoadedRecipesToRegistry(merged.recipes).catch(() => []);
      }
      if (merged.preferencesFromCloud && merged.preferences) {
        await applyCloudSharedPreferences(merged.preferences).catch(() => {});
      }

      const lastSync = new Date().toISOString();
      const payload: FirebaseSyncPayload = {
        tasks: merged.tasks,
        lastSync,
        device,
        count: merged.tasks.length,
        syncKey: cleanKey || undefined,
        quickLinks: merged.quickLinks,
        quickLinksUpdatedAt: merged.quickLinksUpdatedAt,
        courses: merged.courses,
        coursesUpdatedAt: merged.coursesUpdatedAt,
        // Keys are task ids and may hold characters Firebase refuses, so they are encoded
        tombstones: encodeCloudKeys(merged.tombstones),
        // Every write replaces the whole payload, so the university always travels with it
        profile: merged.profile,
        semesters: merged.semesters,
        semestersUpdatedAt: merged.semestersUpdatedAt,
        payments: merged.payments,
        paymentsUpdatedAt: merged.paymentsUpdatedAt,
        ...(Array.isArray(merged.recipes) && (merged.recipes.length > 0 || merged.recipesUpdatedAt)
          ? {
              recipes: merged.recipes,
              ...(merged.recipesUpdatedAt ? { recipesUpdatedAt: merged.recipesUpdatedAt } : {})
            }
          : {}),
        preferences: merged.preferences,
        // And so does the phone's scan request, or the extension would never see it
        scanRequest: merged.scanRequest,
        ...(merged.backupEpoch ? { backupEpoch: merged.backupEpoch } : {})
      };

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (etag) headers['if-match'] = etag;
      const cloudDoc = await wrapCloudVault(payload, cleanKey);
      const res = await fetch(targetUrl, { method: 'PUT', headers, body: JSON.stringify(cloudDoc) });

      if (res.status === 412 && etag && attempt < ETAG_RETRIES) {
        // Another device wrote since the read: read its copy, merge again and retry
        console.info('[Firebase] The cloud copy changed while saving, merging again');
        continue;
      }
      if (!res.ok) {
        const err = await res.text().catch(() => '');
        return { success: false, message: `Firebase error (${res.status}): ${err}` };
      }
      await writeStoredCloudEtag(cleanKey, headerOf(res, 'ETag'));

      return {
        success: true,
        message: `Synchronized ${merged.tasks.length} deadlines with Firebase Cloud`,
        lastSync,
        count: merged.tasks.length
      };
    }
  } catch (err: any) {
    return {
      success: false,
      message: `Could not connect to Firebase: ${err.message || err}`
    };
  }
}

export interface CloudOverrideSnapshot {
  tasks: DeadlineTask[];
  courses?: UserCourseConfig[];
  coursesUpdatedAt?: string;
  quickLinks?: QuickLink[];
  quickLinksUpdatedAt?: string;
  tombstones?: Record<string, string>;
  profile?: StudentProfile | null;
  semesters?: ArchivedSemester[];
  semestersUpdatedAt?: string;
  payments?: PaymentItem[];
  paymentsUpdatedAt?: string;
  recipes?: SiteRecipe[];
  recipesUpdatedAt?: string;
  preferences?: SharedPreferences | null;
  backupEpoch?: string;
}

/**
 * Overwrites the Firebase vault under `syncKey` with an explicit backup snapshot (JSON restore).
 * Unlike `pushTasksToFirebase`, this NEVER merges stale cloud tasks/courses/payments back in.
 */
export async function overwriteCloudVault(
  snapshot: CloudOverrideSnapshot,
  device: string = 'Restored Backup',
  syncKey?: string
): Promise<{ success: boolean; message: string; lastSync?: string; count?: number }> {
  const cleanKey = extractSyncKey(syncKey);
  const targetUrl = getFirebaseDataUrl(cleanKey);
  if (!targetUrl) return { success: false, message: NO_SYNC_KEY_MESSAGE };
  try {
    let existingScanRequest: CloudScanRequest | undefined;
    try {
      const prevRes = await fetch(targetUrl, { cache: 'no-store' });
      if (prevRes?.ok) {
        const rawPrev = await prevRes.json().catch(() => null);
        const unwrapped = await unwrapCloudVault(rawPrev, cleanKey);
        existingScanRequest = sanitizeScanRequest((unwrapped as any)?.scanRequest);
      }
    } catch {}

    const nowIso = new Date().toISOString();
    const epoch = snapshot.backupEpoch || nowIso;
    const cleanTasks = sanitizeCloudTasks(snapshot.tasks || []);
    const cleanCourses = sanitizeCloudCourses(snapshot.courses || []) || [];
    const cleanLinks = sanitizeCloudQuickLinks(snapshot.quickLinks || []) || [];
    const cleanPayments = Array.isArray(snapshot.payments) ? snapshot.payments : [];
    const cleanSemesters = Array.isArray(snapshot.semesters) ? snapshot.semesters : [];
    const cleanRecipes = Array.isArray(snapshot.recipes) ? sanitizeSiteRecipesList(snapshot.recipes) : [];
    const hasRecipesField = Array.isArray(snapshot.recipes) && (cleanRecipes.length > 0 || Boolean(snapshot.recipesUpdatedAt));
    const cleanTombstones = snapshot.tombstones && typeof snapshot.tombstones === 'object' ? snapshot.tombstones : {};
    const cleanPreferences = sanitizeSharedPreferences(snapshot.preferences);

    const payload: FirebaseSyncPayload = {
      tasks: cleanTasks,
      lastSync: nowIso,
      device,
      count: cleanTasks.length,
      syncKey: cleanKey,
      quickLinks: cleanLinks,
      quickLinksUpdatedAt: snapshot.quickLinksUpdatedAt || epoch,
      courses: cleanCourses,
      coursesUpdatedAt: snapshot.coursesUpdatedAt || epoch,
      tombstones: encodeCloudKeys(cleanTombstones),
      ...(snapshot.profile ? { profile: { ...snapshot.profile, updatedAt: snapshot.profile.updatedAt || epoch } } : {}),
      semesters: cleanSemesters,
      semestersUpdatedAt: snapshot.semestersUpdatedAt || epoch,
      payments: cleanPayments,
      paymentsUpdatedAt: snapshot.paymentsUpdatedAt || epoch,
      ...(hasRecipesField ? { recipes: cleanRecipes, recipesUpdatedAt: snapshot.recipesUpdatedAt || epoch } : {}),
      ...(cleanPreferences ? { preferences: cleanPreferences } : {}),
      ...(existingScanRequest ? { scanRequest: existingScanRequest } : {}),
      backupEpoch: epoch
    };

    const cloudDoc = await wrapCloudVault(payload, cleanKey);
    const res = await fetch(targetUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cloudDoc)
    });
    if (!res.ok) {
      const err = await res.text().catch(() => '');
      return { success: false, message: `Firebase error (${res.status}): ${err}` };
    }
    await writeStoredCloudEtag(cleanKey, headerOf(res, 'ETag'));
    return {
      success: true,
      message: `Overwrote Firebase backup (${cleanTasks.length} deadlines)`,
      lastSync: nowIso,
      count: cleanTasks.length
    };
  } catch (err: any) {
    return {
      success: false,
      message: `Could not connect to Firebase: ${err.message || err}`
    };
  }
}

/**
 * Fetches the latest deadlines stored in Firebase Realtime Database.
 * If syncKey is provided, retrieves the isolated user bucket.
 */
export async function fetchTasksFromFirebase(
  syncKey?: string,
  options?: { skipLocalMerge?: boolean; useEtag?: boolean }
): Promise<{
  success: boolean;
  tasks: DeadlineTask[];
  deleted?: boolean;
  notModified?: boolean;
  etag?: string;
  lastSync?: string;
  device?: string;
  error?: string;
  quickLinks?: QuickLink[];
  quickLinksUpdatedAt?: string;
  courses?: UserCourseConfig[];
  coursesUpdatedAt?: string;
  tombstones?: Record<string, string>;
  profile?: StudentProfile;
  semesters?: ArchivedSemester[];
  semestersUpdatedAt?: string;
  payments?: PaymentItem[];
  paymentsUpdatedAt?: string;
  recipes?: SiteRecipe[];
  recipesUpdatedAt?: string;
  preferences?: SharedPreferences;
  scanRequest?: CloudScanRequest;
  backupEpoch?: string;
}> {
  const cleanKey = extractSyncKey(syncKey);
  const targetUrl = getFirebaseDataUrl(cleanKey);
  if (!targetUrl) return { success: false, tasks: [], error: NO_SYNC_KEY_MESSAGE };
  try {
    let fetchInit: RequestInit = { cache: 'no-store' };
    let sentEtag: string | null = null;
    if (options?.useEtag) {
      sentEtag = await readStoredCloudEtag(cleanKey);
      fetchInit = {
        cache: 'no-store',
        headers: {
          'X-Firebase-ETag': 'true',
          ...(sentEtag ? { 'If-None-Match': sentEtag } : {})
        }
      };
    }
    const res = await fetch(targetUrl, fetchInit);

    if (res.status === 304) {
      return {
        success: true,
        tasks: [],
        notModified: true,
        etag: sentEtag || undefined
      };
    }

    if (!res.ok) {
      return { success: false, tasks: [], error: `HTTP ${res.status}` };
    }

    if (options?.useEtag) {
      const nextEtag = headerOf(res, 'ETag');
      if (nextEtag) await writeStoredCloudEtag(cleanKey, nextEtag);
    }

    const rawData = await res.json();
    const data: FirebaseSyncPayload | null = await unwrapCloudVault(rawData, cleanKey);
    if (data === null || (data as any)?.deleted === true) {
      return {
        success: false,
        tasks: [],
        deleted: true,
        error: 'Sync key has been deleted or unlinked.'
      };
    }

    const decodedTombstones = decodeCloudKeys(data?.tombstones) || {};
    const cloudPrefs = sanitizeSharedPreferences(data?.preferences);
    const cloudRecipes = Array.isArray(data?.recipes) ? sanitizeSiteRecipesList(data.recipes) : undefined;
    if (!options?.skipLocalMerge) {
      await mergeCloudProfile(data?.profile).catch(() => false);
      await mergeCloudSemesters(data?.semesters, data?.semestersUpdatedAt, decodedTombstones).catch(() => false);
      await mergeCloudPaymentsStorage(data?.payments, data?.paymentsUpdatedAt, decodedTombstones).catch(() => false);
      if (cloudPrefs) {
        await applyCloudSharedPreferences(cloudPrefs).catch(() => {});
      }
      if (cloudRecipes) {
        const localRecipes = await getSiteRecipes().catch(() => [] as SiteRecipe[]);
        const localRecipesAt = await getSiteRecipesUpdatedAt().catch(() => '');
        const localMs = Date.parse(localRecipesAt) || 0;
        const cloudMs = Date.parse(data?.recipesUpdatedAt || '') || 0;
        const takeCloud = cloudMs > localMs || (cloudMs === localMs && localRecipes.length === 0 && cloudRecipes.length > 0);
        if (takeCloud && JSON.stringify(cloudRecipes) !== JSON.stringify(localRecipes)) {
          await saveSiteRecipesList(cloudRecipes, data?.recipesUpdatedAt || undefined).catch(() => []);
          await syncLoadedRecipesToRegistry(cloudRecipes).catch(() => []);
        }
      }
    }
    const quickLinks = sanitizeCloudQuickLinks(data?.quickLinks);
    const courses = sanitizeCloudCourses(data?.courses);
    if (!data || !Array.isArray(data.tasks)) {
      // Firebase drops empty arrays: a saved empty list has lastSync but no tasks
      return {
        success: true,
        tasks: [],
        lastSync: data?.lastSync,
        quickLinks,
        quickLinksUpdatedAt: data?.quickLinksUpdatedAt,
        courses,
        coursesUpdatedAt: data?.coursesUpdatedAt,
        tombstones: decodedTombstones,
        profile: data?.profile,
        semesters: data?.semesters,
        semestersUpdatedAt: data?.semestersUpdatedAt,
        payments: data?.payments,
        paymentsUpdatedAt: data?.paymentsUpdatedAt,
        ...(cloudRecipes ? { recipes: cloudRecipes, recipesUpdatedAt: data?.recipesUpdatedAt } : {}),
        preferences: cloudPrefs,
        scanRequest: sanitizeScanRequest(data?.scanRequest),
        backupEpoch: typeof data?.backupEpoch === 'string' ? data.backupEpoch : undefined
      };
    }

    return {
      success: true,
      tasks: sanitizeCloudTasks(data.tasks),
      lastSync: data.lastSync,
      device: data.device,
      quickLinks,
      quickLinksUpdatedAt: data.quickLinksUpdatedAt,
      courses,
      coursesUpdatedAt: data.coursesUpdatedAt,
      tombstones: decodedTombstones,
      profile: data?.profile,
      semesters: data.semesters,
      semestersUpdatedAt: data.semestersUpdatedAt,
      payments: data.payments,
      paymentsUpdatedAt: data.paymentsUpdatedAt,
      ...(cloudRecipes ? { recipes: cloudRecipes, recipesUpdatedAt: data.recipesUpdatedAt } : {}),
      preferences: cloudPrefs,
      scanRequest: sanitizeScanRequest(data.scanRequest),
      backupEpoch: typeof data.backupEpoch === 'string' ? data.backupEpoch : undefined
    };
  } catch (err: any) {
    return {
      success: false,
      tasks: [],
      error: err.message || 'Network error'
    };
  }
}

/**
 * Updates a completed scan request in Firebase so the mobile PWA knows the scan finished.
 */
export async function markCloudScanRequestCompleted(
  syncKey: string,
  requestedAt: string,
  message: string = 'Scan complete! Deadlines updated.'
): Promise<void> {
  const targetUrl = getFirebaseDataUrl(syncKey);
  if (!targetUrl) return;
  try {
    const res = await fetch(targetUrl, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lastSync: new Date().toISOString(),
        scanRequest: {
          state: 'done',
          requestedAt,
          completedAt: new Date().toISOString(),
          message
        }
      })
    });
    if (res && !res.ok) console.info(`[Firebase] Could not mark scan request completed (${res.status})`);
  } catch (err) {
    // Offline or Firebase unreachable: the phone stops waiting on its own
    console.info('[Firebase] Could not mark scan request completed:', err);
  }
}
