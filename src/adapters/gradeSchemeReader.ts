import { convertSchemeRowsToGradeScale } from '../core/gradeScaleParser';
import type { GradeRow } from '../core/universities';
import { fetchAdapterJson, fetchAdapterText, stripHtmlText } from './adapterUtils';
import type { AdapterFetch } from './types';

function extractCanvasSchemeRows(schemeRaw: unknown): GradeRow[] | null {
  if (!Array.isArray(schemeRaw) || schemeRaw.length < 3) return null;
  const rawVals = schemeRaw
    .map((entry: any) => {
      if (Array.isArray(entry) && entry.length >= 2) {
        return { letter: String(entry[0] || '').trim(), val: Number(entry[1]) };
      }
      if (entry && typeof entry === 'object') {
        return { letter: String(entry.name ?? entry.letter ?? '').trim(), val: Number(entry.value ?? entry.min) };
      }
      return null;
    })
    .filter((x): x is { letter: string; val: number } => Boolean(x && x.letter && Number.isFinite(x.val) && x.val >= 0));
  if (rawVals.length < 3) return null;
  const maxVal = Math.max(...rawVals.map(r => r.val));
  const scaleFactor = maxVal <= 1.01 ? 100 : 1;
  return convertSchemeRowsToGradeScale(
    rawVals.map(r => ({ letter: r.letter, min: Math.round(r.val * scaleFactor * 100) / 100 }))
  );
}

/** Extracts grading scale from Canvas inline course objects, course grading standards, or account standards. */
export async function detectCanvasGradeScale(
  fetchFn: AdapterFetch,
  rawCourses: any[],
  courseIds: string[],
  signal?: AbortSignal
): Promise<GradeRow[] | null> {
  for (const c of rawCourses) {
    const inline = extractCanvasSchemeRows(c?.grading_scheme);
    if (inline) return inline;
  }
  for (const cid of courseIds.slice(0, 3)) {
    if (signal?.aborted) break;
    const res = await fetchAdapterJson(fetchFn, `/api/v1/courses/${encodeURIComponent(cid)}/grading_standards`, { signal });
    if (res.ok && Array.isArray(res.data)) {
      for (const std of res.data) {
        const parsed = extractCanvasSchemeRows(std?.grading_scheme);
        if (parsed) return parsed;
      }
    }
  }
  return null;
}

/** Extracts Blackboard Ultra/Learn course gradebook schema when exposed over REST. */
export async function detectBlackboardGradeScale(
  fetchFn: AdapterFetch,
  courseIds: string[],
  signal?: AbortSignal
): Promise<GradeRow[] | null> {
  for (const cid of courseIds.slice(0, 2)) {
    if (signal?.aborted) break;
    const res = await fetchAdapterJson(
      fetchFn,
      `/learn/api/public/v1/courses/${encodeURIComponent(cid)}/gradebook/schemas`,
      { signal }
    );
    const list: any[] = res.ok && Array.isArray(res.data?.results) ? res.data.results : [];
    for (const schema of list) {
      if (!schema || !Array.isArray(schema.symbols) || schema.symbols.length < 3) continue;
      if (schema.scaleType && schema.scaleType !== 'Percent' && schema.scaleType !== 'Tabular') continue;
      const rows = schema.symbols
        .map((sym: any) => ({
          letter: String(sym?.text ?? '').trim(),
          min: Number(sym?.lowerBound)
        }))
        .filter((r: { letter: string; min: number }) => r.letter && Number.isFinite(r.min) && r.min >= 0 && r.min <= 100);
      const scale = convertSchemeRowsToGradeScale(rows);
      if (scale) return scale;
    }
  }
  return null;
}

/** Extracts D2L Brightspace course grading scheme ranges (`Ranges: [{ Symbol, PercentStart }]`). */
export async function detectBrightspaceGradeScale(
  fetchFn: AdapterFetch,
  leVer: string,
  courseIds: string[],
  signal?: AbortSignal
): Promise<GradeRow[] | null> {
  for (const cid of courseIds.slice(0, 2)) {
    if (signal?.aborted) break;
    const res = await fetchAdapterJson(
      fetchFn,
      `/d2l/api/le/${encodeURIComponent(leVer)}/${encodeURIComponent(cid)}/grades/schemes/`,
      { signal }
    );
    const schemes: any[] = res.ok && Array.isArray(res.data) ? res.data : [];
    for (const scheme of schemes) {
      if (!Array.isArray(scheme?.Ranges) || scheme.Ranges.length < 3) continue;
      const rows = scheme.Ranges
        .map((rng: any) => ({
          letter: String(rng?.Symbol ?? '').trim(),
          min: Number(rng?.PercentStart)
        }))
        .filter((r: { letter: string; min: number }) => r.letter && Number.isFinite(r.min) && r.min >= 0 && r.min <= 100);
      const scale = convertSchemeRowsToGradeScale(rows);
      if (scale) return scale;
    }
  }
  return null;
}

/** Extracts Moodle grade letter boundary tables when accessible to the signed-in user (non-fatal on 403). */
export async function detectMoodleGradeScale(
  fetchFn: AdapterFetch,
  courseIds: string[],
  signal?: AbortSignal
): Promise<GradeRow[] | null> {
  const cid = courseIds[0];
  if (!cid || signal?.aborted) return null;
  const res = await fetchAdapterText(fetchFn, `/grade/edit/letter/index.php?id=${encodeURIComponent(cid)}`, { signal });
  if (!res.ok || !res.html) return null;

  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const parsed: Array<{ letter: string; min: number }> = [];
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(res.html)) !== null) {
    const cells: string[] = [];
    const cellRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cm: RegExpExecArray | null;
    while ((cm = cellRe.exec(rm[1])) !== null) {
      const val = stripHtmlText(cm[1]);
      if (val) cells.push(val);
    }
    if (cells.length < 2) continue;
    let letter = '';
    let min: number | null = null;
    for (const cell of cells) {
      const mPct = cell.match(/^(\d+(?:\.\d+)?)\s*%?$/);
      if (mPct) {
        const n = Number(mPct[1]);
        if (Number.isFinite(n) && n >= 0 && n <= 100 && (min === null || n < min)) min = n;
      } else if (!letter && /^[A-Za-z0-9:+-]{1,6}$/.test(cell)) {
        letter = cell;
      }
    }
    if (letter && min !== null) parsed.push({ letter, min });
  }
  return convertSchemeRowsToGradeScale(parsed);
}
