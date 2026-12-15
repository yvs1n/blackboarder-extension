import type { Announcement, DeadlineTask, TaskSubmissionUpdate } from '../types';
import type { ApiResult, BbFetch, CourseMeta, ScanSourceOutcomes } from '../scan/blackboardApi';
import type { FallbackDecision } from '../scan/scanFallback';
import type { GradebookReportRow } from '../utils/marks/gradebook';
import type { ScanCheckpoint } from '../utils/storage/scanStorage';

import type { GradeRow } from '../core/universities';

export type BuiltInLmsId = 'blackboard' | 'canvas' | 'moodle' | 'brightspace' | 'custom';
export type LmsId = BuiltInLmsId | (string & {});

export type AdapterFetch = BbFetch;

/**
 * Normalized output every LMS adapter produces for the shared Courseboarder pipeline
 * (`runScanPipeline`), regardless of whether data comes from Blackboard, Canvas, Moodle,
 * Brightspace, or a learned custom university portal recipe.
 */
export interface AdapterScanSnapshot {
  lmsId: LmsId;
  lmsName: string;
  userId?: string;
  userProfile?: {
    studentName?: string;
    studentId?: string;
    studentEmail?: string;
  };
  sources: ScanSourceOutcomes;
  courses: Map<string, CourseMeta>;
  courseIds: string[];
  discoveredCourses?: Array<{ courseName: string; courseCode?: string; color?: string; fromMembership?: boolean }>;
  /** Automatically extracted LMS course grading scale, if exposed by the portal */
  detectedGradeScale?: GradeRow[];
  streamAnnouncements: Announcement[];
  courseAnnouncements: Announcement[];
  directTasks: DeadlineTask[];
  submissionUpdates: TaskSubmissionUpdate[];
  gradebookReport: GradebookReportRow[];
  skippedGrades: string[];
}

export interface AdapterHttpContext {
  origin: string;
  fetchFn: AdapterFetch;
  signal?: AbortSignal;
  checkpoint?: ScanCheckpoint;
  fullRescan?: boolean;
  /** Optional DOM/tab course hints (used when invoked inside an active tab). */
  pageCourses?: Map<string, CourseMeta>;
  pageSkipped?: Set<string>;
  enrolled?:
    | ApiResult<{ courses: Map<string, CourseMeta>; skipped: Set<string> }>
    | Promise<ApiResult<{ courses: Map<string, CourseMeta>; skipped: Set<string> }>>;
}

export interface AdapterTabCollectContext {
  origin: string;
  url: string;
  doc: Document;
  fetchFn: AdapterFetch;
  checkpoint: ScanCheckpoint;
  fullRescan: boolean;
  signal?: AbortSignal;
}

export interface LmsAdapter {
  readonly id: LmsId;
  readonly name: string;
  readonly supportsBackgroundHttp: boolean;
  /** Default path opened when a background/fallback portal tab is needed (e.g. '/ultra/stream'). */
  readonly defaultLandingPath?: string;
  /** Returns true when this portal origin/URL/document belongs to this LMS. */
  detect(origin: string, url?: string, doc?: Document): boolean;
  /** Reads courses, announcements, deadlines, and marks over HTTP using student session cookies. */
  scanHttp(ctx: AdapterHttpContext): Promise<AdapterScanSnapshot>;
  /** Optional hook to decide HTTP -> tab fallback; defaults to shared decideFallback(). */
  decideFallback?: (sources: ScanSourceOutcomes) => FallbackDecision;
}

/**
 * Declarative endpoint descriptor for Tier 2 (Community Recipes) & Tier 3 (Teach Any LMS).
 * Strictly pure data (JSON paths / CSS selectors only — never executable code) to satisfy
 * Chrome Web Store MV3, Edge, and Firefox Add-ons policies.
 */
export interface RecipeEndpointSpec {
  mode: 'json_api' | 'dom';
  method?: 'GET' | 'POST';
  /** Relative URL path or template (may contain `{courseId}` placeholder). */
  pathTemplate?: string;
  /** Optional JSON request body (used only for safe read POSTs). */
  body?: unknown;
  /** Dot/bracket path to the item array inside JSON responses (e.g. 'data.courses'). */
  itemsPath?: string;
  /** Optional URL pathname regex/substring where DOM extraction applies. */
  pagePathPattern?: string;
  /** CSS selector matching repeated item containers in DOM mode. */
  rowSelector?: string;
}

export interface RecipeCourseMap {
  idField: string;
  nameField: string;
  codeField?: string;
  colorField?: string;
}

export interface RecipeAnnouncementMap {
  idField?: string;
  titleField: string;
  bodyField?: string;
  dateField?: string;
  courseIdField?: string;
  courseNameField?: string;
}

export interface RecipeDeadlineMap {
  idField?: string;
  titleField: string;
  dueDateField: string;
  descriptionField?: string;
  courseIdField?: string;
  courseNameField?: string;
  pointsField?: string;
}

export interface RecipeGradeMap {
  idField?: string;
  titleField: string;
  scoreField: string;
  maxScoreField?: string;
  statusField?: string;
  gradedAtField?: string;
  dueDateField?: string;
  courseIdField?: string;
  courseNameField?: string;
}

export interface SiteRecipe {
  schemaVersion: 1;
  id: string;
  host: string;
  name: string;
  kind: 'json_api' | 'dom' | 'hybrid';
  courses?: RecipeEndpointSpec & { map: RecipeCourseMap };
  announcements?: RecipeEndpointSpec & { map: RecipeAnnouncementMap };
  deadlines?: RecipeEndpointSpec & { map: RecipeDeadlineMap };
  grades?: RecipeEndpointSpec & { map: RecipeGradeMap };
  confirmedByUser: boolean;
  createdAt: string;
  updatedAt: string;
}
