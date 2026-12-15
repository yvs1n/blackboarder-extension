export type TaskType = 
  | 'quiz' 
  | 'assignment' 
  | 'exam' 
  | 'project' 
  | 'lab' 
  | 'meeting' 
  | 'other';

export type TaskPriority = 'high' | 'medium' | 'low';
export type TaskStatus = 'pending' | 'completed' | 'dismissed';
export type TaskVisibility = 'active' | 'hidden';
export type TaskHiddenReason =
  | 'makeup_completed'
  | 'extension_completed'
  | 'quota_exhausted'
  | 'review_session'
  | 'manual_hide';

export type Weekday = 'Sunday' | 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

export interface CustomScheduleSlot {
  days: Weekday[];
  startTime: string; // 24-hour "HH:MM", e.g. "11:00"
  endTime: string;   // 24-hour "HH:MM", e.g. "12:15"
  room: string;      // e.g. "A8-103", "Central Lab Men - 105"
  location?: string; // e.g. "UOS Men's Campus, A8, 103"
  instructor?: string;
}

export interface CustomSyllabusComponent {
  id: string;
  name: string;
  type: TaskType;
  totalWeight: number; // e.g. 20 for 20%
  count?: number;      // e.g. 4 for 4 quizzes
  outOf?: number;      // items held when only the best `count` count, e.g. 3 for "best 2 of 3"
  unitWeight?: number; // e.g. 5 for 5% each
  note?: string;
  keywords?: string[]; // e.g. ["quiz", "test", "كويز"]
}

export interface MarkGroupConfig {
  id: string;
  /** Group display name (e.g. "Coursework", "Quizzes Average", "HW Average") */
  name: string;
  /** Optional Blackboard summary/rollup mark ID (`task.id` or `gradeSourceId`) whose score represents this group's official total */
  rollupMarkId?: string;
  /** Optional parent group ID for nested hierarchy (e.g. "Quizzes Average" nested inside "Coursework") */
  parentGroupId?: string;
  /** Explicit course weight % this group contributes to the final grade (e.g. 55 for "Out of 55", 25 for "Coursework") */
  weight?: number;
  /** Direct member mark IDs (`task.id` or `gradeSourceId`) nested under this group */
  memberMarkIds: string[];
}

export interface UserCourseConfig {
  id: string;
  courseCode: string;
  courseName: string;
  crn?: string;
  creditHours?: number; // for the GPA; 0 for non-credit/training courses, 3 when missing
  colorHex: string;
  aliases: string[];
  scheduleSlots: CustomScheduleSlot[];
  syllabus: CustomSyllabusComponent[];
  markGroups?: MarkGroupConfig[];
  markGroupsPromptDismissed?: boolean;
  markGroupsUpdatedAt?: string;
  /** Official final letter grade from transcript/registrar (e.g. "A", "B+"), overrides coursework GPA calculation when set */
  officialGrade?: string;
  officialGradeUpdatedAt?: string;
}

/**
 * Who the student is, academically: the university (grading scale, quick links) and an optional
 * edited scale. Synced inside the data payload; the newer updatedAt wins.
 */
export interface StudentProfile {
  universityId: string;
  /** The student's full or preferred name extracted from Blackboard */
  studentName?: string;
  /** The student's institutional ID (e.g. U000xxxxx or userName) */
  studentId?: string;
  /** Institutional email if available */
  studentEmail?: string;
  /** Academic major if extracted from exam page or profile */
  major?: string;
  /** Academic college if extracted from exam page or profile */
  college?: string;
  /** The student's own scale; replaces the university's when set */
  gradeScale?: { letter: string; min: number; points: number }[];
  /** 'custom' when manually edited/pasted/picked by student, 'detected' when auto-fetched from LMS */
  gradeScaleSource?: 'custom' | 'detected';
  /** 'picked' in onboarding or Settings, 'detected' from the Blackboard address */
  source?: 'picked' | 'detected';
  /** Academic level: switches university grading rules & minimum passing mark */
  studyLevel?: 'undergraduate' | 'postgraduate';
  /** Cumulative credit hours completed prior to tracking in Blackboarder (e.g. 45 credits) */
  priorCredits?: number;
  /** Cumulative GPA prior to tracking in Blackboarder (e.g. 3.35) */
  priorGpa?: number;
  /** Target degree credit hours required for graduation (e.g. 132 credits) */
  targetCredits?: number;
  /** Desired Target Term GPA (e.g. 3.75) for exam mark allocation */
  targetTermGpa?: number;
  /** Desired Target Cumulative GPA (CGPA) for scholarship retention or honors (e.g. 3.60) */
  targetCgpa?: number;
  /** Target GPA planner mode: 'cgpa' (scholarship / cumulative target) or 'term' (direct semester target) */
  targetGpaMode?: 'cgpa' | 'term';
  /** Current active academic semester name (e.g. "Fall 2026") */
  currentSemesterName?: string;
  /** Student's explicit LMS platform choice in Settings ('auto' lets scans detect it) */
  lmsType?: 'auto' | 'blackboard' | 'canvas' | 'moodle' | 'brightspace' | 'custom';
  /** LMS platform detected automatically from the most recent scan */
  detectedLmsType?: 'blackboard' | 'canvas' | 'moodle' | 'brightspace' | 'custom';
  updatedAt: string;
}

export interface ArchivedCourseRecord {
  code: string;
  name: string;
  creditHours: number;
  grade?: string;
  points?: number;
  percent?: number;
  colorHex?: string;
}

export interface ArchivedSemester {
  id: string;
  name: string;
  academicYear?: string;
  archivedAt: string;
  termGpa?: number;
  gradedCredits: number;
  totalCredits: number;
  courses: ArchivedCourseRecord[];
  fullCourses?: UserCourseConfig[];
  fullTasks?: DeadlineTask[];
}

export interface AcademicBaseline {
  priorCredits?: number;
  priorGpa?: number;
  targetCredits?: number;
  currentSemesterName?: string;
}

export interface CumulativeGpaSummary {
  termGpa?: number;
  termGradedCredits: number;
  termTotalCredits: number;
  cgpa?: number;
  totalGradedCredits: number;
  totalCompletedCredits: number;
  targetCredits?: number;
  degreeProgressPercent?: number;
  archivedSemestersCount: number;
}

export type PaymentCategory = 'tuition' | 'installment' | 'registration' | 'housing' | 'late_fee' | 'other';

export interface PaymentItem {
  id: string;
  title: string;
  category: PaymentCategory;
  amount?: number;
  currency: string;
  dueDate: string; // ISO 8601
  status: 'pending' | 'paid';
  paidAt?: string;
  termName?: string;
  methodNote?: string;
  portalUrl?: string;
  source: 'manual' | 'preset' | 'portal';
  createdAt?: string;
  updatedAt: string;
}

import type { SharedPreferences } from './core/sharedPreferences';
export type { SharedPreferences };

export interface FirebaseSyncPayload {
  tasks: DeadlineTask[];
  lastSync: string;
  device?: string;
  count: number;
  syncKey?: string;
  quickLinks?: QuickLink[];
  courses?: UserCourseConfig[];
  coursesUpdatedAt?: string;
  tombstones?: Record<string, string>;
  profile?: StudentProfile;
  semesters?: ArchivedSemester[];
  semestersUpdatedAt?: string;
  payments?: PaymentItem[];
  paymentsUpdatedAt?: string;
  preferences?: SharedPreferences;
}

export interface Announcement {
  id: string;
  courseCode: string;
  courseName: string;
  title: string;
  author?: string;
  postedAt?: string; // ISO date string
  contentText: string;
  contentHtml?: string;
  sourceUrl: string;
  scannedAt: string;
}

export interface DeadlineTask {
  id: string;
  announcementId?: string;
  announcementPostedAt?: string;
  courseCode: string;
  courseName: string;
  title: string;
  description: string;
  dueDate: string; // ISO 8601 string
  columnDueDate?: string; // Official Blackboard gradebook column due date (kept off pending calendar)
  columnCreated?: string; // Official Blackboard gradebook column creation timestamp (tiebreaker for undated columns)
  columnPosition?: number; // Official Blackboard gradebook display order index (tiebreaker for undated columns)
  hasSpecificTime: boolean;
  timeSource?: 'explicit' | 'schedule' | 'default';
  type: TaskType;
  priority: TaskPriority;
  status: TaskStatus;
  sourceSnippet: string;
  confidence: number; // 0.0 - 1.0
  extractedBy: 'local' | 'ai' | 'manual';
  weight?: number; // Grade percentage, e.g. 5 for 5%
  weightDisplay?: string; // Formatted badge text, e.g. "5% of Grade"
  syllabusNote?: string; // Syllabus rule explanation
  room?: string; // Classroom, lab, or hall (e.g. "A8-103", "W8-Lab 3")
  notes?: string; // Student custom notes and instructions
  summary?: {
    topics?: string;
    formatRules?: string;
    brief?: string;
  };
  submissionStatus?: 'pending' | 'submitted' | 'graded';
  submittedAt?: string; // ISO string or human-readable date
  submissionReceipt?: string; // Confirmation receipt number
  score?: number; // Earned marks (e.g. 9.5)
  maxScore?: number; // Total possible points (e.g. 10)
  scoreDisplay?: string; // Formatted badge text (e.g. "9.5 / 10" or "95%")
  gradeFeedback?: string; // Instructor feedback comments
  gradedAt?: string;
  completedAt?: string; // ISO string when task was completed or marked done
  markProvisional?: boolean; // Mark from a column first seen graded before the item's date; any other column replaces it // When Blackboard says that column was graded; a later-graded column replaces an earlier one
  gradeSourceId?: string; // Gradebook column the mark came from ("gb:_123_1"); only that column updates it
  gradeSourcesBefore?: string[]; // Gradebook columns already graded before this task's date (a practice run), never applied to it
  dismissedGradeSources?: string[]; // Gradebook columns whose marks the student deleted explicitly
  ignoreMark?: boolean; // Excluded from GPA & course calculations while keeping the gradebook row visible
  visibility?: TaskVisibility; // 'hidden' keeps non-applicable items (makeup/extensions/reviews) out of active views for friend lookup
  hiddenReason?: TaskHiddenReason; // Rulebook B5 reason explaining why this item is hidden
  hiddenReasonLabel?: string; // Human-readable explanation shown on Hidden cards
  visibilityLocked?: TaskVisibility; // Explicit user Restore/Hide override so auto-rules never flip it back
  isBonus?: boolean; // Bonus mark / extra credit (adds to earned course points without increasing required weight)
  bonusUnit?: 'points' | 'percent'; // Whether bonus value is pure points ('points') or percentage ('percent')
  bonusTarget?: string; // 'total' (pure extra credit on final %) or 'comp:<id>' / 'type:<taskType>'
  bonusTargetLabel?: string; // Human-readable target label (e.g. 'Course Total', 'Quizzes')
  isPayment?: boolean; // Projected client-only flag for unpaid financial deadlines on Calendar/Deadlines
  paymentId?: string;
  paymentAmountText?: string;
  paymentCategory?: PaymentCategory;
  calendarSynced?: boolean;
  userEdited?: boolean;
  ar?: TaskArabicMirror; // Automatic bilingual mirror kept in sync with English updates
  createdAt: string;
  updatedAt: string;
}

export type UiLanguage = 'en' | 'ar';

export interface TaskArabicMirror {
  title: string;
  courseName?: string;
  description?: string;
  sourceSnippet?: string;
  brief?: string;
  topics?: string;
  formatRules?: string;
  weightDisplay?: string;
  syllabusNote?: string;
  room?: string;
  hiddenReasonLabel?: string;
  translatedBy?: 'local' | 'ai' | 'source';
  sourceSig?: string;
  updatedAt: string;
}

export interface TaskSubmissionUpdate {
  courseCode?: string;
  courseName?: string;
  title: string;
  submissionStatus: 'submitted' | 'graded';
  submittedAt?: string;
  submissionReceipt?: string;
  score?: number;
  maxScore?: number;
  scoreDisplay?: string;
  feedback?: string;
  sourceId?: string; // Gradebook column id ("gb:_123_1")
  dueDate?: string; // Official instructor due date from Blackboard column, if set
  gradedAt?: string; // When Blackboard recorded the grade, if it says
  columnCreated?: string; // When Blackboard created the gradebook column
  columnPosition?: number; // Instructor display position in Blackboard gradebook
}

// Generative AI service. Each keeps its own key, so switching back and forth loses nothing
export type AiProvider = 'openrouter' | 'ifm' | 'custom';

export interface UserSettings {
  openRouterApiKey: string;
  openRouterModel: string;
  useAiExtraction: boolean;
  aiProvider?: AiProvider;
  ifmApiKey?: string;
  customAiBaseUrl?: string; // Any OpenAI-compatible service, e.g. https://api.example.com/v1
  customAiApiKey?: string;
  customAiModel?: string;
  aiPass?: string; // Lets paired phones use the AI model; travels only in the pairing link
  autoScanOnPageLoad: boolean;
  badgeNotification: boolean;
  reminderHoursBefore: number;
  /** Minutes before each class to remind; 0 turns class reminders off */
  classReminderMinutes?: number;
  /** Each day's classes in Blackboarder's calendar (Settings > Calendar); on unless turned off */
  showClassesInCalendar?: boolean;
  /** Unpaid financial deadlines in Calendar & Deadlines; on unless turned off */
  showPaymentsInCalendar?: boolean;
  /** Unified hex color shared across all tuition & payment items (white `#ffffff` by default) */
  paymentColor?: string;
  /** Include rule-hidden (not applicable) deadlines on home/lock screen & wallpaper widgets; off by default */
  showHiddenInWidgets?: boolean;
  customDomains: string[];
  customWeights?: Record<string, any>;
  autoSyncMidnight?: boolean;
  autoSyncOnScan?: boolean;
  syncKey?: string;
  theme?: 'light' | 'dark' | 'system';
  blackboardDarkMode?: boolean;
  openInSidePanel?: boolean;
  language?: UiLanguage;
}

export const DEFAULT_SETTINGS: UserSettings = {
  openRouterApiKey: '',
  openRouterModel: 'google/gemini-3.8-flash',
  useAiExtraction: false,
  aiProvider: 'openrouter',
  ifmApiKey: '',
  customAiBaseUrl: '',
  customAiApiKey: '',
  customAiModel: '',
  autoScanOnPageLoad: true,
  badgeNotification: true,
  reminderHoursBefore: 24,
  classReminderMinutes: 15,
  showClassesInCalendar: true,
  showPaymentsInCalendar: true,
  paymentColor: '#ffffff',
  showHiddenInWidgets: false,
  customDomains: ['blackboard.sharjah.ac.ae', 'elearning.sharjah.ac.ae', 'blackboard.com'],
  autoSyncMidnight: true,
  autoSyncOnScan: true,
  syncKey: '',
  theme: 'system',
  blackboardDarkMode: true,
  openInSidePanel: false,
  language: 'en'
};

export interface ScanResult {
  announcementsFound: number;
  newDeadlinesFound: number;
  tasks: DeadlineTask[];
}

export type QuickLinkCategory = 'attendance' | 'study_plan' | 'marks' | 'portal' | 'other';

export interface QuickLink {
  id: string;
  title: string;
  url: string;
  category: QuickLinkCategory;
  icon?: string;
  createdAt: string;
  updatedAt?: string;
}

/**
 * Quick links a new install starts with: none. Each student's links are their own; the university's
 * built-in links (src/core/universities.ts) are added when the university is set.
 */
export const DEFAULT_QUICK_LINKS: QuickLink[] = [];

