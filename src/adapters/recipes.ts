import type { RecipeEndpointSpec, SiteRecipe } from './types';

export const SITE_RECIPES_KEY = 'bbs_site_recipes';
const MAX_RECIPES = 40;

export function normalizeRecipeOrigin(input: string): string | null {
  const raw = String(input || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('.') || /^[\d.]+$/.test(host) || host.endsWith('.')) return null;
    return host;
  } catch {
    return null;
  }
}

function sanitizeEndpointSpec<TMap extends Record<string, string | undefined>>(
  raw: unknown,
  requiredKeys: (keyof TMap)[]
): (RecipeEndpointSpec & { map: TMap }) | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const spec = raw as Record<string, unknown>;
  const mode = spec.mode === 'dom' ? 'dom' : spec.mode === 'json_api' ? 'json_api' : null;
  if (!mode) return undefined;
  const mapObj = spec.map && typeof spec.map === 'object' && !Array.isArray(spec.map)
    ? (spec.map as Record<string, unknown>)
    : null;
  if (!mapObj) return undefined;

  const cleanMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(mapObj)) {
    if (typeof v === 'string' && v.trim().length > 0 && v.trim().length <= 160) {
      cleanMap[k] = v.trim();
    }
  }
  if (Object.keys(cleanMap).length === 0) return undefined;
  for (const reqKey of requiredKeys) {
    if (!cleanMap[String(reqKey)]) return undefined;
  }

  const out: Record<string, unknown> = { mode, map: cleanMap };
  if (mode === 'json_api') {
    const pathTemplate = typeof spec.pathTemplate === 'string' ? spec.pathTemplate.trim() : '';
    if (!pathTemplate || !pathTemplate.startsWith('/') || pathTemplate.length > 500) return undefined;
    out.pathTemplate = pathTemplate;
    out.method = spec.method === 'POST' ? 'POST' : 'GET';
    if (typeof spec.itemsPath === 'string' && spec.itemsPath.trim().length <= 160) {
      out.itemsPath = spec.itemsPath.trim();
    }
    if (spec.body !== undefined) out.body = spec.body;
  } else {
    const rowSelector = typeof spec.rowSelector === 'string' ? spec.rowSelector.trim() : '';
    if (!rowSelector || rowSelector.length > 240) return undefined;
    out.rowSelector = rowSelector;
    if (typeof spec.pagePathPattern === 'string' && spec.pagePathPattern.trim().length <= 240) {
      out.pagePathPattern = spec.pagePathPattern.trim();
    }
  }
  return out as unknown as RecipeEndpointSpec & { map: TMap };
}

export function sanitizeSiteRecipe(raw: unknown): SiteRecipe | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const host = normalizeRecipeOrigin(String(r.host || ''));
  if (!host) return null;

  const courses = sanitizeEndpointSpec<Record<'idField' | 'nameField', string>>(r.courses, ['idField', 'nameField']);
  const announcements = sanitizeEndpointSpec<Record<'titleField', string>>(r.announcements, ['titleField']);
  const deadlines = sanitizeEndpointSpec<Record<'titleField' | 'dueDateField', string>>(r.deadlines, ['titleField', 'dueDateField']);
  const grades = sanitizeEndpointSpec<Record<'titleField' | 'scoreField', string>>(r.grades, ['titleField', 'scoreField']);
  if (!courses && !announcements && !deadlines && !grades) return null;

  const now = new Date().toISOString();
  const kind = r.kind === 'dom' ? 'dom' : r.kind === 'hybrid' ? 'hybrid' : 'json_api';
  return {
    schemaVersion: 1,
    id: typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 80) : `recipe_${host}`,
    host,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 80) : host,
    kind,
    ...(courses ? { courses: courses as unknown as SiteRecipe['courses'] } : {}),
    ...(announcements ? { announcements: announcements as unknown as SiteRecipe['announcements'] } : {}),
    ...(deadlines ? { deadlines: deadlines as unknown as SiteRecipe['deadlines'] } : {}),
    ...(grades ? { grades: grades as unknown as SiteRecipe['grades'] } : {}),
    confirmedByUser: Boolean(r.confirmedByUser),
    createdAt: typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : now
  };
}

export function sanitizeSiteRecipesList(raw: unknown): SiteRecipe[] {
  if (!Array.isArray(raw)) return [];
  const byHost = new Map<string, SiteRecipe>();
  for (const item of raw) {
    const clean = sanitizeSiteRecipe(item);
    if (!clean) continue;
    const prev = byHost.get(clean.host);
    if (!prev || Date.parse(clean.updatedAt) >= Date.parse(prev.updatedAt)) {
      byHost.set(clean.host, clean);
    }
  }
  return Array.from(byHost.values()).slice(0, MAX_RECIPES);
}

export const RECIPES_UPDATED_AT_KEY = 'bbs_site_recipes_updated_at';

export async function getSiteRecipes(): Promise<SiteRecipe[]> {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) return [];
    const res = await chrome.storage.local.get([SITE_RECIPES_KEY]);
    return sanitizeSiteRecipesList(res?.[SITE_RECIPES_KEY]);
  } catch {
    return [];
  }
}

export async function getSiteRecipesUpdatedAt(): Promise<string> {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) return '';
    const res = await chrome.storage.local.get([RECIPES_UPDATED_AT_KEY]);
    return typeof res?.[RECIPES_UPDATED_AT_KEY] === 'string' ? res[RECIPES_UPDATED_AT_KEY] : '';
  } catch {
    return '';
  }
}

export async function saveSiteRecipesList(recipes: SiteRecipe[], updatedAt?: string): Promise<SiteRecipe[]> {
  const next = sanitizeSiteRecipesList(recipes);
  const stamp = updatedAt || new Date().toISOString();
  if (typeof chrome !== 'undefined' && chrome.storage?.local?.set) {
    await chrome.storage.local.set({
      [SITE_RECIPES_KEY]: next,
      [RECIPES_UPDATED_AT_KEY]: stamp
    });
  }
  return next;
}

export async function getSiteRecipeForOrigin(originOrUrl: string): Promise<SiteRecipe | null> {
  const host = normalizeRecipeOrigin(originOrUrl);
  if (!host) return null;
  const list = await getSiteRecipes();
  return list.find(r => r.host === host) || null;
}

export async function saveSiteRecipe(recipe: SiteRecipe): Promise<SiteRecipe | null> {
  const now = new Date().toISOString();
  const clean = sanitizeSiteRecipe({ ...recipe, updatedAt: now });
  if (!clean) return null;
  const existing = await getSiteRecipes();
  const next = sanitizeSiteRecipesList([...existing.filter(r => r.host !== clean.host), clean]);
  await saveSiteRecipesList(next, now);
  return clean;
}

export async function deleteSiteRecipe(originOrHost: string): Promise<boolean> {
  const host = normalizeRecipeOrigin(originOrHost);
  if (!host) return false;
  const existing = await getSiteRecipes();
  const filtered = existing.filter(r => r.host !== host);
  if (filtered.length === existing.length) return false;
  await saveSiteRecipesList(filtered, new Date().toISOString());
  return true;
}
