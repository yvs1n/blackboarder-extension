import type {
  RecipeAnnouncementMap,
  RecipeCourseMap,
  RecipeDeadlineMap,
  RecipeEndpointSpec,
  RecipeGradeMap
} from './types';
import { normalizeLearnedDate, parseScoreAndMax, readPathValue } from './recipeRunner';

export interface CapturedNetworkExchange {
  method: 'GET' | 'POST';
  pathWithQuery: string;
  body?: unknown;
  json: unknown;
  capturedAt: string;
}

export type LearnerRole = 'courses' | 'deadlines' | 'grades' | 'announcements';

export interface CandidatePreviewItem {
  title: string;
  subtitle?: string;
  badge?: string;
  courseId?: string;
}

export interface LearnedCandidate<R extends LearnerRole = LearnerRole> {
  id: string;
  role: R;
  confidence: number;
  sourceKind: 'json_api' | 'dom';
  endpointLabel: string;
  templatedWithCourseId: boolean;
  spec: RecipeEndpointSpec & {
    map: R extends 'courses'
      ? RecipeCourseMap
      : R extends 'deadlines'
        ? RecipeDeadlineMap
        : R extends 'grades'
          ? RecipeGradeMap
          : RecipeAnnouncementMap;
  };
  previewItems: CandidatePreviewItem[];
  extractedCourseIds?: string[];
  extractedCoursesMap?: Array<{ id: string; name: string; code?: string }>;
}

const NOISE_URL_RE = /(?:analytics|telemetry|metrics|sentry|datadog|hotjar|i18n|locale|translations?|assets|favicon|ping|heartbeat|unread[_-]?count)/i;

export function isNoiseEndpoint(pathWithQuery: string): boolean {
  return NOISE_URL_RE.test(pathWithQuery || '');
}

interface ArraySlice {
  itemsPath: string;
  rows: Record<string, unknown>[];
}

export function findCandidateArrays(json: unknown, maxDepth = 5): ArraySlice[] {
  const out: ArraySlice[] = [];
  const walk = (node: unknown, path: string, depth: number) => {
    if (depth > maxDepth || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      const objs = node.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x));
      if (objs.length >= 1 && objs.length <= 500) {
        out.push({ itemsPath: path, rows: objs });
      }
      return;
    }
    for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      if (val && typeof val === 'object') {
        const nextPath = path ? `${path}.${key}` : key;
        walk(val, nextPath, depth + 1);
      }
    }
  };
  walk(json, '', 0);
  return out;
}

/** Collects flattened leaf/shallow dotted key paths across a few sample rows. */
function sampleObjectPaths(rows: Record<string, unknown>[]): string[] {
  const keys = new Set<string>();
  const sample = rows.slice(0, 6);
  const addKeys = (obj: Record<string, unknown>, prefix: string, depth: number) => {
    for (const [k, v] of Object.entries(obj)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      const p = prefix ? `${prefix}.${k}` : k;
      if (v === null || v === undefined || typeof v !== 'object' || Array.isArray(v)) {
        keys.add(p);
      } else if (depth < 2) {
        addKeys(v as Record<string, unknown>, p, depth + 1);
      }
    }
  };
  for (const row of sample) addKeys(row, '', 0);
  return Array.from(keys);
}

function pickField(paths: string[], patterns: RegExp[], exclude?: RegExp): string | undefined {
  for (const re of patterns) {
    const found = paths.find((p) => {
      const leaf = p.split('.').pop() || p;
      if (exclude && exclude.test(leaf)) return false;
      return re.test(leaf) || re.test(p);
    });
    if (found) return found;
  }
  return undefined;
}

function ratioMatching(rows: Record<string, unknown>[], path: string, pred: (val: unknown) => boolean): number {
  if (!rows.length) return 0;
  let hits = 0;
  for (const r of rows) {
    if (pred(readPathValue(r, path))) hits++;
  }
  return hits / rows.length;
}

function buildTemplatedPath(
  pathWithQuery: string,
  confirmedCourseIds: string[]
): { templatedPath: string; matchedCourseId?: string; templated: boolean } {
  if (!confirmedCourseIds.length) {
    return { templatedPath: pathWithQuery, templated: false };
  }
  const cleanIds = [...new Set(confirmedCourseIds.map(s => String(s || '').trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length);

  try {
    const u = new URL(pathWithQuery, 'https://portal.invalid');
    for (const cid of cleanIds) {
      const encoded = encodeURIComponent(cid);
      const segs = u.pathname.split('/');
      const idx = segs.findIndex(s => s === cid || s === encoded);
      if (idx !== -1 && (cid.length >= 2 || /course|subject|class|section/i.test(segs[idx - 1] || ''))) {
        segs[idx] = '{courseId}';
        u.pathname = segs.join('/');
        return {
          templatedPath: decodeURIComponent(`${u.pathname}${u.search}`).replace(/\{courseId\}/g, '{courseId}'),
          matchedCourseId: cid,
          templated: true
        };
      }
      for (const [k, v] of u.searchParams.entries()) {
        if ((v === cid || v === encoded) && (cid.length >= 3 || /course|cid|subject|class/i.test(k))) {
          u.searchParams.set(k, 'COURSE_PLACEHOLDER_TOKEN');
          return {
            templatedPath: `${u.pathname}${u.search}`.replace('COURSE_PLACEHOLDER_TOKEN', '{courseId}'),
            matchedCourseId: cid,
            templated: true
          };
        }
      }
    }
  } catch {}

  return { templatedPath: pathWithQuery, templated: false };
}

export function detectCoursesCandidates(captures: CapturedNetworkExchange[]): LearnedCandidate<'courses'>[] {
  const candidates: LearnedCandidate<'courses'>[] = [];
  for (const cap of captures) {
    if (isNoiseEndpoint(cap.pathWithQuery)) continue;
    for (const slice of findCandidateArrays(cap.json)) {
      if (slice.rows.length < 1 || slice.rows.length > 80) continue;
      const paths = sampleObjectPaths(slice.rows);
      const idField = pickField(paths, [/^(?:course_?id|subject_?id|cid|id)$/i, /id$/i]);
      const nameField = pickField(paths, [/^(?:course_?name|subject_?name|course_?title|name|title|full_?name|label)$/i, /(?:course|subject).*name/i], /file|user|teacher|instructor/i);
      const codeField = pickField(paths, [/^(?:course_?code|code|short_?name|number|crn|catalog)$/i, /code$/i]);
      const colorField = pickField(paths, [/^(?:color|course_?color|hex)$/i]);
      if (!idField || !nameField || idField === nameField) continue;
      if (pickField(paths, [/^(?:due_?at|due_?date|deadline|submit_?by|score|max_?score|points_?possible)$/i])) continue;
      if (!codeField && pickField(paths, [/^(?:body|message|content|html_?body)$/i])) continue;

      const validNames = ratioMatching(slice.rows, nameField, v => typeof v === 'string' && v.trim().length >= 3 && v.trim().length <= 140);
      if (validNames < 0.7) continue;

      let score = 45;
      if (/course|subject|enroll|section|module|class/i.test(cap.pathWithQuery)) score += 30;
      if (codeField) score += 12;
      if (slice.rows.length >= 2 && slice.rows.length <= 20) score += 10;
      if (/notification|log|audit|stream|activity|message/i.test(cap.pathWithQuery)) score -= 25;

      const extractedCoursesMap = slice.rows
        .map(r => ({
          id: String(readPathValue(r, idField) ?? '').trim(),
          name: String(readPathValue(r, nameField) ?? '').trim(),
          code: codeField ? String(readPathValue(r, codeField) ?? '').trim() : undefined
        }))
        .filter(c => c.id && c.name);
      if (!extractedCoursesMap.length) continue;

      candidates.push({
        id: `cand_courses_${cap.pathWithQuery}_${slice.itemsPath}`,
        role: 'courses',
        confidence: score,
        sourceKind: 'json_api',
        endpointLabel: cap.pathWithQuery,
        templatedWithCourseId: false,
        spec: {
          mode: 'json_api',
          method: cap.method,
          pathTemplate: cap.pathWithQuery,
          ...(slice.itemsPath ? { itemsPath: slice.itemsPath } : {}),
          ...(cap.body !== undefined ? { body: cap.body } : {}),
          map: {
            idField,
            nameField,
            ...(codeField ? { codeField } : {}),
            ...(colorField ? { colorField } : {})
          }
        },
        previewItems: extractedCoursesMap.slice(0, 6).map(c => ({
          title: c.name,
          subtitle: c.code ? `Code: ${c.code}` : `ID: ${c.id}`,
          courseId: c.id
        })),
        extractedCourseIds: extractedCoursesMap.map(c => c.id),
        extractedCoursesMap
      });
    }
  }
  return candidates.sort((a, b) => b.confidence - a.confidence);
}

export function detectDeadlinesCandidates(
  captures: CapturedNetworkExchange[],
  confirmedCourseIds: string[] = []
): LearnedCandidate<'deadlines'>[] {
  const byTemplateKey = new Map<string, LearnedCandidate<'deadlines'>>();
  for (const cap of captures) {
    if (isNoiseEndpoint(cap.pathWithQuery)) continue;
    const { templatedPath, matchedCourseId, templated } = buildTemplatedPath(cap.pathWithQuery, confirmedCourseIds);

    for (const slice of findCandidateArrays(cap.json)) {
      if (slice.rows.length < 1) continue;
      const paths = sampleObjectPaths(slice.rows);
      const idField = pickField(paths, [/^(?:id|assignment_?id|quiz_?id|event_?id|task_?id)$/i, /id$/i]);
      const titleField = pickField(paths, [/^(?:title|name|assignment|task_?name|summary|subject)$/i, /title|name/i], /course|file|author|user/i);
      const dueDateField = pickField(paths, [/^(?:due_?at|due_?date|deadline|due|end_?at|end_?date|submit_?by|lock_?at|start_?at)$/i, /due|deadline|end_?(?:at|date)/i]);
      if (!titleField || !dueDateField) continue;

      const validDates = ratioMatching(slice.rows, dueDateField, v => Boolean(normalizeLearnedDate(v)));
      if (validDates < 0.5) continue;

      const courseIdField = pickField(paths, [/^(?:course_?id|subject_?id|cid|context_?id)$/i]);
      const courseNameField = pickField(paths, [/^(?:course_?name|subject_?name|context_?name|course)$/i]);
      const descriptionField = pickField(paths, [/^(?:description|body|details|instructions|notes)$/i]);
      const pointsField = pickField(paths, [/^(?:points_?possible|max_?points|max_?score|points|weight)$/i]);

      let score = 45 + Math.round(validDates * 25);
      if (templated) score += 20;
      if (/assign|quiz|exam|deadlin|calendar|event|upcoming|todo|planner|task/i.test(cap.pathWithQuery)) score += 20;
      if (/gradebook|submission|transcript|payment/i.test(cap.pathWithQuery) && !/assign/i.test(cap.pathWithQuery)) score -= 15;

      const previews: CandidatePreviewItem[] = [];
      for (const r of slice.rows.slice(0, 6)) {
        const title = String(readPathValue(r, titleField) ?? '').trim();
        const due = normalizeLearnedDate(readPathValue(r, dueDateField));
        if (!title || !due) continue;
        const cLabel = courseNameField ? String(readPathValue(r, courseNameField) ?? '').trim() : (matchedCourseId || '');
        previews.push({
          title,
          subtitle: `Due ${due.slice(0, 10)}${cLabel ? ` · ${cLabel}` : ''}`,
          badge: templated ? '{courseId}' : undefined,
          courseId: matchedCourseId
        });
      }
      if (!previews.length) continue;

      const key = `${cap.method}:${templatedPath}:${slice.itemsPath}`;
      const existing = byTemplateKey.get(key);
      if (existing) {
        const mergedPreviews = [...existing.previewItems, ...previews].slice(0, 8);
        existing.previewItems = mergedPreviews;
        existing.confidence = Math.max(existing.confidence, score + 5);
      } else {
        byTemplateKey.set(key, {
          id: `cand_deadlines_${key}`,
          role: 'deadlines',
          confidence: score,
          sourceKind: 'json_api',
          endpointLabel: templatedPath,
          templatedWithCourseId: templated,
          spec: {
            mode: 'json_api',
            method: cap.method,
            pathTemplate: templatedPath,
            ...(slice.itemsPath ? { itemsPath: slice.itemsPath } : {}),
            ...(cap.body !== undefined ? { body: cap.body } : {}),
            map: {
              ...(idField ? { idField } : {}),
              titleField,
              dueDateField,
              ...(descriptionField ? { descriptionField } : {}),
              ...(courseIdField ? { courseIdField } : {}),
              ...(courseNameField ? { courseNameField } : {}),
              ...(pointsField ? { pointsField } : {})
            }
          },
          previewItems: previews
        });
      }
    }
  }
  return Array.from(byTemplateKey.values()).sort((a, b) => b.confidence - a.confidence);
}

export function detectGradesCandidates(
  captures: CapturedNetworkExchange[],
  confirmedCourseIds: string[] = []
): LearnedCandidate<'grades'>[] {
  const byTemplateKey = new Map<string, LearnedCandidate<'grades'>>();
  for (const cap of captures) {
    if (isNoiseEndpoint(cap.pathWithQuery)) continue;
    const { templatedPath, matchedCourseId, templated } = buildTemplatedPath(cap.pathWithQuery, confirmedCourseIds);

    for (const slice of findCandidateArrays(cap.json)) {
      if (slice.rows.length < 1) continue;
      const paths = sampleObjectPaths(slice.rows);
      const idField = pickField(paths, [/^(?:id|column_?id|grade_?id|assignment_?id|item_?id)$/i, /id$/i]);
      const titleField = pickField(paths, [/^(?:title|name|column_?name|assessment|assignment_?name|item|label)$/i, /title|name/i], /course|user|student|file/i);
      const scoreField = pickField(paths, [/^(?:score|grade|mark|earned|points|numeric_?score|submission\.score|displayGrade\.text)$/i, /score|grade|mark|points/i], /max|possible|out_?of|total_?points/i);
      const maxScoreField = pickField(paths, [/^(?:max_?score|points_?possible|possible|max_?points|out_?of|max)$/i]);
      if (!titleField || !scoreField) continue;

      const numericRatio = ratioMatching(slice.rows, scoreField, (v) => typeof parseScoreAndMax(v).score === 'number');
      if (numericRatio === 0 && !/grade|mark|score|result/i.test(cap.pathWithQuery)) continue;

      const courseIdField = pickField(paths, [/^(?:course_?id|subject_?id|cid)$/i]);
      const courseNameField = pickField(paths, [/^(?:course_?name|subject_?name|course)$/i]);
      const gradedAtField = pickField(paths, [/^(?:graded_?at|graded_?date|updated_?at|date)$/i]);
      const dueDateField = pickField(paths, [/^(?:due_?at|due_?date|due)$/i]);

      let score = 40 + Math.round(numericRatio * 30);
      if (templated) score += 20;
      if (/grade|mark|score|submission|result/i.test(cap.pathWithQuery)) score += 20;
      if (maxScoreField) score += 8;

      const previews: CandidatePreviewItem[] = [];
      for (const r of slice.rows.slice(0, 6)) {
        const title = String(readPathValue(r, titleField) ?? '').trim();
        if (!title) continue;
        const parsed = parseScoreAndMax(readPathValue(r, scoreField), maxScoreField ? readPathValue(r, maxScoreField) : undefined);
        previews.push({
          title,
          subtitle: parsed.scoreDisplay || 'Pending',
          badge: templated ? '{courseId}' : undefined,
          courseId: matchedCourseId
        });
      }
      if (!previews.length) continue;

      const key = `${cap.method}:${templatedPath}:${slice.itemsPath}`;
      const existing = byTemplateKey.get(key);
      if (existing) {
        existing.previewItems = [...existing.previewItems, ...previews].slice(0, 8);
        existing.confidence = Math.max(existing.confidence, score + 5);
      } else {
        byTemplateKey.set(key, {
          id: `cand_grades_${key}`,
          role: 'grades',
          confidence: score,
          sourceKind: 'json_api',
          endpointLabel: templatedPath,
          templatedWithCourseId: templated,
          spec: {
            mode: 'json_api',
            method: cap.method,
            pathTemplate: templatedPath,
            ...(slice.itemsPath ? { itemsPath: slice.itemsPath } : {}),
            ...(cap.body !== undefined ? { body: cap.body } : {}),
            map: {
              ...(idField ? { idField } : {}),
              titleField,
              scoreField,
              ...(maxScoreField ? { maxScoreField } : {}),
              ...(gradedAtField ? { gradedAtField } : {}),
              ...(dueDateField ? { dueDateField } : {}),
              ...(courseIdField ? { courseIdField } : {}),
              ...(courseNameField ? { courseNameField } : {})
            }
          },
          previewItems: previews
        });
      }
    }
  }
  return Array.from(byTemplateKey.values()).sort((a, b) => b.confidence - a.confidence);
}

export function detectAnnouncementsCandidates(
  captures: CapturedNetworkExchange[],
  confirmedCourseIds: string[] = []
): LearnedCandidate<'announcements'>[] {
  const byTemplateKey = new Map<string, LearnedCandidate<'announcements'>>();
  for (const cap of captures) {
    if (isNoiseEndpoint(cap.pathWithQuery)) continue;
    const { templatedPath, matchedCourseId, templated } = buildTemplatedPath(cap.pathWithQuery, confirmedCourseIds);

    for (const slice of findCandidateArrays(cap.json)) {
      if (slice.rows.length < 1) continue;
      const paths = sampleObjectPaths(slice.rows);
      const idField = pickField(paths, [/^(?:id|announcement_?id|notice_?id|post_?id)$/i, /id$/i]);
      const titleField = pickField(paths, [/^(?:title|subject|headline|topic)$/i, /title|subject/i], /course/i);
      const bodyField = pickField(paths, [/^(?:message|body|content|html|description|text)$/i, /body|message|content/i]);
      if (!titleField || !bodyField) continue;

      const textRatio = ratioMatching(slice.rows, bodyField, v => typeof v === 'string' && v.trim().length >= 15);
      if (textRatio < 0.5) continue;

      const dateField = pickField(paths, [/^(?:posted_?at|created_?at|published_?at|date|created)$/i]);
      const courseIdField = pickField(paths, [/^(?:course_?id|subject_?id|context_?id)$/i]);
      const courseNameField = pickField(paths, [/^(?:course_?name|subject_?name)$/i]);

      let score = 45 + Math.round(textRatio * 20);
      if (/announce|notice|news|discussion|post|stream/i.test(cap.pathWithQuery)) score += 25;
      if (templated) score += 15;

      const previews: CandidatePreviewItem[] = slice.rows.slice(0, 6).map((r) => {
        const title = String(readPathValue(r, titleField) ?? '').trim();
        const snippet = String(readPathValue(r, bodyField) ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 72);
        return {
          title: title || 'Notice',
          subtitle: snippet,
          badge: templated ? '{courseId}' : undefined,
          courseId: matchedCourseId
        };
      }).filter(p => p.title);
      if (!previews.length) continue;

      const key = `${cap.method}:${templatedPath}:${slice.itemsPath}`;
      if (!byTemplateKey.has(key)) {
        byTemplateKey.set(key, {
          id: `cand_ann_${key}`,
          role: 'announcements',
          confidence: score,
          sourceKind: 'json_api',
          endpointLabel: templatedPath,
          templatedWithCourseId: templated,
          spec: {
            mode: 'json_api',
            method: cap.method,
            pathTemplate: templatedPath,
            ...(slice.itemsPath ? { itemsPath: slice.itemsPath } : {}),
            ...(cap.body !== undefined ? { body: cap.body } : {}),
            map: {
              ...(idField ? { idField } : {}),
              titleField,
              bodyField,
              ...(dateField ? { dateField } : {}),
              ...(courseIdField ? { courseIdField } : {}),
              ...(courseNameField ? { courseNameField } : {})
            }
          },
          previewItems: previews
        });
      }
    }
  }
  return Array.from(byTemplateKey.values()).sort((a, b) => b.confidence - a.confidence);
}
