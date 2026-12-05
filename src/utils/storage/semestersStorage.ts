import type { ArchivedSemester } from '../../types';
import { sanitizeSemesters, mergeArchivedSemesters } from '../../core/semesters';
import { isExtensionContextValid, safeGetLocalStorage, safeSetLocalStorage } from './env';

export const SEMESTERS_STORAGE_KEY = 'bbs_semesters';
export const SEMESTERS_UPDATED_AT_KEY = 'bbs_semesters_updated_at';

function readLocalStorage<T>(key: string): T | null {
  try {
    const raw = safeGetLocalStorage(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLocalStorage(key: string, val: unknown): void {
  safeSetLocalStorage(key, typeof val === 'string' ? val : JSON.stringify(val));
}

/** Reads stored archived semesters from extension storage or localStorage. */
export async function getStoredSemesters(): Promise<ArchivedSemester[]> {
  if (isExtensionContextValid()) {
    try {
      const res = await chrome.storage.local.get([SEMESTERS_STORAGE_KEY]);
      const clean = sanitizeSemesters(res?.[SEMESTERS_STORAGE_KEY]);
      if (clean.length > 0) return clean;
    } catch {}
  }
  const fromLocal = readLocalStorage<ArchivedSemester[]>(SEMESTERS_STORAGE_KEY);
  return sanitizeSemesters(fromLocal);
}

/** Reads the last update timestamp for archived semesters. */
export async function getStoredSemestersUpdatedAt(): Promise<string | null> {
  if (isExtensionContextValid()) {
    try {
      const res = await chrome.storage.local.get([SEMESTERS_UPDATED_AT_KEY]);
      if (typeof res?.[SEMESTERS_UPDATED_AT_KEY] === 'string') {
        return res[SEMESTERS_UPDATED_AT_KEY];
      }
    } catch {}
  }
  return safeGetLocalStorage(SEMESTERS_UPDATED_AT_KEY);
}

/** Saves archived semesters, updating both chrome.storage and localStorage. */
export async function saveStoredSemesters(
  semesters: ArchivedSemester[],
  updatedAt?: string
): Promise<{ semesters: ArchivedSemester[]; updatedAt: string }> {
  const clean = sanitizeSemesters(semesters);
  const stamp = updatedAt || new Date().toISOString();

  if (isExtensionContextValid()) {
    try {
      await chrome.storage.local.set({
        [SEMESTERS_STORAGE_KEY]: clean,
        [SEMESTERS_UPDATED_AT_KEY]: stamp
      });
    } catch {}
  }

  writeLocalStorage(SEMESTERS_STORAGE_KEY, clean);
  writeLocalStorage(SEMESTERS_UPDATED_AT_KEY, stamp);

  return { semesters: clean, updatedAt: stamp };
}

/**
 * Merges cloud semesters into local storage when cloud has newer changes, additional semesters,
 * or deletions stamped via tombstones (`sem_<id>`). Returns true if local storage was updated.
 */
export async function mergeCloudSemesters(
  cloudSemesters?: ArchivedSemester[] | null,
  cloudUpdatedAt?: string,
  tombstones: Record<string, string> = {}
): Promise<boolean> {
  const cleanCloud = sanitizeSemesters(cloudSemesters);
  const hasSemTombstones = Object.keys(tombstones).some(k => k.startsWith('sem_'));
  if (!cleanCloud.length && !hasSemTombstones) return false;

  const currentLocal = await getStoredSemesters();
  const currentStamp = await getStoredSemestersUpdatedAt();

  const merged = mergeArchivedSemesters(currentLocal, cleanCloud, tombstones);
  const timeLocal = currentStamp ? Date.parse(currentStamp) || 0 : 0;
  const timeCloud = cloudUpdatedAt ? Date.parse(cloudUpdatedAt) || 0 : 0;

  const changed = JSON.stringify(merged) !== JSON.stringify(currentLocal);
  if (changed || timeCloud > timeLocal) {
    const finalStamp = timeCloud > timeLocal && cloudUpdatedAt ? cloudUpdatedAt : new Date().toISOString();
    await saveStoredSemesters(merged, finalStamp);
    return true;
  }
  return false;
}
