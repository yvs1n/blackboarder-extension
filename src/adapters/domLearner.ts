import type { Announcement, DeadlineTask, TaskSubmissionUpdate } from '../types';
import type { CourseMeta } from '../scan/blackboardApi';
import type { SiteRecipe } from './types';
import type { LearnedCandidate } from './lmsLearner';
import { extractDeadlinesLocally } from '../engine/localExtractor';
import { inferRecipeTaskType, normalizeLearnedDate, parseScoreAndMax } from './recipeRunner';

const COURSE_CODE_IN_TEXT = /\b([A-Z]{2,6}[\s-]?\d{3,4}[A-Z]?|\d{4}[\s-]?\d{3})\b/;
const DATE_FRAGMENT_RE = /(?:\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:,?\s+\d{4})?|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b)/i;

function buildScopedSelector(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const parent = el.parentElement;
  const classes = Array.from(el.classList).filter(c => /^[A-Za-z_-][A-Za-z0-9_-]{1,35}$/.test(c) && !/active|selected|hover|focus/i.test(c));
  if (parent && parent.id && /^[A-Za-z_-][A-Za-z0-9_-]{1,40}$/.test(parent.id)) {
    return classes.length ? `#${parent.id} > ${tag}.${classes[0]}` : `#${parent.id} > ${tag}`;
  }
  if (classes.length) {
    return `${tag}.${classes[0]}`;
  }
  if (parent) {
    const pClasses = Array.from(parent.classList).filter(c => /^[A-Za-z_-][A-Za-z0-9_-]{1,35}$/.test(c));
    if (pClasses.length) return `.${pClasses[0]} > ${tag}`;
  }
  return tag;
}

function rowTextCells(row: Element): string[] {
  const cells = Array.from(row.querySelectorAll('td, th, h2, h3, h4, strong, a, span, div, p'))
    .filter(c => c.children.length === 0)
    .map(c => (c.textContent || '').replace(/\s+/g, ' ').trim())
    .filter(t => t.length > 0 && t.length <= 160);
  const uniq: string[] = [];
  for (const t of cells) {
    if (!uniq.includes(t)) uniq.push(t);
  }
  return uniq.length ? uniq : [(row.textContent || '').replace(/\s+/g, ' ').trim()].filter(Boolean);
}

/**
 * Inspects rendered HTML tables/cards/lists in a server-rendered portal page to propose
 * declarative CSS `rowSelector` candidates when no JSON API requests were captured.
 */
export function discoverDomCandidates(doc: Document, pathname: string): {
  courses: LearnedCandidate<'courses'>[];
  deadlines: LearnedCandidate<'deadlines'>[];
  grades: LearnedCandidate<'grades'>[];
} {
  const courses: LearnedCandidate<'courses'>[] = [];
  const deadlines: LearnedCandidate<'deadlines'>[] = [];
  const grades: LearnedCandidate<'grades'>[] = [];

  if (!doc || typeof doc.querySelectorAll !== 'function') {
    return { courses, deadlines, grades };
  }

  const seenSelectors = new Set<string>();
  const rawContainers = Array.from(
    doc.querySelectorAll('table tbody, [role="list"], ul, ol, .courses, .assignments, .grades, [class*="list"], [class*="grid"], main')
  ).slice(0, 60);

  for (const container of rawContainers) {
    const children = Array.from(container.children).filter(el => !/^(?:thead|script|style|hr|br)$/i.test(el.tagName));
    if (children.length < 2 || children.length > 100) continue;

    const firstSel = buildScopedSelector(children[0]);
    if (!firstSel || seenSelectors.has(firstSel)) continue;
    const matchedRows = Array.from(doc.querySelectorAll(firstSel));
    if (matchedRows.length < 2 || matchedRows.length > 120) continue;
    seenSelectors.add(firstSel);

    const parsedRows = matchedRows.map(r => rowTextCells(r)).filter(cells => cells.length >= 1);
    if (parsedRows.length < 2) continue;

    // Score DOM rows as Deadlines, Grades, or Courses
    let dateRows = 0;
    let gradeRows = 0;
    let courseLikeRows = 0;

    for (const cells of parsedRows) {
      const joined = cells.join(' · ');
      if (DATE_FRAGMENT_RE.test(joined)) dateRows++;
      if (cells.some(c => typeof parseScoreAndMax(c).score === 'number' && /\/|%|\bpts?\b/i.test(c))) gradeRows++;
      if (COURSE_CODE_IN_TEXT.test(joined) || (cells[0] && cells[0].length >= 4 && cells[0].length <= 80 && cells.length <= 3)) {
        courseLikeRows++;
      }
    }

    const total = parsedRows.length;
    if (gradeRows / total >= 0.45) {
      grades.push({
        id: `dom_grades_${firstSel}`,
        role: 'grades',
        confidence: 55 + Math.round((gradeRows / total) * 25),
        sourceKind: 'dom',
        endpointLabel: `${pathname} (${firstSel})`,
        templatedWithCourseId: false,
        spec: {
          mode: 'dom',
          pagePathPattern: pathname,
          rowSelector: firstSel,
          map: { titleField: 'cell:0', scoreField: 'cell:auto-score' }
        },
        previewItems: parsedRows.slice(0, 5).map(cells => ({
          title: cells[0] || 'Graded Item',
          subtitle: cells.find(c => typeof parseScoreAndMax(c).score === 'number') || cells[1] || ''
        }))
      });
    } else if (dateRows / total >= 0.45) {
      deadlines.push({
        id: `dom_deadlines_${firstSel}`,
        role: 'deadlines',
        confidence: 55 + Math.round((dateRows / total) * 25),
        sourceKind: 'dom',
        endpointLabel: `${pathname} (${firstSel})`,
        templatedWithCourseId: false,
        spec: {
          mode: 'dom',
          pagePathPattern: pathname,
          rowSelector: firstSel,
          map: { titleField: 'cell:0', dueDateField: 'cell:auto-date' }
        },
        previewItems: parsedRows.slice(0, 5).map(cells => {
          const dateText = cells.find(c => DATE_FRAGMENT_RE.test(c) && normalizeLearnedDate(c));
          return {
            title: cells[0] || 'Task',
            subtitle: dateText ? `Due ${normalizeLearnedDate(dateText).slice(0, 10)}` : (cells[1] || '')
          };
        })
      });
    } else if (courseLikeRows / total >= 0.5 && total <= 25) {
      courses.push({
        id: `dom_courses_${firstSel}`,
        role: 'courses',
        confidence: 48 + Math.round((courseLikeRows / total) * 20),
        sourceKind: 'dom',
        endpointLabel: `${pathname} (${firstSel})`,
        templatedWithCourseId: false,
        spec: {
          mode: 'dom',
          pagePathPattern: pathname,
          rowSelector: firstSel,
          map: { idField: 'cell:slug', nameField: 'cell:0', codeField: 'cell:auto-code' }
        },
        previewItems: parsedRows.slice(0, 6).map(cells => {
          const codeMatch = cells.join(' ').match(COURSE_CODE_IN_TEXT);
          return {
            title: cells[0] || 'Course',
            subtitle: codeMatch ? `Code: ${codeMatch[1]}` : 'Page DOM list'
          };
        })
      });
    }
  }

  courses.sort((a, b) => b.confidence - a.confidence);
  deadlines.sort((a, b) => b.confidence - a.confidence);
  grades.sort((a, b) => b.confidence - a.confidence);
  return { courses, deadlines, grades };
}

/**
 * Extracts courses, deadlines, and grades from HTML tables/lists inside an active tab using
 * declarative CSS `rowSelector` specs saved on a `SiteRecipe`.
 */
export function extractDomRecipeData(
  doc: Document,
  pathname: string,
  recipe: SiteRecipe
): {
  courses: Array<{ id: string; code: string; name: string }>;
  directTasks: DeadlineTask[];
  submissionUpdates: TaskSubmissionUpdate[];
} {
  const courses: Array<{ id: string; code: string; name: string }> = [];
  const directTasks: DeadlineTask[] = [];
  const submissionUpdates: TaskSubmissionUpdate[] = [];
  if (!doc || typeof doc.querySelectorAll !== 'function') {
    return { courses, directTasks, submissionUpdates };
  }

  const matchesPage = (pattern?: string) => !pattern || pathname.includes(pattern) || pattern === '*';
  const nowIso = new Date().toISOString();

  if (recipe.courses?.mode === 'dom' && recipe.courses.rowSelector && matchesPage(recipe.courses.pagePathPattern)) {
    const rows = Array.from(doc.querySelectorAll(recipe.courses.rowSelector));
    for (const row of rows) {
      const cells = rowTextCells(row);
      const name = (cells[0] || '').trim();
      if (!name) continue;
      const codeMatch = cells.join(' ').match(COURSE_CODE_IN_TEXT);
      const code = codeMatch ? codeMatch[1].replace(/\s+/g, '') : '';
      const id = (code || name).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48);
      courses.push({ id, code, name });
    }
  }

  const fallbackMeta: CourseMeta = courses[0]
    ? { code: courses[0].code, name: courses[0].name }
    : { code: '', name: recipe.name || recipe.host };

  if (recipe.deadlines?.mode === 'dom' && recipe.deadlines.rowSelector && matchesPage(recipe.deadlines.pagePathPattern)) {
    const rows = Array.from(doc.querySelectorAll(recipe.deadlines.rowSelector));
    for (const row of rows) {
      const cells = rowTextCells(row);
      const title = (cells[0] || '').trim();
      const rawDate = cells.find(c => DATE_FRAGMENT_RE.test(c) && normalizeLearnedDate(c));
      const dueDate = normalizeLearnedDate(rawDate || cells[1] || '');
      if (!title || !dueDate) continue;
      const courseMatch = courses.find(c => cells.some(cell => cell.includes(c.code || '__none__') || cell.includes(c.name)));
      const meta = courseMatch ? { code: courseMatch.code, name: courseMatch.name } : fallbackMeta;
      const type = inferRecipeTaskType(title);
      directTasks.push({
        id: `rcp_dom_${recipe.host}_${title.replace(/[^A-Za-z0-9]/g, '_').slice(0, 32)}_${dueDate.slice(0, 10)}`,
        courseCode: meta.code,
        courseName: meta.name,
        title,
        description: cells.slice(1).join(' · '),
        dueDate,
        hasSpecificTime: /T\d{2}:\d{2}/.test(dueDate) && !dueDate.endsWith('T00:00:00.000Z'),
        type,
        priority: type === 'exam' || type === 'quiz' ? 'high' : 'medium',
        status: 'pending',
        sourceSnippet: `${recipe.name} Page`,
        confidence: 0.9,
        extractedBy: 'local',
        createdAt: nowIso,
        updatedAt: nowIso
      });
    }
  }

  if (recipe.grades?.mode === 'dom' && recipe.grades.rowSelector && matchesPage(recipe.grades.pagePathPattern)) {
    const rows = Array.from(doc.querySelectorAll(recipe.grades.rowSelector));
    for (const row of rows) {
      const cells = rowTextCells(row);
      const title = (cells[0] || '').trim();
      const scoreCell = cells.find(c => typeof parseScoreAndMax(c).score === 'number');
      if (!title || !scoreCell) continue;
      const parsed = parseScoreAndMax(scoreCell);
      if (typeof parsed.score !== 'number') continue;
      const courseMatch = courses.find(c => cells.some(cell => cell.includes(c.code || '__none__') || cell.includes(c.name)));
      const meta = courseMatch ? { code: courseMatch.code, name: courseMatch.name } : fallbackMeta;
      submissionUpdates.push({
        courseCode: meta.code,
        courseName: meta.name,
        title,
        submissionStatus: 'graded',
        score: parsed.score,
        maxScore: parsed.maxScore,
        scoreDisplay: parsed.scoreDisplay,
        sourceId: `gb_dom_${recipe.host}_${title.replace(/[^A-Za-z0-9]/g, '_').slice(0, 40)}`
      });
    }
  }

  return { courses, directTasks, submissionUpdates };
}

function inferPortalCourseFromDoc(doc: Document, host: string): { code: string; name: string } {
  const titleEl = doc.querySelector('h1, [data-course-name], .course-title, .header-breadcrumbs a:last-child, header h2');
  const raw = (titleEl?.textContent || doc.title || '').replace(/\s+/g, ' ').trim();
  const codeMatch = raw.match(COURSE_CODE_IN_TEXT);
  const code = codeMatch ? codeMatch[1].replace(/\s+/g, '') : '';
  const cleaned = raw.replace(/\s*[|\-·].*$/, '').trim();
  return {
    code,
    name: cleaned && cleaned.length >= 3 && cleaned.length <= 80 ? cleaned : `${host} Course`
  };
}

/**
 * Automatic page-source DOM + text-regex fallback when HTTP LMS APIs fail, are blocked by the
 * institution, or return no data. Works without a saved SiteRecipe on Canvas, Moodle, Brightspace,
 * or unknown university portals.
 */
export function extractUniversalDomFallback(
  doc: Document,
  pageUrl: string
): {
  courses: Array<{ id: string; code: string; name: string }>;
  directTasks: DeadlineTask[];
  submissionUpdates: TaskSubmissionUpdate[];
} {
  if (!doc || typeof doc.querySelectorAll !== 'function') {
    return { courses: [], directTasks: [], submissionUpdates: [] };
  }
  let parsedUrl: URL | null = null;
  try { parsedUrl = new URL(pageUrl); } catch {}
  const host = parsedUrl?.hostname || 'portal';
  const pathname = parsedUrl?.pathname || '/';

  const candidates = discoverDomCandidates(doc, pathname);
  const tempRecipe: SiteRecipe = {
    schemaVersion: 1,
    id: `fallback_${host}`,
    host,
    name: host,
    kind: 'dom',
    confirmedByUser: false,
    ...(candidates.courses[0]?.spec ? { courses: { ...candidates.courses[0].spec, map: { idField: '0', nameField: '0' } } } : {}),
    ...(candidates.deadlines[0]?.spec ? { deadlines: { ...candidates.deadlines[0].spec, map: { titleField: '0', dueDateField: '1' } } } : {}),
    ...(candidates.grades[0]?.spec ? { grades: { ...candidates.grades[0].spec, map: { titleField: '0', scoreField: '1' } } } : {}),
    createdAt: '',
    updatedAt: ''
  };
  const structured = extractDomRecipeData(doc, pathname, tempRecipe);

  const taskByKey = new Map<string, DeadlineTask>();
  for (const t of structured.directTasks) {
    taskByKey.set(`${t.title.toLowerCase()}_${t.dueDate.slice(0, 10)}`, t);
  }

  // Scan rendered announcement / assignment / table blocks with the offline NLP extractor
  const fallbackCourse = structured.courses[0]
    ? { code: structured.courses[0].code, name: structured.courses[0].name }
    : inferPortalCourseFromDoc(doc, host);
  const nowIso = new Date().toISOString();
  const textBlocks = Array.from(
    doc.querySelectorAll('article, [role="article"], [class*="announcement"], [class*="assignment"], [class*="upcoming"], [class*="planner"], main tr')
  ).slice(0, 50);

  for (let i = 0; i < textBlocks.length; i++) {
    const block = textBlocks[i];
    const text = (block.textContent || '').replace(/\s+/g, ' ').trim();
    if (text.length < 16 || text.length > 2200) continue;
    const heading = (block.querySelector('h1, h2, h3, h4, strong, a')?.textContent || text.slice(0, 90)).trim();
    const syntheticAnn: Announcement = {
      id: `dom_txt_${host}_${i}`,
      courseCode: fallbackCourse.code,
      courseName: fallbackCourse.name,
      title: heading,
      contentText: text,
      sourceUrl: pageUrl,
      postedAt: nowIso,
      scannedAt: nowIso
    };
    const extracted = extractDeadlinesLocally(syntheticAnn);
    for (const t of extracted) {
      const k = `${t.title.toLowerCase()}_${t.dueDate.slice(0, 10)}`;
      if (!taskByKey.has(k)) taskByKey.set(k, t);
    }
  }

  return {
    courses: structured.courses,
    directTasks: Array.from(taskByKey.values()),
    submissionUpdates: structured.submissionUpdates
  };
}

