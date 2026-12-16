import {
  GENERIC_UNIVERSITY_ID,
  GLOBAL_SCALE_PRESETS,
  POPULAR_LMS_UNIVERSITIES,
  UNIVERSITY_PRESETS,
  getUniversity,
  type UniversityLmsType,
} from './universities';
import { onUniversityCatalogUpdated } from './remoteCatalog';

export interface UniversitySuggestion {
  id: string;
  presetId: string;
  name: string;
  shortName: string;
  region: string;
  lms?: UniversityLmsType;
  scaleLabel: string;
  matchKind: 'preset' | 'directory' | 'region_inferred';
}

const REGION_HINTS: Array<{ pattern: RegExp; presetId: string; region: string; lms?: UniversityLmsType }> = [
  { pattern: /\b(saudi|ksa|riyadh|jeddah|dammam|dhahran|king saud|king fahd|king abdul|imam abdul|umm al[- ]?qura|taibah|qassim)\b/i, presetId: 'global-saudi-5', region: 'Saudi Arabia' },
  { pattern: /\b(uk|britain|british|england|scotland|wales|london|oxford|cambridge|manchester|edinburgh|bristol|warwick|imperial|ucl|king'?s college|leeds|birmingham|glasgow|sheffield|nottingham|hertfordshire|bue)\b/i, presetId: 'global-uk-honours', region: 'United Kingdom / UK System' },
  { pattern: /\b(canada|canadian|ontario|toronto|waterloo|western|mcmaster|queen'?s|york|ottawa|carleton|ryerson|metropolitan)\b/i, presetId: 'global-canada-4', region: 'Canada' },
  { pattern: /\b(german|germany|munich|berlin|rwth|aachen|tu\b|tum\b|guc|giu|kit\b|eth\b)\b/i, presetId: 'global-german-eq', region: 'Germany / German System' },
  { pattern: /\b(australia|australian|wollongong|uowd|murdoch|sydney|melbourne|monash|unsw|uq\b|anu\b|adelaide|curtin|rmit|deakin|griffith|macquarie|uts\b)\b/i, presetId: 'global-australia-wam', region: 'Australia / WAM System' },
  { pattern: /\b(europe|european|ects|france|paris|sorbonne|spain|madrid|barcelona|italy|milan|rome|netherlands|amsterdam|delft|sweden|belgium|switzerland)\b/i, presetId: 'global-europe-ects', region: 'Europe (ECTS)' },
  { pattern: /\b(sharjah|uos)\b/i, presetId: 'uos', region: 'UAE', lms: 'blackboard' },
  { pattern: /\b(uae|emirates|abu dhabi|dubai|al ain|ajman|ras al khaimah|khalifa|nyuad|zayed|hct|kalba|khorfakkan|fujairah|skyline|hbmsu)\b/i, presetId: 'global-half-step-4', region: 'UAE' },
  { pattern: /\b(qatar|doha|qu\b|hbku)\b/i, presetId: 'global-half-step-4', region: 'Qatar' },
  { pattern: /\b(egypt|cairo|giza|alexandria|auc|msa|miu|aast|bue|galala|zewail|nile)\b/i, presetId: 'global-us-plus-minus-90', region: 'Egypt' },
  { pattern: /\b(kuwait|jordan|amman|irbid|bahrain|oman|muscat|lebanon|beirut)\b/i, presetId: 'global-us-plus-minus-90', region: 'MENA' },
];

/** Short readable label describing a preset's grading scale bands. */
export function formatScaleSummary(presetId: string): string {
  const preset = getUniversity(presetId);
  const top = preset.gradeScale[0];
  const topPoints = top ? top.points : 4;
  return `${preset.name} (${top?.letter || 'A'} ${top?.min ?? 90}%+ = ${topPoints} pts, pass ${preset.lowestPass})`;
}

function buildCatalog(): UniversitySuggestion[] {
  const items: UniversitySuggestion[] = [];
  const seenIds = new Set<string>();

  for (const u of UNIVERSITY_PRESETS) {
    if (u.id === GENERIC_UNIVERSITY_ID) continue;
    seenIds.add(u.id);
    items.push({
      id: u.id,
      presetId: u.id,
      name: u.name,
      shortName: u.shortName,
      region: 'UAE',
      lms: u.lms || 'blackboard',
      scaleLabel: formatScaleSummary(u.id),
      matchKind: 'preset',
    });
  }

  for (const p of POPULAR_LMS_UNIVERSITIES) {
    if (seenIds.has(p.id)) continue;
    seenIds.add(p.id);
    items.push({
      id: p.id,
      presetId: p.scaleId,
      name: p.name,
      shortName: p.shortName,
      region: p.region,
      lms: p.lms,
      scaleLabel: formatScaleSummary(p.scaleId),
      matchKind: 'directory',
    });
  }

  return items;
}

let CATALOG: UniversitySuggestion[] = buildCatalog();

/** Rebuilds the in-memory search catalog after a dynamic remote catalog update. */
export function rebuildUniversitySearchCatalog(): void {
  CATALOG = buildCatalog();
}

onUniversityCatalogUpdated(() => {
  CATALOG = buildCatalog();
});

function scoreMatch(entry: UniversitySuggestion, tokens: string[], fullQuery: string): number {
  const nameL = entry.name.toLowerCase();
  const shortL = entry.shortName.toLowerCase();
  const regionL = entry.region.toLowerCase();
  const idL = entry.id.toLowerCase();

  if (shortL === fullQuery || idL === fullQuery || nameL === fullQuery) return 100;
  if (shortL.startsWith(fullQuery) || idL.startsWith(fullQuery)) return 90;
  if (nameL.startsWith(fullQuery)) return 80;

  let hits = 0;
  for (const t of tokens) {
    if (shortL.includes(t) || idL.includes(t)) hits += 30;
    else if (nameL.includes(t)) hits += 22;
    else if (regionL.includes(t)) hits += 10;
    else return 0;
  }
  return Math.min(75, hits + (entry.matchKind === 'preset' ? 5 : 0));
}

/** Searches built-in university presets and popular global LMS institutions by typed query. */
export function searchUniversities(rawQuery: string, limit = 8): UniversitySuggestion[] {
  const query = (rawQuery || '').trim().toLowerCase();
  if (!query) return CATALOG.slice(0, limit);

  const tokens = query.split(/[\s,()\-_/]+/).filter(Boolean);
  if (!tokens.length) return CATALOG.slice(0, limit);

  return CATALOG
    .map(entry => ({ entry, score: scoreMatch(entry, tokens, query) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))
    .slice(0, limit)
    .map(x => x.entry);
}

/**
 * Recommends a catalog university or closest regional/system grading scale preset from a user-typed
 * university name so onboarding picks an accurate default without manual table lookup.
 */
export function recommendScaleForUniversityQuery(rawQuery: string): UniversitySuggestion {
  const clean = (rawQuery || '').trim();
  const direct = searchUniversities(clean, 1);
  if (direct.length > 0 && clean.length >= 2) {
    return direct[0];
  }

  for (const hint of REGION_HINTS) {
    if (hint.pattern.test(clean)) {
      const preset = getUniversity(hint.presetId);
      return {
        id: `inferred_${hint.presetId}`,
        presetId: preset.id,
        name: clean || preset.name,
        shortName: preset.shortName,
        region: hint.region,
        ...(hint.lms ? { lms: hint.lms } : {}),
        scaleLabel: formatScaleSummary(preset.id),
        matchKind: 'region_inferred',
      };
    }
  }

  const fallback = GLOBAL_SCALE_PRESETS[0] || getUniversity('other');
  return {
    id: `inferred_${fallback.id}`,
    presetId: fallback.id,
    name: clean || 'Your University',
    shortName: fallback.shortName,
    region: 'International',
    scaleLabel: formatScaleSummary(fallback.id),
    matchKind: 'region_inferred',
  };
}
