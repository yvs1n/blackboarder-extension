import {
  ALL_UNIVERSITY_AND_SCALE_PRESETS,
  GENERIC_UNIVERSITY_ID,
  GLOBAL_SCALE_PRESETS,
  POPULAR_LMS_UNIVERSITIES,
  UNIVERSITY_PRESETS,
  normalizeGradeScale,
  type UniversityPreset
} from './universities';
import type { PopularLmsUniversity } from './universityDirectory';

export const REMOTE_CATALOG_URL = 'https://courseboarder.pages.dev/api/universities';
export const REMOTE_CATALOG_FALLBACK_URL = 'https://courseboarder.pages.dev/universities.json';
export const REMOTE_CATALOG_STORAGE_KEY = 'bbs_remote_university_catalog';
const REMOTE_CATALOG_TTL_MS = 6 * 60 * 60 * 1000;

export interface RemoteUniversityCatalogPayload {
  version: number;
  updatedAt: string;
  fetchedAt?: number;
  presets?: UniversityPreset[];
  scales?: UniversityPreset[];
  directory?: PopularLmsUniversity[];
}

const catalogChangeListeners: Array<() => void> = [];
let inFlightRefresh: Promise<boolean> | null = null;
let lastLoadedSignature = '';

/** Registers a listener invoked whenever remote catalog data refreshes in memory. */
export function onUniversityCatalogUpdated(listener: () => void): () => void {
  catalogChangeListeners.push(listener);
  return () => {
    const idx = catalogChangeListeners.indexOf(listener);
    if (idx >= 0) catalogChangeListeners.splice(idx, 1);
  };
}

function notifyCatalogUpdated(): void {
  for (const fn of [...catalogChangeListeners]) {
    try { fn(); } catch {}
  }
}

function syncCombinedPresets(): void {
  const combined = [
    ...UNIVERSITY_PRESETS.filter(u => u.id !== GENERIC_UNIVERSITY_ID),
    ...GLOBAL_SCALE_PRESETS,
    ...UNIVERSITY_PRESETS.filter(u => u.id === GENERIC_UNIVERSITY_ID)
  ];
  ALL_UNIVERSITY_AND_SCALE_PRESETS.splice(0, ALL_UNIVERSITY_AND_SCALE_PRESETS.length, ...combined);
}

/**
 * Applies a remotely fetched static JSON university/scale catalog onto the active in-memory tables
 * so new campuses, LMS hints, and grading scales go live immediately without extension store review.
 */
export function applyRemoteCatalogEntries(payload: {
  presets?: UniversityPreset[];
  scales?: UniversityPreset[];
  directory?: PopularLmsUniversity[];
}): void {
  if (Array.isArray(payload.presets) && payload.presets.length > 0) {
    const byId = new Map<string, UniversityPreset>(UNIVERSITY_PRESETS.map(p => [p.id, p]));
    for (const item of payload.presets) {
      if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
      const cleanScale = normalizeGradeScale(item.gradeScale);
      if (!cleanScale) continue;
      const cleanPg = item.postgraduateScale ? normalizeGradeScale(item.postgraduateScale) : null;
      const existing = byId.get(item.id);
      byId.set(item.id, {
        ...(existing || {}),
        ...item,
        domains: Array.isArray(item.domains) ? item.domains.filter(Boolean) : (existing?.domains || []),
        gradeScale: cleanScale,
        ...(cleanPg ? { postgraduateScale: cleanPg } : existing?.postgraduateScale ? { postgraduateScale: existing.postgraduateScale } : {})
      });
    }
    UNIVERSITY_PRESETS.splice(0, UNIVERSITY_PRESETS.length, ...Array.from(byId.values()));
  }

  if (Array.isArray(payload.scales) && payload.scales.length > 0) {
    const byId = new Map<string, UniversityPreset>(GLOBAL_SCALE_PRESETS.map(s => [s.id, s]));
    for (const item of payload.scales) {
      if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
      const cleanScale = normalizeGradeScale(item.gradeScale);
      if (!cleanScale) continue;
      const cleanPg = item.postgraduateScale ? normalizeGradeScale(item.postgraduateScale) : null;
      const existing = byId.get(item.id);
      byId.set(item.id, {
        ...(existing || {}),
        ...item,
        domains: [],
        gradeScale: cleanScale,
        ...(cleanPg ? { postgraduateScale: cleanPg } : existing?.postgraduateScale ? { postgraduateScale: existing.postgraduateScale } : {})
      });
    }
    GLOBAL_SCALE_PRESETS.splice(0, GLOBAL_SCALE_PRESETS.length, ...Array.from(byId.values()));
  }

  if (Array.isArray(payload.directory) && payload.directory.length > 0) {
    const byId = new Map<string, PopularLmsUniversity>(POPULAR_LMS_UNIVERSITIES.map(d => [d.id, d]));
    for (const item of payload.directory) {
      if (!item || typeof item.id !== 'string' || !item.id.trim() || !item.name || !item.lms || !item.scaleId) continue;
      byId.set(item.id, { ...byId.get(item.id), ...item });
    }
    POPULAR_LMS_UNIVERSITIES.splice(0, POPULAR_LMS_UNIVERSITIES.length, ...Array.from(byId.values()));
  }

  syncCombinedPresets();
  notifyCatalogUpdated();
}

function isWebHostedContext(): boolean {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id) return false;
  } catch {}
  return typeof location !== 'undefined' && /^https?:$/i.test(location.protocol || '');
}

export function resolveRemoteCatalogUrls(): string[] {
  if (isWebHostedContext()) return ['/api/universities', '/universities.json'];
  return [REMOTE_CATALOG_URL, REMOTE_CATALOG_FALLBACK_URL];
}

export function resolveRemoteCatalogUrl(): string {
  return resolveRemoteCatalogUrls()[0];
}

export function serializeUniversityCatalogPayload(): RemoteUniversityCatalogPayload {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    presets: UNIVERSITY_PRESETS,
    scales: GLOBAL_SCALE_PRESETS,
    directory: POPULAR_LMS_UNIVERSITIES
  };
}

function normalizeRemotePayload(raw: unknown): RemoteUniversityCatalogPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const hasAny =
    (Array.isArray(r.presets) && r.presets.length > 0) ||
    (Array.isArray(r.scales) && r.scales.length > 0) ||
    (Array.isArray(r.directory) && r.directory.length > 0);
  if (!hasAny) return null;
  return {
    version: typeof r.version === 'number' ? r.version : 1,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : '',
    fetchedAt: typeof r.fetchedAt === 'number' ? r.fetchedAt : 0,
    presets: Array.isArray(r.presets) ? (r.presets as UniversityPreset[]) : undefined,
    scales: Array.isArray(r.scales) ? (r.scales as UniversityPreset[]) : undefined,
    directory: Array.isArray(r.directory) ? (r.directory as PopularLmsUniversity[]) : undefined
  };
}

async function readCachedCatalog(): Promise<RemoteUniversityCatalogPayload | null> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local?.get) {
      const data = await chrome.storage.local.get(REMOTE_CATALOG_STORAGE_KEY);
      return normalizeRemotePayload(data?.[REMOTE_CATALOG_STORAGE_KEY]);
    }
  } catch {}
  try {
    if (typeof localStorage !== 'undefined') {
      return normalizeRemotePayload(JSON.parse(localStorage.getItem(REMOTE_CATALOG_STORAGE_KEY) || 'null'));
    }
  } catch {}
  return null;
}

async function writeCachedCatalog(payload: RemoteUniversityCatalogPayload): Promise<void> {
  const toStore = { ...payload, fetchedAt: Date.now() };
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local?.set) {
      await chrome.storage.local.set({ [REMOTE_CATALOG_STORAGE_KEY]: toStore });
      return;
    }
  } catch {}
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(REMOTE_CATALOG_STORAGE_KEY, JSON.stringify(toStore));
    }
  } catch {}
}

function catalogSignature(): string {
  return `${ALL_UNIVERSITY_AND_SCALE_PRESETS.length}:${POPULAR_LMS_UNIVERSITIES.length}`;
}

/** Loads any previously cached remote university/scale catalog into memory. */
export async function loadCachedRemoteUniversityCatalog(): Promise<boolean> {
  const cached = await readCachedCatalog();
  if (!cached) return false;
  const before = catalogSignature();
  applyRemoteCatalogEntries(cached);
  lastLoadedSignature = `${cached.updatedAt}:${catalogSignature()}`;
  return catalogSignature() !== before;
}

/** Fetches the external static JSON catalog from courseboarder.pages.dev and updates memory/storage. */
export async function refreshRemoteUniversityCatalog(options?: { force?: boolean }): Promise<boolean> {
  const cached = await readCachedCatalog();
  if (cached) {
    const sig = `${cached.updatedAt}:${catalogSignature()}`;
    if (!lastLoadedSignature) {
      applyRemoteCatalogEntries(cached);
      lastLoadedSignature = sig;
    }
    if (!options?.force && cached.fetchedAt && Date.now() - cached.fetchedAt < REMOTE_CATALOG_TTL_MS) {
      return false;
    }
  }

  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    try {
      if (typeof fetch !== 'function') return false;
      let json: RemoteUniversityCatalogPayload | null = null;
      for (const candidateUrl of resolveRemoteCatalogUrls()) {
        try {
          const res = await fetch(candidateUrl, { cache: 'no-cache' });
          if (!res || !res.ok) continue;
          const parsed = normalizeRemotePayload(await res.json());
          if (parsed) {
            json = parsed;
            break;
          }
        } catch {}
      }
      if (!json) return false;
      const prevSig = lastLoadedSignature;
      applyRemoteCatalogEntries(json);
      await writeCachedCatalog(json);
      lastLoadedSignature = `${json.updatedAt}:${catalogSignature()}`;
      return lastLoadedSignature !== prevSig;
    } catch {
      return false;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}
