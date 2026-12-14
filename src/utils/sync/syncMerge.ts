import type { DeadlineTask, QuickLink, UserCourseConfig, StudentProfile, ArchivedSemester, PaymentItem, SharedPreferences } from '../../types';
import { pickNewerSharedPreferences, sanitizeSharedPreferences } from '../../core/sharedPreferences';
import { mergeCloudTasks, mergeTombstones, TombstoneMap } from '../tasks/taskMerge';
import { pruneSupersededTombstones } from '../storage/tombstones';
import { purgeSyntheticGradebookTasks } from '../marks/gradebook';
import { newerProfile, sanitizeProfile } from '../../core/studentProfile';
import { sanitizeCloudTasks, sanitizeCloudCourses, sanitizeCloudQuickLinks, sanitizeCloudPayments, decodeCloudKeys, sanitizeScanRequest, pruneExpiredTombstones } from './cloudSanitize';
import { sanitizeSemesters, mergeArchivedSemesters } from '../../core/semesters';
import { mergeCloudPayments } from '../../core/payments';
import { sanitizeSiteRecipesList } from '../../adapters/recipes';
import type { SiteRecipe } from '../../adapters/types';
import type { CloudScanRequest } from './cloudSanitize';

/**
 * Every write to Firebase replaces the whole `users/{syncKey}/data` object, so each device first
 * merges what it has with the copy in the cloud and writes the result. Each part keeps its own rule:
 * - tasks: the newer `updatedAt` wins per task, deletions (tombstones) win unless the task was edited after
 * - courses and quick links: the list with the newer `...UpdatedAt` wins as a whole
 * - profile (university, grading scale, baseline): the newer `updatedAt` wins
 * - semesters (archived academic history): union merge by semester id; newer archivedAt wins per term
 * - scan request from the phone: the newer `requestedAt` wins; for the same request, done or error beats pending or running
 * Used by the extension (`pushTasksToFirebase`) and the phone app (`pushStateToCloud`, via BBCore).
 */

export interface SyncSide {
  tasks?: DeadlineTask[];
  tombstones?: TombstoneMap;
  courses?: UserCourseConfig[];
  coursesUpdatedAt?: string | null;
  quickLinks?: QuickLink[];
  quickLinksUpdatedAt?: string | null;
  profile?: StudentProfile | null;
  semesters?: ArchivedSemester[];
  semestersUpdatedAt?: string | null;
  payments?: PaymentItem[];
  paymentsUpdatedAt?: string | null;
  recipes?: SiteRecipe[];
  recipesUpdatedAt?: string | null;
  preferences?: SharedPreferences | null;
  scanRequest?: CloudScanRequest | null;
  backupEpoch?: string | null;
}

export interface MergedSync {
  tasks: DeadlineTask[];
  tombstones: TombstoneMap;
  courses?: UserCourseConfig[];
  coursesUpdatedAt?: string;
  quickLinks?: QuickLink[];
  quickLinksUpdatedAt?: string;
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
  /** True when the cloud's courses, quick links, semesters, payments, recipes or preferences changed/won */
  coursesFromCloud: boolean;
  quickLinksFromCloud: boolean;
  semestersFromCloud: boolean;
  paymentsFromCloud: boolean;
  recipesFromCloud: boolean;
  preferencesFromCloud: boolean;
}

const time = (stamp?: string | null) => {
  const t = stamp ? Date.parse(stamp) : NaN;
  return isNaN(t) ? 0 : t;
};

/**
 * Which copy of a whole list to keep. The newer stamp wins; on a tie (the same version, or neither
 * stamped, as before stamps existed) `preferLocalOnTie` decides, and an empty side never beats a full one.
 */
export function pickNewerList<T>(
  local: { items?: T[]; updatedAt?: string | null },
  cloud: { items?: T[]; updatedAt?: string | null },
  preferLocalOnTie: boolean
): { items?: T[]; updatedAt?: string; fromCloud: boolean } {
  const localOut = { items: local.items, updatedAt: local.updatedAt || undefined, fromCloud: false };
  const cloudOut = { items: cloud.items, updatedAt: cloud.updatedAt || undefined, fromCloud: true };
  if (!Array.isArray(cloud.items)) return localOut;
  if (!Array.isArray(local.items)) return cloudOut;
  const lt = time(local.updatedAt);
  const ct = time(cloud.updatedAt);
  if (ct > lt) return cloudOut;
  if (lt > ct) return localOut;
  if (cloud.items.length === 0 && local.items.length > 0) return localOut;
  if (local.items.length === 0 && cloud.items.length > 0) return cloudOut;
  return preferLocalOnTie ? localOut : cloudOut;
}

const normCourseKey = (s?: string | null) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function findMatchingCourseConfig(course: UserCourseConfig, candidates: UserCourseConfig[]): UserCourseConfig | undefined {
  if (course.id) {
    const byId = candidates.find(c => c.id === course.id);
    if (byId) return byId;
  }
  const code = normCourseKey(course.courseCode);
  if (code) {
    const byCode = candidates.find(c => normCourseKey(c.courseCode) === code);
    if (byCode) return byCode;
  }
  const name = normCourseKey(course.courseName);
  if (name) {
    const byName = candidates.find(c => normCourseKey(c.courseName) === name);
    if (byName) return byName;
  }
  return undefined;
}

/**
 * Preserves per-course `markGroups` across course-list updates so editing/re-scanning a course on one
 * device never accidentally wipes mark groups organized on another, while still respecting explicit
 * deletions stamped via `markGroupsUpdatedAt`.
 */
export function mergeCoursesMarkGroups(
  winning?: UserCourseConfig[],
  other?: UserCourseConfig[]
): UserCourseConfig[] | undefined {
  if (!Array.isArray(winning)) return winning;
  if (!Array.isArray(other) || other.length === 0) return winning;
  return winning.map(course => {
    const peer = findMatchingCourseConfig(course, other);
    if (!peer) return course;
    const wt = time(course.markGroupsUpdatedAt);
    const ot = time(peer.markGroupsUpdatedAt);
    const takePeer =
      ot > wt ||
      (wt === ot && wt === 0 && !(course.markGroups && course.markGroups.length > 0) && Boolean(peer.markGroups && peer.markGroups.length > 0));
    const next: UserCourseConfig = { ...course };
    if (takePeer) {
      if (Array.isArray(peer.markGroups) && peer.markGroups.length > 0) {
        next.markGroups = peer.markGroups;
      } else {
        delete next.markGroups;
      }
      if (peer.markGroupsPromptDismissed === true) {
        next.markGroupsPromptDismissed = true;
      } else if (peer.markGroupsUpdatedAt) {
        delete next.markGroupsPromptDismissed;
      }
      if (peer.markGroupsUpdatedAt) {
        next.markGroupsUpdatedAt = peer.markGroupsUpdatedAt;
      }
    } else if (next.markGroupsPromptDismissed !== true && peer.markGroupsPromptDismissed === true && !(wt > ot && !(next.markGroups && next.markGroups.length > 0))) {
      next.markGroupsPromptDismissed = true;
    }

    // Merge officialGrade by officialGradeUpdatedAt so transcript/grade locks survive course-list edits on another device
    const owt = time(course.officialGradeUpdatedAt);
    const oot = time(peer.officialGradeUpdatedAt);
    const takePeerGrade =
      oot > owt ||
      (owt === oot && owt === 0 && !course.officialGrade && Boolean(peer.officialGrade));
    if (takePeerGrade) {
      if (peer.officialGrade) next.officialGrade = peer.officialGrade;
      else delete next.officialGrade;
      if (peer.officialGradeUpdatedAt) next.officialGradeUpdatedAt = peer.officialGradeUpdatedAt;
    }
    return next;
  });
}

const scanFinished = (r: CloudScanRequest) => r.state === 'done' || r.state === 'error';

/**
 * Which scan request to keep. A newer request replaces an older one; for the same request a finished
 * state (done, error) beats an unfinished one, so a whole-document write never undoes "done".
 */
export function newerScanRequest(local: unknown, cloud: unknown): CloudScanRequest | undefined {
  const a = sanitizeScanRequest(local);
  const b = sanitizeScanRequest(cloud);
  if (!a) return b;
  if (!b) return a;
  const ta = time(a.requestedAt);
  const tb = time(b.requestedAt);
  if (ta !== tb) return ta > tb ? a : b;
  if (scanFinished(a) !== scanFinished(b)) return scanFinished(a) ? a : b;
  return b;
}

/** The cloud document (`users/{syncKey}/data`) as one side of the merge, cleaned. */
export function readCloudSide(data: any): SyncSide {
  if (!data || typeof data !== 'object') return {};
  return {
    tasks: sanitizeCloudTasks(Array.isArray(data.tasks) ? data.tasks : []),
    tombstones: (data.tombstones && typeof data.tombstones === 'object' && decodeCloudKeys<string>(data.tombstones)) || {},
    courses: sanitizeCloudCourses(data.courses),
    coursesUpdatedAt: typeof data.coursesUpdatedAt === 'string' ? data.coursesUpdatedAt : undefined,
    quickLinks: sanitizeCloudQuickLinks(data.quickLinks),
    quickLinksUpdatedAt: typeof data.quickLinksUpdatedAt === 'string' ? data.quickLinksUpdatedAt : undefined,
    profile: sanitizeProfile(data.profile),
    semesters: sanitizeSemesters(data.semesters),
    semestersUpdatedAt: typeof data.semestersUpdatedAt === 'string' ? data.semestersUpdatedAt : undefined,
    payments: sanitizeCloudPayments(data.payments),
    paymentsUpdatedAt: typeof data.paymentsUpdatedAt === 'string' ? data.paymentsUpdatedAt : undefined,
    recipes: Array.isArray(data.recipes) ? sanitizeSiteRecipesList(data.recipes) : undefined,
    recipesUpdatedAt: typeof data.recipesUpdatedAt === 'string' ? data.recipesUpdatedAt : undefined,
    preferences: sanitizeSharedPreferences(data.preferences),
    scanRequest: sanitizeScanRequest(data.scanRequest),
    backupEpoch: typeof data.backupEpoch === 'string' ? data.backupEpoch : undefined
  };
}

/** What to write to Firebase: this device's data merged with the cloud copy read just before. */
export function mergeForCloudWrite(local: SyncSide, cloud: SyncSide | null | undefined): MergedSync {
  const c = cloud || {};
  const mergedTomb = mergeTombstones(local.tombstones || {}, c.tombstones || {});
  const prePrunedTomb = pruneExpiredTombstones(mergedTomb, 90);
  const rawTasks = Array.isArray(c.tasks) && c.tasks.length > 0
    ? mergeCloudTasks(local.tasks || [], c.tasks, prePrunedTomb).tasks
    : (local.tasks || []).filter(t => {
      const tomb = prePrunedTomb[t.id];
      return !(tomb && time(tomb) >= time(t.updatedAt || t.createdAt));
    });
  const { cleaned: tasks, purgedIds } = purgeSyntheticGradebookTasks(rawTasks);
  const tombstones = pruneSupersededTombstones(tasks, prePrunedTomb);
  if (purgedIds.length > 0) {
    const nowIso = new Date().toISOString();
    for (const pid of purgedIds) {
      tombstones[pid] = nowIso;
    }
  }
  // Courses: on a tie the cloud copy is kept, while per-course markGroups merge safely without getting wiped
  const courses = pickNewerList({ items: local.courses, updatedAt: local.coursesUpdatedAt }, { items: c.courses, updatedAt: c.coursesUpdatedAt }, false);
  const mergedCourses = mergeCoursesMarkGroups(courses.items, courses.fromCloud ? local.courses : c.courses);
  // Quick links: before they had a stamp, the device writing kept its own list
  const links = pickNewerList({ items: local.quickLinks, updatedAt: local.quickLinksUpdatedAt }, { items: c.quickLinks, updatedAt: c.quickLinksUpdatedAt }, true);
  // Semesters: union merge so terms archived across different devices are preserved (while honoring deletion tombstones)
  const mergedSemesters = mergeArchivedSemesters(local.semesters, c.semesters, tombstones);
  const semPick = pickNewerList({ items: local.semesters, updatedAt: local.semestersUpdatedAt }, { items: c.semesters, updatedAt: c.semestersUpdatedAt }, false);
  const semestersUpdatedAt = semPick.updatedAt || (mergedSemesters.length > 0 ? (local.semestersUpdatedAt || c.semestersUpdatedAt || new Date().toISOString()) : undefined);
  const mergedPayments = mergeCloudPayments(local.payments || [], c.payments || [], tombstones);
  const payPick = pickNewerList({ items: local.payments, updatedAt: local.paymentsUpdatedAt }, { items: c.payments, updatedAt: c.paymentsUpdatedAt }, false);
  const paymentsUpdatedAt = payPick.updatedAt || (mergedPayments.length > 0 ? (local.paymentsUpdatedAt || c.paymentsUpdatedAt || new Date().toISOString()) : undefined);
  const cleanLocalRecipes = Array.isArray(local.recipes) ? sanitizeSiteRecipesList(local.recipes) : undefined;
  const cleanCloudRecipes = Array.isArray(c.recipes) ? sanitizeSiteRecipesList(c.recipes) : undefined;
  const recipesPick = pickNewerList(
    { items: cleanLocalRecipes, updatedAt: local.recipesUpdatedAt },
    { items: cleanCloudRecipes, updatedAt: c.recipesUpdatedAt },
    false
  );
  const hasRecipes = Array.isArray(recipesPick.items) && (recipesPick.items.length > 0 || Boolean(recipesPick.updatedAt));
  const prefsPick = pickNewerSharedPreferences(local.preferences, c.preferences, false);

  return {
    tasks,
    tombstones,
    courses: mergedCourses,
    coursesUpdatedAt: courses.updatedAt,
    quickLinks: links.items,
    quickLinksUpdatedAt: links.updatedAt,
    profile: newerProfile(local.profile, c.profile) || undefined,
    semesters: mergedSemesters.length > 0 ? mergedSemesters : undefined,
    semestersUpdatedAt,
    payments: (Array.isArray(local.payments) || Array.isArray(c.payments)) ? mergedPayments : undefined,
    paymentsUpdatedAt,
    ...(hasRecipes ? { recipes: recipesPick.items, recipesUpdatedAt: recipesPick.updatedAt } : {}),
    preferences: prefsPick.preferences,
    scanRequest: newerScanRequest(local.scanRequest, c.scanRequest),
    backupEpoch: (c.backupEpoch || local.backupEpoch) || undefined,
    coursesFromCloud: courses.fromCloud,
    quickLinksFromCloud: links.fromCloud,
    semestersFromCloud: semPick.fromCloud || ((c.semesters?.length ?? 0) > (local.semesters?.length ?? 0)),
    paymentsFromCloud: JSON.stringify(mergedPayments) !== JSON.stringify(local.payments || []),
    recipesFromCloud: hasRecipes && recipesPick.fromCloud,
    preferencesFromCloud: prefsPick.fromCloud
  };
}
