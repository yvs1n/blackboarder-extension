/**
 * University presets: grading scale, home domains (to recognise the university from its
 * Blackboard address) and default quick links. A student picks one in onboarding, or the first
 * scan picks it from the Blackboard address. Every scale can be edited in Settings.
 *
 * Sources (checked October 2026):
 * - UOS: undergraduate catalog 2025-2026.
 * - UAEU: policy ACA-ADM-09 (Chancellor Decree 128/2004).
 * - ADU: undergraduate catalog 2024-2025.
 * - ZU: policy ACA-PRO-203 v5.1 (February 2024).
 * - AUD: undergraduate grading system policy (points only; instructors set the percentages).
 * - AUS: academic information page (points only; instructors set the percentages).
 * - AURAK: catalog 2023-2024, Grading System (page 63).
 * - BUiD: student handbooks (70%+ Distinction/A = 4.0, 50%+ PG / 40%+ UG pass).
 */

import { POPULAR_LMS_UNIVERSITIES, type PopularLmsUniversity, type UniversityLmsType } from './universityDirectory';
export { POPULAR_LMS_UNIVERSITIES, type PopularLmsUniversity, type UniversityLmsType };

export interface GradeRow {
  letter: string;
  /** Lowest course percentage that earns this letter */
  min: number;
  points: number;
}

export interface QuickLinkPreset {
  id: string;
  title: string;
  url: string;
  category: 'attendance' | 'study_plan' | 'marks' | 'portal' | 'other';
}

export interface UniversityPreset {
  id: string;
  name: string;
  shortName: string;
  /** Primary built-in LMS platform for this university preset, when known. */
  lms?: UniversityLmsType;
  /** Home domains; any Blackboard address ending in one of these belongs to this university */
  domains: string[];
  gradeScale: GradeRow[];
  /** Postgraduate / Master's grading scale for this university when different from undergraduate */
  postgraduateScale?: GradeRow[];
  /** True when the university publishes points only and instructors set the percentage cutoffs */
  cutoffsFromSyllabus?: boolean;
  /** Lowest passing letter, shown with the scale */
  lowestPass: string;
  /** Lowest passing letter for postgraduate courses */
  postgraduateLowestPass?: string;
  /** Blackboard address, when known; used for the default Blackboard quick link */
  blackboardUrl?: string;
  quickLinks?: QuickLinkPreset[];
  /**
   * The student's exam schedule page (midterms and finals), when known. A Scan reads it directly
   * over HTTP with credentials (src/background/examRefresh.ts); they must be signed in.
   */
  examSchedulePage?: string;
  timeZone: string;
}

/** Plus and minus letters with steps of 4 or 3 points: Zayed University's published table. */
const PLUS_MINUS_SCALE: GradeRow[] = [
  { letter: 'A', min: 90, points: 4.0 },
  { letter: 'A-', min: 87, points: 3.7 },
  { letter: 'B+', min: 84, points: 3.3 },
  { letter: 'B', min: 80, points: 3.0 },
  { letter: 'B-', min: 77, points: 2.7 },
  { letter: 'C+', min: 74, points: 2.3 },
  { letter: 'C', min: 70, points: 2.0 },
  { letter: 'C-', min: 67, points: 1.7 },
  { letter: 'D+', min: 64, points: 1.3 },
  { letter: 'D', min: 60, points: 1.0 },
  { letter: 'F', min: 0, points: 0 }
];

/** Half steps of 0.5 and bands of 5 points (UOS, UAEU, ADU). */
const HALF_STEP_SCALE: GradeRow[] = [
  { letter: 'A', min: 90, points: 4.0 },
  { letter: 'B+', min: 85, points: 3.5 },
  { letter: 'B', min: 80, points: 3.0 },
  { letter: 'C+', min: 75, points: 2.5 },
  { letter: 'C', min: 70, points: 2.0 },
  { letter: 'D+', min: 65, points: 1.5 },
  { letter: 'D', min: 60, points: 1.0 },
  { letter: 'F', min: 0, points: 0 }
];

/** AURAK's published table (catalog 2023-2024): bands of 3 to 6 points, A from 95. */
const AURAK_SCALE: GradeRow[] = [
  { letter: 'A', min: 95, points: 4.0 },
  { letter: 'A-', min: 90, points: 3.7 },
  { letter: 'B+', min: 86, points: 3.3 },
  { letter: 'B', min: 83, points: 3.0 },
  { letter: 'B-', min: 80, points: 2.7 },
  { letter: 'C+', min: 76, points: 2.3 },
  { letter: 'C', min: 73, points: 2.0 },
  { letter: 'C-', min: 70, points: 1.7 },
  { letter: 'D+', min: 66, points: 1.3 },
  { letter: 'D', min: 60, points: 1.0 },
  { letter: 'F', min: 0, points: 0 }
];

/**
 * BUiD marking scheme mapped to the 4.0 GPA scale (70%+ Distinction/A = 4.0,
 * 50%+ postgraduate pass / C = 2.0, 40%+ undergraduate module pass / D = 1.0, <40% Fail).
 */
const BUID_SCALE: GradeRow[] = [
  { letter: 'A', min: 70, points: 4.0 },
  { letter: 'A-', min: 67, points: 3.7 },
  { letter: 'B+', min: 64, points: 3.3 },
  { letter: 'B', min: 60, points: 3.0 },
  { letter: 'B-', min: 57, points: 2.7 },
  { letter: 'C+', min: 54, points: 2.3 },
  { letter: 'C', min: 50, points: 2.0 },
  { letter: 'D', min: 40, points: 1.0 },
  { letter: 'F', min: 0, points: 0 }
];

/** BUiD M-Level Postgraduate marking scheme (70%+ A/Distinction, 60%+ B/Merit, 50%+ C/Pass, <50% Fail). */
const BUID_POSTGRAD_SCALE: GradeRow[] = [
  { letter: 'A', min: 70, points: 4.0 },
  { letter: 'B', min: 60, points: 3.0 },
  { letter: 'C', min: 50, points: 2.0 },
  { letter: 'F', min: 0, points: 0 }
];

/** UOS Graduate / Master's bylaws (C+ 75% minimum pass; below 75% is Fail). */
const HALF_STEP_UOS_POSTGRAD: GradeRow[] = [
  { letter: 'A', min: 90, points: 4.0 },
  { letter: 'B+', min: 85, points: 3.5 },
  { letter: 'B', min: 80, points: 3.0 },
  { letter: 'C+', min: 75, points: 2.5 },
  { letter: 'F', min: 0, points: 0 }
];

const pgScaleFrom = (scale: GradeRow[], minPass = 70): GradeRow[] =>
  scale.filter(g => g.min >= minPass || g.min === 0);

/** Standard US 4.0 +/- scale (4.0 A from 93%, D pass from 60%). */
const US_STANDARD_SCALE: GradeRow[] = [
  { letter: 'A', min: 93, points: 4.0 },
  { letter: 'A-', min: 90, points: 3.7 },
  { letter: 'B+', min: 87, points: 3.3 },
  { letter: 'B', min: 83, points: 3.0 },
  { letter: 'B-', min: 80, points: 2.7 },
  { letter: 'C+', min: 77, points: 2.3 },
  { letter: 'C', min: 73, points: 2.0 },
  { letter: 'C-', min: 70, points: 1.7 },
  { letter: 'D+', min: 67, points: 1.3 },
  { letter: 'D', min: 60, points: 1.0 },
  { letter: 'F', min: 0, points: 0 }
];

/** Ontario / Canadian university 4.0 scale (50% minimum pass). */
const CANADA_ONTARIO_SCALE: GradeRow[] = [
  { letter: 'A+', min: 90, points: 4.0 },
  { letter: 'A', min: 85, points: 3.9 },
  { letter: 'A-', min: 80, points: 3.7 },
  { letter: 'B+', min: 77, points: 3.3 },
  { letter: 'B', min: 73, points: 3.0 },
  { letter: 'B-', min: 70, points: 2.7 },
  { letter: 'C+', min: 67, points: 2.3 },
  { letter: 'C', min: 63, points: 2.0 },
  { letter: 'C-', min: 60, points: 1.7 },
  { letter: 'D+', min: 57, points: 1.3 },
  { letter: 'D', min: 53, points: 1.0 },
  { letter: 'D-', min: 50, points: 0.7 },
  { letter: 'F', min: 0, points: 0 }
];

/** UK Honours degree bands mapped onto 4.0 GPA equivalents. */
const UK_HONOURS_SCALE: GradeRow[] = [
  { letter: '1st', min: 70, points: 4.0 },
  { letter: '2:1', min: 60, points: 3.5 },
  { letter: '2:2', min: 50, points: 3.0 },
  { letter: '3rd', min: 40, points: 2.0 },
  { letter: 'F', min: 0, points: 0 }
];

const UK_POSTGRAD_SCALE: GradeRow[] = [
  { letter: 'Dist', min: 70, points: 4.0 },
  { letter: 'Mrt', min: 60, points: 3.5 },
  { letter: 'Pass', min: 50, points: 3.0 },
  { letter: 'F', min: 0, points: 0 }
];

/** European ECTS A-F bands mapped onto 4.0 GPA equivalents. */
const ECTS_SCALE: GradeRow[] = [
  { letter: 'A', min: 90, points: 4.0 },
  { letter: 'B', min: 80, points: 3.5 },
  { letter: 'C', min: 70, points: 3.0 },
  { letter: 'D', min: 60, points: 2.0 },
  { letter: 'E', min: 50, points: 1.0 },
  { letter: 'F', min: 0, points: 0 }
];

/** Australian university bands (HD-P) mapped onto 4.0 GPA equivalents. */
const AUSTRALIA_SCALE: GradeRow[] = [
  { letter: 'HD', min: 85, points: 4.0 },
  { letter: 'D', min: 75, points: 3.5 },
  { letter: 'C', min: 65, points: 3.0 },
  { letter: 'P', min: 50, points: 2.0 },
  { letter: 'F', min: 0, points: 0 }
];

/** Flat letter scale without +/- (Georgia Tech, US flat 4.0). */
const FLAT_4_SCALE: GradeRow[] = [
  { letter: 'A', min: 90, points: 4.0 },
  { letter: 'B', min: 80, points: 3.0 },
  { letter: 'C', min: 70, points: 2.0 },
  { letter: 'D', min: 60, points: 1.0 },
  { letter: 'F', min: 0, points: 0 }
];

/** North American / Caribbean 4.3 extended scale (A+ = 4.3). */
const SCALE_43: GradeRow[] = [
  { letter: 'A+', min: 97, points: 4.3 },
  { letter: 'A', min: 93, points: 4.0 },
  { letter: 'A-', min: 90, points: 3.7 },
  { letter: 'B+', min: 87, points: 3.3 },
  { letter: 'B', min: 83, points: 3.0 },
  { letter: 'B-', min: 80, points: 2.7 },
  { letter: 'C+', min: 77, points: 2.3 },
  { letter: 'C', min: 73, points: 2.0 },
  { letter: 'C-', min: 70, points: 1.7 },
  { letter: 'D+', min: 67, points: 1.3 },
  { letter: 'D', min: 63, points: 1.0 },
  { letter: 'D-', min: 60, points: 0.7 },
  { letter: 'F', min: 0, points: 0 }
];

/** Unified Saudi Arabia Ministry of Education 5.0 scale (F = 1.0 in standard bylaws). */
const SAUDI_5_SCALE: GradeRow[] = [
  { letter: 'A+', min: 95, points: 5.0 },
  { letter: 'A', min: 90, points: 4.75 },
  { letter: 'B+', min: 85, points: 4.5 },
  { letter: 'B', min: 80, points: 4.0 },
  { letter: 'C+', min: 75, points: 3.5 },
  { letter: 'C', min: 70, points: 3.0 },
  { letter: 'D+', min: 65, points: 2.5 },
  { letter: 'D', min: 60, points: 2.0 },
  { letter: 'F', min: 0, points: 1.0 }
];

/** German / GUC percentage cutoffs (50% pass) mapped monotonically onto 4.0 equivalents. */
const GERMAN_EQUIV_SCALE: GradeRow[] = [
  { letter: 'A+', min: 94, points: 4.0 },
  { letter: 'A', min: 90, points: 3.7 },
  { letter: 'A-', min: 85, points: 3.3 },
  { letter: 'B+', min: 80, points: 3.0 },
  { letter: 'B', min: 75, points: 2.7 },
  { letter: 'B-', min: 67, points: 2.3 },
  { letter: 'C+', min: 60, points: 2.0 },
  { letter: 'C', min: 55, points: 1.7 },
  { letter: 'C-', min: 50, points: 1.0 },
  { letter: 'F', min: 0, points: 0 }
];

/** Australian 7.0 GPA system (HD 85+ = 7.0, P 50+ = 4.0). */
const AUSTRALIA_7_SCALE: GradeRow[] = [
  { letter: 'HD', min: 85, points: 7.0 },
  { letter: 'D', min: 75, points: 6.0 },
  { letter: 'C', min: 65, points: 5.0 },
  { letter: 'P', min: 50, points: 4.0 },
  { letter: 'F', min: 0, points: 0 }
];

/** Australian / UOWD Weighted Average Mark (WAM 0-100%: HD 85+, D 75+, C 65+, P 50+). */
const UOWD_WAM_SCALE: GradeRow[] = [
  { letter: 'HD', min: 85, points: 100 },
  { letter: 'D', min: 75, points: 80 },
  { letter: 'C', min: 65, points: 70 },
  { letter: 'P', min: 50, points: 57 },
  { letter: 'F', min: 0, points: 0 }
];

/** Percentage 0-100% grading system (average in percentage points). */
const PERCENT_100_SCALE: GradeRow[] = [
  { letter: 'A+', min: 95, points: 100 },
  { letter: 'A', min: 90, points: 92 },
  { letter: 'B+', min: 85, points: 87 },
  { letter: 'B', min: 80, points: 82 },
  { letter: 'C+', min: 75, points: 77 },
  { letter: 'C', min: 70, points: 72 },
  { letter: 'D+', min: 65, points: 67 },
  { letter: 'D', min: 60, points: 62 },
  { letter: 'P', min: 50, points: 55 },
  { letter: 'F', min: 0, points: 0 }
];

export const GENERIC_UNIVERSITY_ID = 'other';

export const UNIVERSITY_PRESETS: UniversityPreset[] = [
  {
    id: 'uos',
    name: 'University of Sharjah',
    shortName: 'UOS',
    domains: ['sharjah.ac.ae'],
    gradeScale: HALF_STEP_SCALE,
    postgraduateScale: HALF_STEP_UOS_POSTGRAD,
    lowestPass: 'D',
    postgraduateLowestPass: 'C+',
    blackboardUrl: 'https://elearning.sharjah.ac.ae/ultra/course',
    quickLinks: [
      { id: 'ql-attendance', title: 'Attendance (Banner)', url: 'https://banner.sharjah.ac.ae', category: 'attendance' },
      { id: 'ql-studyplan', title: 'Study Plan & Degree Audit', url: 'https://banner.sharjah.ac.ae/StudentRegistrationSsb/', category: 'study_plan' },
      { id: 'ql-marks', title: 'Final Marks & Transcript', url: 'https://banner.sharjah.ac.ae', category: 'marks' },
      { id: 'ql-exams', title: 'Exam Schedule (Banner)', url: 'https://generalssb-prod.ec.sharjah.ac.ae/BannerExtensibility/customPage/page/StudentExamPage', category: 'other' },
      { id: 'ql-blackboard', title: 'Blackboard Ultra Portal', url: 'https://elearning.sharjah.ac.ae/ultra/course', category: 'portal' }
    ],
    examSchedulePage: 'https://generalssb-prod.ec.sharjah.ac.ae/BannerExtensibility/customPage/page/StudentExamPage',
    timeZone: 'Asia/Dubai'
  },
  {
    id: 'uaeu',
    name: 'United Arab Emirates University',
    shortName: 'UAEU',
    domains: ['uaeu.ac.ae'],
    gradeScale: HALF_STEP_SCALE,
    postgraduateScale: pgScaleFrom(HALF_STEP_SCALE),
    lowestPass: 'D',
    postgraduateLowestPass: 'C',
    blackboardUrl: 'https://learn.uaeu.ac.ae/ultra/course',
    timeZone: 'Asia/Dubai'
  },
  {
    id: 'adu',
    name: 'Abu Dhabi University',
    shortName: 'ADU',
    domains: ['adu.ac.ae'],
    gradeScale: HALF_STEP_SCALE,
    postgraduateScale: pgScaleFrom(HALF_STEP_SCALE),
    lowestPass: 'D',
    postgraduateLowestPass: 'C',
    blackboardUrl: 'https://blackboard.adu.ac.ae/ultra/course',
    timeZone: 'Asia/Dubai'
  },
  {
    id: 'zu',
    name: 'Zayed University',
    shortName: 'ZU',
    domains: ['zu.ac.ae'],
    gradeScale: PLUS_MINUS_SCALE,
    postgraduateScale: pgScaleFrom(PLUS_MINUS_SCALE),
    lowestPass: 'D',
    postgraduateLowestPass: 'C',
    blackboardUrl: 'https://learn.zu.ac.ae/ultra/course',
    timeZone: 'Asia/Dubai'
  },
  {
    id: 'aud',
    name: 'American University in Dubai',
    shortName: 'AUD',
    domains: ['aud.edu'],
    gradeScale: PLUS_MINUS_SCALE,
    postgraduateScale: pgScaleFrom(PLUS_MINUS_SCALE),
    cutoffsFromSyllabus: true,
    lowestPass: 'D',
    postgraduateLowestPass: 'C',
    blackboardUrl: 'https://blackboard.aud.edu/ultra/course',
    timeZone: 'Asia/Dubai'
  },
  {
    id: 'aus',
    name: 'American University of Sharjah',
    shortName: 'AUS',
    domains: ['aus.edu'],
    // AUS has no D+ or D-; C- is the lowest pass
    gradeScale: PLUS_MINUS_SCALE.filter(g => g.letter !== 'D+'),
    postgraduateScale: pgScaleFrom(PLUS_MINUS_SCALE.filter(g => g.letter !== 'D+')),
    cutoffsFromSyllabus: true,
    lowestPass: 'C-',
    postgraduateLowestPass: 'C',
    blackboardUrl: 'https://ilearn.aus.edu/ultra/course',
    timeZone: 'Asia/Dubai'
  },
  {
    id: 'aurak',
    name: 'American University of Ras Al Khaimah',
    shortName: 'AURAK',
    domains: ['aurak.ac.ae'],
    gradeScale: AURAK_SCALE,
    postgraduateScale: pgScaleFrom(AURAK_SCALE),
    lowestPass: 'D',
    postgraduateLowestPass: 'C',
    blackboardUrl: 'https://bb.aurak.ac.ae/ultra/course',
    timeZone: 'Asia/Dubai'
  },
  {
    id: 'buid',
    name: 'British University in Dubai',
    shortName: 'BUiD',
    domains: ['buid.ac.ae'],
    gradeScale: BUID_SCALE,
    postgraduateScale: BUID_POSTGRAD_SCALE,
    cutoffsFromSyllabus: true,
    lowestPass: 'D',
    postgraduateLowestPass: 'C',
    blackboardUrl: 'https://blackboard.buid.ac.ae/ultra/course',
    timeZone: 'Asia/Dubai'
  },
  {
    id: GENERIC_UNIVERSITY_ID,
    name: 'Other university',
    shortName: 'Other',
    domains: [],
    gradeScale: PLUS_MINUS_SCALE,
    postgraduateScale: pgScaleFrom(PLUS_MINUS_SCALE),
    cutoffsFromSyllabus: true,
    lowestPass: 'D',
    postgraduateLowestPass: 'C',
    timeZone: 'Asia/Dubai'
  }
];

/** Regional & international grading scale presets selectable in Settings and Onboarding. */
export const GLOBAL_SCALE_PRESETS: UniversityPreset[] = [
  {
    id: 'global-us-4',
    name: 'US / North America 4.0 (+/-, A 93%)',
    shortName: 'US 4.0',
    domains: [],
    gradeScale: US_STANDARD_SCALE,
    postgraduateScale: pgScaleFrom(US_STANDARD_SCALE),
    cutoffsFromSyllabus: true,
    lowestPass: 'D',
    postgraduateLowestPass: 'C',
    timeZone: 'America/New_York'
  },
  {
    id: 'global-us-plus-minus-90',
    name: '4.0 Plus/Minus (A 90% · AUC, AUB, ZU)',
    shortName: '4.0 +/- 90',
    domains: [],
    gradeScale: PLUS_MINUS_SCALE,
    postgraduateScale: pgScaleFrom(PLUS_MINUS_SCALE),
    cutoffsFromSyllabus: true,
    lowestPass: 'D',
    postgraduateLowestPass: 'C',
    timeZone: 'Asia/Dubai'
  },
  {
    id: 'global-half-step-4',
    name: '4.0 Half-Step (A 90%, B+ 85% / 3.5 · UOS, QU)',
    shortName: '4.0 Half',
    domains: [],
    gradeScale: HALF_STEP_SCALE,
    postgraduateScale: pgScaleFrom(HALF_STEP_SCALE),
    lowestPass: 'D',
    postgraduateLowestPass: 'C',
    timeZone: 'Asia/Dubai'
  },
  {
    id: 'global-high-bar-4',
    name: '4.0 High-Bar (A 95% · AURAK, KFUPM Eq.)',
    shortName: '4.0 High',
    domains: [],
    gradeScale: AURAK_SCALE,
    postgraduateScale: pgScaleFrom(AURAK_SCALE),
    lowestPass: 'D',
    postgraduateLowestPass: 'C',
    timeZone: 'Asia/Dubai'
  },
  {
    id: 'global-flat-4',
    name: '4.0 Flat Letters (A 90 / B 80 / C 70 / D 60)',
    shortName: 'Flat 4.0',
    domains: [],
    gradeScale: FLAT_4_SCALE,
    postgraduateScale: pgScaleFrom(FLAT_4_SCALE),
    lowestPass: 'D',
    postgraduateLowestPass: 'C',
    timeZone: 'America/New_York'
  },
  {
    id: 'global-43',
    name: '4.3 Extended Scale (A+ 97 -> 4.3)',
    shortName: '4.3 Scale',
    domains: [],
    gradeScale: SCALE_43,
    postgraduateScale: pgScaleFrom(SCALE_43),
    cutoffsFromSyllabus: true,
    lowestPass: 'D-',
    postgraduateLowestPass: 'C',
    timeZone: 'America/Toronto'
  },
  {
    id: 'global-canada-4',
    name: 'Canada (Ontario / 4.0 Scale, 50% Pass)',
    shortName: 'CA 4.0',
    domains: [],
    gradeScale: CANADA_ONTARIO_SCALE,
    postgraduateScale: pgScaleFrom(CANADA_ONTARIO_SCALE),
    cutoffsFromSyllabus: true,
    lowestPass: 'D-',
    postgraduateLowestPass: 'B-',
    timeZone: 'America/Toronto'
  },
  {
    id: 'global-saudi-5',
    name: 'Saudi 5.0 Unified (A+ 95 -> 5.0 · KSU, KAU)',
    shortName: 'KSA 5.0',
    domains: [],
    gradeScale: SAUDI_5_SCALE,
    postgraduateScale: pgScaleFrom(SAUDI_5_SCALE, 75),
    lowestPass: 'D',
    postgraduateLowestPass: 'C+',
    timeZone: 'Asia/Riyadh'
  },
  {
    id: 'global-uk-honours',
    name: 'UK Honours 70/60/50/40 (UH-GAF, BUE, BUiD)',
    shortName: 'UK 70+',
    domains: [],
    gradeScale: UK_HONOURS_SCALE,
    postgraduateScale: UK_POSTGRAD_SCALE,
    cutoffsFromSyllabus: true,
    lowestPass: '3rd',
    postgraduateLowestPass: 'Pass',
    timeZone: 'Europe/London'
  },
  {
    id: 'global-europe-ects',
    name: 'Europe (ECTS A-F -> 4.0 Eq.)',
    shortName: 'ECTS',
    domains: [],
    gradeScale: ECTS_SCALE,
    postgraduateScale: pgScaleFrom(ECTS_SCALE),
    cutoffsFromSyllabus: true,
    lowestPass: 'E',
    postgraduateLowestPass: 'C',
    timeZone: 'Europe/Berlin'
  },
  {
    id: 'global-german-eq',
    name: 'German / GUC System (50% Pass -> 4.0 Eq.)',
    shortName: 'DE / GUC',
    domains: [],
    gradeScale: GERMAN_EQUIV_SCALE,
    postgraduateScale: pgScaleFrom(GERMAN_EQUIV_SCALE, 60),
    cutoffsFromSyllabus: true,
    lowestPass: 'C-',
    postgraduateLowestPass: 'C+',
    timeZone: 'Africa/Cairo'
  },
  {
    id: 'global-australia-7',
    name: 'Australia 7.0 GPA (HD 85 -> 7.0, P 50 -> 4.0)',
    shortName: 'AU 7.0',
    domains: [],
    gradeScale: AUSTRALIA_7_SCALE,
    postgraduateScale: AUSTRALIA_7_SCALE,
    lowestPass: 'P',
    postgraduateLowestPass: 'P',
    timeZone: 'Australia/Sydney'
  },
  {
    id: 'global-australia-4',
    name: 'Australia (HD-P -> 4.0 Eq.)',
    shortName: 'AU 4.0',
    domains: [],
    gradeScale: AUSTRALIA_SCALE,
    postgraduateScale: pgScaleFrom(AUSTRALIA_SCALE, 50),
    cutoffsFromSyllabus: true,
    lowestPass: 'P',
    postgraduateLowestPass: 'P',
    timeZone: 'Australia/Sydney'
  },
  {
    id: 'global-australia-wam',
    name: 'Australia / UOWD WAM (HD 85+, D 75+, C 65+, P 50+)',
    shortName: 'WAM',
    domains: [],
    gradeScale: UOWD_WAM_SCALE,
    postgraduateScale: UOWD_WAM_SCALE,
    lowestPass: 'P',
    postgraduateLowestPass: 'P',
    timeZone: 'Asia/Dubai'
  },
  {
    id: 'global-percent-100',
    name: 'Percentage 0-100% System (50% Pass)',
    shortName: '0-100%',
    domains: [],
    gradeScale: PERCENT_100_SCALE,
    postgraduateScale: pgScaleFrom(PERCENT_100_SCALE, 60),
    cutoffsFromSyllabus: true,
    lowestPass: 'P',
    postgraduateLowestPass: 'D',
    timeZone: 'UTC'
  }
];

export const ALL_UNIVERSITY_AND_SCALE_PRESETS: UniversityPreset[] = [
  ...UNIVERSITY_PRESETS.filter(u => u.id !== GENERIC_UNIVERSITY_ID),
  ...GLOBAL_SCALE_PRESETS,
  ...UNIVERSITY_PRESETS.filter(u => u.id === GENERIC_UNIVERSITY_ID)
];

export const DEFAULT_UNIVERSITY_ID = 'uos';

/** Converts a PopularLmsUniversity campus directory entry into a full UniversityPreset using its canonical scale archetype. */
export function popularUniversityToPreset(p: PopularLmsUniversity): UniversityPreset {
  const base = ALL_UNIVERSITY_AND_SCALE_PRESETS.find(u => u.id === p.scaleId)
    || UNIVERSITY_PRESETS.find(u => u.id === GENERIC_UNIVERSITY_ID)!;
  const domainSet = new Set<string>(Array.isArray(p.domains) ? p.domains : []);
  if (p.portalHint) domainSet.add(p.portalHint);
  return {
    id: p.id,
    name: p.name,
    shortName: p.shortName,
    lms: p.lms,
    domains: Array.from(domainSet),
    gradeScale: base.gradeScale,
    postgraduateScale: base.postgraduateScale,
    cutoffsFromSyllabus: base.cutoffsFromSyllabus,
    lowestPass: base.lowestPass,
    postgraduateLowestPass: base.postgraduateLowestPass,
    ...(p.portalUrl ? { blackboardUrl: p.portalUrl } : p.portalHint ? { blackboardUrl: `https://${p.portalHint}/` } : {}),
    ...(Array.isArray(p.quickLinks) && p.quickLinks.length ? { quickLinks: p.quickLinks } : {}),
    timeZone: base.timeZone
  };
}

export function getUniversity(id?: string | null): UniversityPreset {
  const direct = ALL_UNIVERSITY_AND_SCALE_PRESETS.find(u => u.id === id);
  if (direct) return direct;
  const pop = id ? POPULAR_LMS_UNIVERSITIES.find(u => u.id === id) : undefined;
  if (pop) return popularUniversityToPreset(pop);
  return UNIVERSITY_PRESETS.find(u => u.id === GENERIC_UNIVERSITY_ID)!;
}

/** The university an LMS portal address belongs to, from its home domain; null when unknown. */
export function findUniversityByHost(hostname: string): UniversityPreset | null {
  const host = (hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host) return null;
  for (const u of UNIVERSITY_PRESETS) {
    if (u.domains.some(d => host === d || host.endsWith(`.${d}`))) return u;
  }
  for (const p of POPULAR_LMS_UNIVERSITIES) {
    const hosts = [...(p.domains || []), ...(p.portalHint ? [p.portalHint] : [])];
    if (hosts.some(d => host === d || host.endsWith(`.${d}`))) {
      return popularUniversityToPreset(p);
    }
  }
  return null;
}

/** Returns UI target presets, bounds, and defaults scaled dynamically to top scale points (4.0, 4.3, 5.0, 7.0, 100%). */
export function scaleTargetPresets(scale: ReadonlyArray<GradeRow>): {
  topPoints: number;
  minFloor: number;
  step: number;
  decimals: number;
  chips: number[];
  defaultTerm: number;
  defaultCgpa: number;
} {
  const top = scale.length > 0 ? Math.max(...scale.map(g => g.points), 0) || 4 : 4;
  if (top >= 50) {
    return { topPoints: top, minFloor: 40, step: 1, decimals: 0, chips: [75, 85, 90, top], defaultTerm: Math.min(top, 88), defaultCgpa: Math.min(top, 85) };
  }
  if (top >= 6.5) {
    return { topPoints: top, minFloor: 3.0, step: 0.05, decimals: 2, chips: [5.0, 5.5, 6.0, top], defaultTerm: Math.min(top, 6.0), defaultCgpa: Math.min(top, 5.75) };
  }
  if (top >= 4.8) {
    return { topPoints: top, minFloor: 1.0, step: 0.01, decimals: 2, chips: [4.0, 4.3, 4.6, top], defaultTerm: Math.min(top, 4.6), defaultCgpa: Math.min(top, 4.4) };
  }
  if (top > 4.05) {
    return { topPoints: top, minFloor: 1.0, step: 0.01, decimals: 2, chips: [3.6, 3.8, 4.0, top], defaultTerm: Math.min(top, 3.9), defaultCgpa: Math.min(top, 3.75) };
  }
  return { topPoints: top, minFloor: 1.0, step: 0.01, decimals: 2, chips: [3.5, 3.6, 3.8, top], defaultTerm: 3.75, defaultCgpa: 3.6 };
}

/** Categorized groups for university / grading scale dropdowns. */
export function universityPresetGroups(): Array<{ label: string; items: UniversityPreset[] }> {
  return [
    { label: 'UAE Universities (Built-in)', items: UNIVERSITY_PRESETS.filter(u => u.id !== GENERIC_UNIVERSITY_ID) },
    { label: 'Global & Regional Grading Scales', items: GLOBAL_SCALE_PRESETS },
    { label: 'Popular LMS Campuses', items: POPULAR_LMS_UNIVERSITIES.map(popularUniversityToPreset) },
    { label: 'Custom / Other', items: UNIVERSITY_PRESETS.filter(u => u.id === GENERIC_UNIVERSITY_ID) }
  ];
}

/** A cleaned copy of a scale: valid rows only, highest cutoff first, always ending in a 0 row. */
export function normalizeGradeScale(rows: unknown): GradeRow[] | null {
  if (!Array.isArray(rows)) return null;
  const clean = rows
    .map(r => ({
      letter: String((r as any)?.letter ?? '').trim().slice(0, 6),
      min: Number((r as any)?.min),
      points: Number((r as any)?.points)
    }))
    .filter(r => r.letter && Number.isFinite(r.min) && r.min >= 0 && r.min <= 100 && Number.isFinite(r.points) && r.points >= 0 && r.points <= 100)
    .sort((a, b) => b.min - a.min);
  if (!clean.length) return null;
  if (clean[clean.length - 1].min !== 0) clean.push({ letter: 'F', min: 0, points: 0 });
  return clean.slice(0, 20);
}

/**
 * A university's built-in quick links, ready to save. Only links checked to be right are built in
 * (UOS today); every other university starts with none and the student adds their own.
 */
export function universityQuickLinks(universityId: string, createdAt: string): Array<QuickLinkPreset & { createdAt: string }> {
  return (getUniversity(universityId).quickLinks || []).map(p => ({ ...p, createdAt }));
}

const PRESET_TITLES: Record<QuickLinkPreset['category'], string> = {
  attendance: 'Attendance',
  study_plan: 'Study Plan',
  marks: 'Marks & Transcript',
  portal: 'Blackboard',
  other: 'Link'
};

/**
 * What the "+ Attendance", "+ Marks" and similar buttons fill in: the university's own built-in link
 * of that kind, else only a title, so no other university's address is ever filled in.
 */
export function quickLinkPreset(universityId: string, category: QuickLinkPreset['category']): { title: string; url: string; category: QuickLinkPreset['category'] } {
  const own = (getUniversity(universityId).quickLinks || []).find(p => p.category === category);
  return own ? { title: own.title, url: own.url, category } : { title: PRESET_TITLES[category] || 'Link', url: '', category };
}

/**
 * Quick links after switching university: the old university's built-in links that the student
 * did not edit are removed, and the new university's built-in links are added. Links the
 * student made or edited stay.
 */
export function swapUniversityQuickLinks<T extends { id: string; url: string; title: string; category: string }>(
  links: T[],
  fromId: string,
  toId: string,
  makeLink: (p: QuickLinkPreset) => T
): T[] {
  const from = getUniversity(fromId);
  const to = getUniversity(toId);
  const untouched = (l: T) => (from.quickLinks || []).some(p => p.id === l.id && p.url === l.url && p.title === l.title);
  const kept = (links || []).filter(l => !untouched(l));
  const add = (to.quickLinks || []).filter(p => !kept.some(l => l.id === p.id || l.url === p.url)).map(makeLink);
  return [...kept, ...add];
}

/**
 * Curated well-known Arab world and flagship global universities organized by LMS platform
 * (used for LMS directories, campus coverage lists, and dependent LMS -> University filtering in Admin).
 * Every standard Blackboard, Canvas, Moodle, Brightspace, or custom university portal works even if unlisted.
 */
/** "A 90+ · B+ 85+ · ... · F below 60", for the GPA card. */
export function describeGradeScale(scale: GradeRow[]): string {
  const rows = scale.filter(g => g.min > 0);
  const lowest = rows[rows.length - 1];
  const parts = rows.map(g => `${g.letter} ${g.min}+`);
  if (lowest) parts.push(`F below ${lowest.min}`);
  return parts.join(' · ');
}
