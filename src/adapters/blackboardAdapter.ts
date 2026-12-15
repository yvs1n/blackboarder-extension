import { discoveredCoursesWithColors } from '../content/courseColorPainter';
import { readBlackboardApi } from '../scan/blackboardApi';
import { decideFallback } from '../scan/scanFallback';
import { isLikelyBlackboardUrl } from '../utils/extension/blackboardSites';
import { detectBlackboardGradeScale } from './gradeSchemeReader';
import type { AdapterHttpContext, AdapterScanSnapshot, LmsAdapter } from './types';

const BLACKBOARD_DOM_SELECTOR =
  '#courseMenuPalette, .bb-course-title, #announcementList, bb-announcement-card, .stream-item-container, #activity-stream, .base-navigation, [data-course-id]';

export const blackboardAdapter: LmsAdapter = {
  id: 'blackboard',
  name: 'Blackboard',
  supportsBackgroundHttp: true,
  defaultLandingPath: '/ultra/stream',

  detect(origin: string, url?: string, doc?: Document): boolean {
    const targetUrl = url || origin;
    if (isLikelyBlackboardUrl(targetUrl)) return true;
    if (doc && typeof doc.querySelector === 'function') {
      try {
        if (doc.querySelector(BLACKBOARD_DOM_SELECTOR)) return true;
      } catch {}
    }
    return false;
  },

  async scanHttp(ctx: AdapterHttpContext): Promise<AdapterScanSnapshot> {
    const api = await readBlackboardApi(ctx.fetchFn, {
      origin: ctx.origin,
      pageCourses: ctx.pageCourses,
      pageSkipped: ctx.pageSkipped,
      enrolled: ctx.enrolled ? Promise.resolve(ctx.enrolled) : undefined,
      signal: ctx.signal
    });

    let discoveredCourses: Array<{ courseName: string; courseCode?: string; color?: string }> = [];
    let detectedGradeScale = null;
    if (api.sources.session === 'ok' && !ctx.signal?.aborted) {
      const getJson = async (path: string) => {
        const res = await ctx.fetchFn(path);
        if (!res.ok) throw new Error(`Blackboard ${res.status}`);
        return res.json();
      };
      [discoveredCourses, detectedGradeScale] = await Promise.all([
        discoveredCoursesWithColors(getJson).catch(() => []),
        detectBlackboardGradeScale(ctx.fetchFn, api.courseIds, ctx.signal).catch(() => null)
      ]);
    }

    return {
      lmsId: 'blackboard',
      lmsName: 'Blackboard',
      userId: api.userId,
      userProfile: api.userProfile,
      sources: api.sources,
      courses: api.courses,
      courseIds: api.courseIds,
      discoveredCourses,
      ...(detectedGradeScale ? { detectedGradeScale } : {}),
      streamAnnouncements: api.stream.announcements,
      courseAnnouncements: api.courseAnnouncements,
      directTasks: api.stream.directTasks,
      submissionUpdates: [...api.stream.submissionUpdates, ...api.gradebookUpdates],
      gradebookReport: api.gradebookReport,
      skippedGrades: api.skippedGrades
    };
  },

  decideFallback
};
