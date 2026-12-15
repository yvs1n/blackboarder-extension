import type { TaskSubmissionUpdate } from '../types';
import type { CourseMeta } from '../scan/blackboardApi';
import type { GradebookReportRow } from '../utils/marks/gradebook';
import { normalizePortalDate, stripHtmlText } from './adapterUtils';
import { parseScoreAndMax } from './recipeRunner';

const round2 = (n: number) => Math.round(n * 100) / 100;

export function parseCanvasSubmissionScore(
  sub: any,
  pointsPossible?: unknown
): { score?: number; maxScore?: number; scoreDisplay?: string } {
  if (!sub || typeof sub !== 'object') return {};
  const maxNum = Number(pointsPossible);
  const hasMax = Number.isFinite(maxNum) && maxNum > 0;
  const maxScore = hasMax ? maxNum : undefined;

  const directCandidates = [sub.score, sub.entered_score];
  for (const cand of directCandidates) {
    if (typeof cand === 'number' && Number.isFinite(cand)) {
      return {
        score: round2(cand),
        ...(maxScore ? { maxScore, scoreDisplay: `${round2(cand)}/${maxScore}` } : { scoreDisplay: `${round2(cand)} pts` })
      };
    }
    if (typeof cand === 'string' && /^-?\d+(?:\.\d+)?$/.test(cand.trim())) {
      const n = Number(cand.trim());
      if (Number.isFinite(n)) {
        return {
          score: round2(n),
          ...(maxScore ? { maxScore, scoreDisplay: `${round2(n)}/${maxScore}` } : { scoreDisplay: `${round2(n)} pts` })
        };
      }
    }
  }

  for (const rawGrade of [sub.grade, sub.entered_grade]) {
    const s = String(rawGrade ?? '').trim();
    if (!s || /^(?:complete|incomplete|pass|fail|ex|excused|-+|—)$/i.test(s)) continue;
    const pctMatch = s.match(/^(-?\d+(?:\.\d+)?)\s*%$/);
    if (pctMatch) {
      const pct = Number(pctMatch[1]);
      if (Number.isFinite(pct)) {
        if (maxScore) {
          const scaled = round2((pct / 100) * maxScore);
          return { score: scaled, maxScore, scoreDisplay: `${scaled}/${maxScore} (${round2(pct)}%)` };
        }
        return { score: round2(pct), maxScore: 100, scoreDisplay: `${round2(pct)}/100` };
      }
    }
    const parsed = parseScoreAndMax(s, maxScore);
    if (typeof parsed.score === 'number') return parsed;
  }

  return {};
}

export function isCanvasSubmissionGraded(sub: any, parsed: { score?: number }): boolean {
  if (!sub || typeof sub !== 'object' || sub.excused === true) return false;
  if (typeof parsed.score !== 'number' || isNaN(parsed.score)) return false;
  const workflow = String(sub.workflow_state || '').toLowerCase();
  return workflow === 'graded' || workflow === 'complete' || workflow === '' || (workflow === 'submitted' && sub.graded_at != null);
}

/** Resolves effective due_at honoring Canvas per-section/student override entries in `all_dates`. */
export function resolveCanvasDueAt(assignment: any): string | undefined {
  if (!assignment || typeof assignment !== 'object') return undefined;
  const allDates = Array.isArray(assignment.all_dates) ? assignment.all_dates : [];
  if (allDates.length > 0) {
    const override = allDates.find((d: any) => d && d.due_at && d.base === false);
    if (override?.due_at) return String(override.due_at);
    if (assignment.due_at) return String(assignment.due_at);
    const firstWithDue = allDates.find((d: any) => d && d.due_at);
    if (firstWithDue?.due_at) return String(firstWithDue.due_at);
  }
  return assignment.due_at ? String(assignment.due_at) : undefined;
}

/** Parses Canvas `/courses/:id/grades` HTML table when REST submission endpoints hide or omit scores. */
export function parseCanvasGradesHtml(
  html: string,
  meta: CourseMeta,
  courseId: string,
  alreadySeenSourceIds: Set<string>,
  timeZone?: string
): { updates: TaskSubmissionUpdate[]; report: GradebookReportRow[]; skipped: string[] } {
  const updates: TaskSubmissionUpdate[] = [];
  const report: GradebookReportRow[] = [];
  const skipped: string[] = [];
  if (!html || (!html.includes('student_assignment') && !html.includes('grades_summary'))) {
    return { updates, report, skipped };
  }

  const rowRe = /<tr\b([^>]*)class=["'][^"']*student_assignment[^"']*["']([^>]*)>([\s\S]*?)<\/tr>/gi;
  let match: RegExpExecArray | null;
  while ((match = rowRe.exec(html)) !== null) {
    const attrs = `${match[1]} ${match[2]}`;
    const body = match[3];
    if (/(?:group_total|final_grade|hard_coded)/i.test(attrs)) continue;

    const idMatch = attrs.match(/\bid=["']submission_(\d+)["']/i);
    const aid = idMatch?.[1] || '';
    const titleCell = body.match(/<th\b[^>]*class=["'][^"']*title[^"']*["'][^>]*>([\s\S]*?)<\/th>/i);
    const anchorTitle = titleCell?.[1]?.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i)?.[1];
    const title = stripHtmlText(anchorTitle || titleCell?.[1] || '').trim();
    if (!title || /^(?:total|course\s+total|attendance|current\s+score|final\s+score)$/i.test(title)) continue;

    const sourceId = aid
      ? `canvas_gb_${courseId}_${aid}`
      : `canvas_gb_${courseId}_${title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24)}`;
    if (alreadySeenSourceIds.has(sourceId)) continue;

    const scoreCellRaw = body.match(/<td\b[^>]*class=["'][^"']*assignment_score[^"']*["'][^>]*>([\s\S]*?)<\/td>/i)?.[1] || '';
    const cleanScoreText = stripHtmlText(
      scoreCellRaw
        .replace(/<span[^>]*class=["'][^"']*(?:screenreader-only|tooltip_wrap)[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, ' ')
    )
      .replace(/click to test a different score/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const possibleCellRaw = body.match(/<td\b[^>]*class=["'][^"']*possible[^"']*["'][^>]*>([\s\S]*?)<\/td>/i)?.[1] || '';
    const possibleNum = Number(stripHtmlText(possibleCellRaw).replace(/[^0-9.]/g, ''));

    const parsed = parseCanvasSubmissionScore(
      { grade: cleanScoreText },
      Number.isFinite(possibleNum) && possibleNum > 0 ? possibleNum : undefined
    );
    if (typeof parsed.score !== 'number') {
      if (/\d/.test(cleanScoreText) && !cleanScoreText.includes('-')) {
        skipped.push(`${meta.name}: ${title}`);
      }
      continue;
    }

    const dueRaw = stripHtmlText(body.match(/<td\b[^>]*class=["'][^"']*due[^"']*["'][^>]*>([\s\S]*?)<\/td>/i)?.[1] || '');
    const dueDate = normalizePortalDate(dueRaw.replace(/\s+by\s+/i, ' '), { timeZone }) || undefined;
    alreadySeenSourceIds.add(sourceId);

    updates.push({
      courseCode: meta.code,
      courseName: meta.name,
      title,
      submissionStatus: 'graded',
      score: parsed.score,
      maxScore: parsed.maxScore,
      scoreDisplay: parsed.scoreDisplay,
      sourceId,
      dueDate
    });
    report.push({
      course: meta.name,
      column: title,
      status: 'graded',
      score: parsed.score,
      possible: parsed.maxScore,
      note: 'graded (grades page)'
    });
  }

  return { updates, report, skipped };
}

/** Extracts a readable course name from Canvas course HTML `<title>` or breadcrumb when API returned only code/ID. */
export function parseCanvasCourseHtmlTitle(html: string): string {
  if (!html) return '';
  const crumb = html.match(/<a\b[^>]*href=["']\/courses\/\d+["'][^>]*>\s*<span[^>]*class=["'][^"']*ellipsible[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
  if (crumb?.[1]) {
    const clean = stripHtmlText(crumb[1]).trim();
    if (clean) return clean;
  }
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch?.[1]) {
    const clean = stripHtmlText(titleMatch[1]).replace(/\s*[:\-–|]\s*(?:Home|Dashboard|Assignments|Grades|Announcements).*$/i, '').trim();
    if (clean && !/^canvas$/i.test(clean)) return clean;
  }
  return '';
}
