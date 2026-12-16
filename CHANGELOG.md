# Changelog

All notable changes to the Courseboarder (formerly Blackboarder) project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.1.5] - 2026-12-16

### Highlights
- **Windows Widget Shape Toggle, App Icon & Sub-Pixel Glass Optics:** Embedded the Courseboarder multi-resolution application icon into `BlackboarderWidget.exe`, added a `Widget Shape` selector (`Squircle (Liquid Glass)` vs `Square (Swiss Grid)`) with bicubic live preview scaling, and upgraded the renderer to sub-pixel superellipse alpha coverage (`SquircleSdf`), bilinear edge dispersion, and micro-dithering so edges and transparency render crisply without jagged clipping.
- **Focused Extension `Widgets` Tab:** Added the `Widgets` tab icon, removed `Widget Preferences` from the extension (keeping it in Companion and Desktop App), and shortened desktop download/setup buttons so every button fits on a single line without wrapping or overflow.
- **Browser-Aware Migration Banner & Standard Banner Lists:** Adapted the unpacked migration banner and Settings > Updates card dynamically to Chrome, Brave, Edge, Firefox, Opera, and Vivaldi, and formatted multi-item migration steps and remote announcement banners as indented `<ol>`/`<ul>` lists.

### Fixed & Improved
- **Extension & Companion Widgets (`src/popup/index.html`, `src/popup/modules/settingsView.ts`, `mobile-web/companion/index.html`):** Preserved cloud-synced `showHiddenInWidgets` when saving extension settings and aligned Companion `Widgets` SVG icons cleanly.
- **Desktop Liquid Glass Renderer (`widgets/windows/LiquidGlassRenderer.cs`, `widgets/windows/SettingsForm.cs`, `widgets/windows/AppConfig.cs`, `widgets/windows/SyncEngine.cs`):** Added `Shape` config persistence and sync invalidation plus integrated SDF specular bevel rims on `Squircle` cards.
- **Announcement List Formatting (`src/popup/modules/adminBanners.ts`, `src/mobile/app/18-admin-banners.js`, `src/popup/styles/10-walkthrough.css`, `src/mobile/styles/09-onboarding-design.css`):** Standardized indented numbered and bulleted lists across extension and Companion announcement banners.

---

## [2.1.4] - 2026-12-16

### Highlights
- **Uniform Widgets Settings Tab:** Moved widget preferences and setup cards into a dedicated `Widgets` settings section (`General, Sync, Calendar, Widgets, Alerts, Data, Updates` plus `Scanning` in the extension) arranged in a uniform CSS Grid (`4x2` in the extension popup, equal-size cells on the phone companion) with matching button sizes.
- **Today's Classes & Hidden Deadlines Across All Widgets:** Enabling `Show My Classes` on the Calendar or `Include Hidden Deadlines in Widgets` now renders today's remaining classes alongside deadlines across iOS Scriptable, Windows Desktop/Lock Screen, Android KWGT/Web, and SVG wallpaper widgets, fixing a bug where Windows background renders omitted `includeHidden`.
- **Optical Liquid Glass Desktop Widget:** Upgraded the Windows widget renderer with real perimeter rim optical refraction, `1.45x` backdrop vibrancy saturation boost, dark neutral tinting, directional hairline rim glow, and concentric rounded card corners.
- **Extension Updater Accuracy & CDN Bypass:** Added semver comparison and GitHub API fallback in `fetchRemoteVersion` plus live `/api/store-versions` and `/companion/version.json` checks on store builds so newly pushed versions no longer falsely report "Up to Date" while CDN caches or store reviews catch up.

### Fixed & Improved
- **Settings Navigation & i18n Icons (`src/popup/index.html`, `src/popup/styles/09-settings-courses.css`, `mobile-web/companion/index.html`, `src/mobile/styles/14-polish-gpa-courses.css`, `src/core/i18nDictionaries.ts`):** Added the `Widgets` tab across both apps, standardized equal-height/equal-width grid buttons, and scoped companion settings-tab Arabic translations to `span` children so SVG icons remain intact when switching languages.
- **Updater & Permissions (`public/manifest.json`, `src/utils/extension/updateChecker.ts`, `src/background/autoUpdate.ts`, `src/popup/modules/settingsUpdates.ts`):** Added `courseboarder.pages.dev` host permission across builds, bypassed stale GitHub raw CDN cache on equal builds, surfaced live store vs pending-review status cleanly, and added loading feedback to the unpacked manual check button.

---

## [2.1.3] - 2026-12-16

### Highlights
- **iOS Widget Concentric Curves & Empty-State Layout:** Upgraded the iPhone Scriptable Home Screen widget with concentric rounded corners aligned to iOS widget edges, top-anchored layout spacing, consistent offline header pill labeling, and a full-width centered empty/offline state card that fills the widget cleanly.
- **Changelog Heading Highlighting Fix:** Fixed multi-word bullet headings failing to bold in both the extension What's New dialog (`Settings > Updates`) and the web changelog page by detecting `: ` separators without rejecting longer descriptive titles.

### Fixed & Improved
- **iOS Scriptable Widget (`widgets/ios/blackboarder-widget.js`, `mobile-web/companion/widget.js`):** Computed concentric inner corner radii (`headerRadius`, `cardRadius`, `rowRadius`, `pillRadius`) matching outer iOS widget geometry, replaced the floating narrow empty box with a full-width vertical empty/offline state stack, prevented `"All Caught Up"` pill collisions when offline without cached deadlines, and top-aligned partial deadline lists with a flexible bottom spacer.
- **Changelog Bullet Bold Detection (`src/popup/modules/settingsUpdates.ts`, `scripts/seoPages.mjs`):** Switched `populateChangelogList` and `formatReleaseBulletHtml` to match `: ` prefixes up to 120-140 characters so headings containing punctuation or long titles always render bold cleanly.

---

## [2.1.2] - 2026-12-16

### Highlights
- **Live External University Catalog (`/api/universities` + Admin Smart Quick-Add):** Extensions and the Phone Companion now fetch university presets and grading scales dynamically from `courseboarder.pages.dev` (merging built-in defaults with live Admin Dashboard entries using Smart LMS & Grading Scale inference).
- **UOWD WAM Support & Expanded UAE Campuses:** Added University of Wollongong in Dubai with Moodle detection, Weighted Average Mark (WAM) calculation, `PS`/`TF` aliases, and official portal quick links (MyUOWD, SOLS, Moodle), plus UAE coverage for University of Birmingham Dubai, Heriot-Watt University Dubai, Khalifa University, HCT, CUD, Murdoch Dubai, GMU, MBRU, and more.
- **Native Store Update Check from Settings:** Store builds now support clicking Check for Updates in Settings > Updates to check, download, and apply Chrome Web Store / Edge Add-ons updates right inside the extension.
- **Settings Navigation & Landing Page Polish:** Balanced the Extension and Companion Settings tabs into clean icon-plus-label segmented rails without orphan grid cells, added smooth hero load-in and scroll-reveal animations, and tucked alternate mobile setup guides cleanly inside the install section switcher.

---

## [2.1.1] - 2026-12-16

### Highlights
- **Canvas, Moodle & Universal LMS Date and Grade Fixes:** Fixed timezone-aware deadline normalization, UK/international course code detection (`4COM1042`, etc.), Canvas dashboard card titles, and full REST/DOM gradebook extraction so courses show proper titles, accurate due dates, and all released marks automatically.
- **Universal Syllabus & Timetable Confirmation:** Expanded automatic syllabus, weight, and meeting-time discovery across Canvas, Moodle, Brightspace, and Blackboard during onboarding calibration so every course structure can be verified in one place.
- **UI, GPA & Modal Unification Polish:** Reorganized `My Courses` into a clean 3x2 toolbar grid with segmented mark-breakdown bars, clarified the `Current Standing` vs. `Academic Goal` hierarchy with aligned preset rows, standardized responsive modal and drawer dimensions across the extension and phone companion, and eliminated mobile wrapping/clipping edge cases.
- **Synced Icons & Architecture Diagrams:** Synced Companion PWA and store PNG icons cleanly from the square Courseboarder logo, added a standalone popup favicon, and added Floorplan system architecture diagrams to the documentation.

### Fixed & Improved
- **Universal LMS Extraction (`src/adapters/canvasAdapter.ts`, `canvasGradesHelper.ts`, `moodleAdapter.ts`, `adapterUtils.ts`, `recipeRunner.ts`):** Added `/api/v1/dashboard/dashboard_cards` and HTML course-title fallbacks so numeric/opaque LMS course IDs upgrade cleanly to full course titles; respected portal `time_zone` settings and paginated `/submissions`, `/grades`, `/quizzes`, and `/planner/items` endpoints; fixed comma-decimal score parsing in Moodle; and enabled `gbcol_` LMS gradebook matching across all platforms (`src/utils/marks/gradebook.ts`, `gpa.ts`, `marks.ts`, `taskMarkSanitize.ts`).
- **Extension & Companion Layout Craft (`src/utils/marks/grades.ts`, `syllabusProgress.ts`, `src/popup/styles/18-polish-gpa-courses.css`, `src/mobile/styles/14-polish-gpa-courses.css`):** Unified dialog widths/heights (`--modal-width`, `--modal-max-height`), fixed dark-mode `Add Room` pills, prevented narrow-screen clipping on `Current Term` selects and `Syllabus Progress` legends, and aligned `Edit Course` form rows cleanly.

---

## [2.1.0] - 2026-12-15

### Highlights
- **14 Global Grading Scales & Auto LMS Scheme Detection:** Automatically reads letter cutoffs from Canvas, Blackboard, Brightspace, and Moodle when exposed by your portal, adds 14 global grading scale archetypes (US 4.0, Canada, Saudi 5.0, UK Honours, Europe ECTS, German/GUC, Australia 7.0/4.0, 0-100%, and UAE presets), and adds Paste Scale so you can paste any syllabus table in seconds.
- **Type-to-Search University Onboarding & Scan Check:** Type your university name during setup to get an instant grading scale and LMS recommendation, then confirm HTTP scan results on your first calibration (or jump straight to page-DOM Tab Scan or the Portal Learner Wizard if anything looks off).
- **New Courseboarder Square Logo & Unified Payment Alerts:** Updated extension, web, and store branding to the new Courseboarder square calendar icon, and standardized Tuition & Fees badges to a clean white default with a custom color picker in the Payments view.
- **Privacy-Safe Report Issue Modal:** Report broken screens directly from Settings with a locally rendered, PII-redacted screen preview (never capturing background tabs or passwords) and non-PII diagnostics.

### Added & Changed
- **Universal University Search & Global Scale Engine (`src/core/universitySearch.ts`, `src/core/universities.ts`, `src/core/universityDirectory.ts`, `src/core/gradeScaleParser.ts`, `src/adapters/gradeSchemeReader.ts`):** Added 14 global scale archetypes, expanded campus presets across MENA and international institutions, added `recommendScaleForUniversityQuery()` autocomplete in onboarding, and added automatic REST/DOM grading scheme readers across LMS adapters.
- **First-Scan Calibration Verification & Privacy-First Feedback (`src/popup/modules/calibrationModal.ts`, `src/popup/modules/feedbackModal.ts`, `src/worker/04b-contact.js`):** Added `#calibration-data-check` (`Scan Page` + `Teach Custom Portal` fallbacks) and `#modal-feedback` (`Report Issue`) with automatic redaction of student names, IDs, sync keys, emails, and API tokens before optional attachment to `/api/contact`.
- **Unified Tuition & Fees Color + Refreshed Branding & Documentation (`src/core/payments.ts`, `src/popup/modules/paymentsView.ts`, `src/mobile/app/17-payments.js`, `assets/branding/`, `assets/icons/`, `assets/screenshots/`, `README.md`, `export/extension/README.md`):** Unified all payment cards under one customizable badge/border color (`#ffffff` default), rolled out Courseboarder square Option B icons, and updated both READMEs with refreshed live captures.

---

## [2.0.0] - 2026-12-14

### Highlights
- **Meet Courseboarder (Universal LMS Support):** Blackboarder is now Courseboarder! Works out of the box with Blackboard, Canvas, Moodle, and Brightspace, with zero changes required for existing students (your `BBS-` sync key, deadlines, courses, and grades keep working automatically).
- **Teach Any University Portal Wizard:** On a custom or regional campus portal? Open Settings > Scanning > Launch Portal Learner to passively detect your courses, deadlines, grades, and announcements, confirm them once, and scan automatically every semester.
- **Global Grading Scale Presets:** Added built-in US 4.0, Canada Ontario 4.0, UK Honours, Europe ECTS, and Australia HD-P scales alongside UAE universities, plus a cleaner Marks empty state and sharper Dark Mode modal contrast.

---

## [1.8.59] - 2026-12-14

### Highlights
- **Faster Sync & Lighter Battery Usage:** Conditional ETag (`304`) syncing, edge caching, and smarter background check intervals cut network traffic and battery drain.
- **Zero-Wait Static Pages & Indexed Push Alerts:** Static landing and companion assets serve directly from edge cache, while scheduled reminder ticks only wake devices with upcoming due dates.
- **Readable Release Notes:** Update popups and Settings > Updates now show clear summaries of what improved instead of raw developer commit messages.

### Infrastructure & Performance
  - Added `_routes.json` and `_headers` on Cloudflare Pages so landing pages, Companion PWA, fonts, and icons serve directly from CDN without invoking the Worker, while redirecting legacy `/?key=`, `/?sync=`, and `/?code=` URLs client-side.
  - Added Cloudflare `caches.default` caching (5-minute TTL, auto-purged on admin writes) on `/api/announcements` and `/api/remote-config`, plus conditional `ETag` / `If-None-Match` (`304 Not Modified`) responses on `GET /api/tasks` and `/feed.ics`.
  - Added Cloudflare D1 (`vaults`, `push_subs`, `sealed_ai`) with automatic lazy Firebase RTDB migration, optimistic ETag conflict handling, and an indexed `next_push_at` scheduler (`d1ListDuePushUsers`) so push cron ticks inspect only subscribers with due alerts.
- **Client Polling & Conditional Sync (`src/utils/sync/firebaseSync.ts`, `src/background/serviceWorker.ts`, `src/utils/extension/adminSync.ts`, `src/popup/modules/settingsSync.ts`):**
  - Added per-key `ETag` caching (`If-None-Match` -> `304`) to `fetchTasksFromFirebase`, increased background intervals (`30m` vault sync, `3m` scan request checks, `60m` announcements), and gated idle background polling for unpaired desktop installs behind `bbs_cloud_active`.
- **Student-Readable Update Changelog (`scripts/build.js`, `src/popup/modules/settingsUpdates.ts`, `src/popup/index.html`):**
  - Added support for student-facing `### Highlights` summaries in `CHANGELOG.md` (with automatic path/symbol cleanup fallback) and replaced raw commit headers in `#modal-changelog` and Settings > Updates.

---

## [1.8.58] - 2026-12-08

### Highlights
- **Direct Gradebook Marks:** Numeric scores are now read directly from your Blackboard gradebook even when they do not show up in the Activity Stream.
- **Official Final Grades & Transcript Import:** Lock official registrar letter grades (A, B+, and more) or import your Banner Academic Transcript with confirmation to keep Term and Cumulative GPA exact.
- **Synced Term Switcher on Courses:** Switching semesters on the Courses or Marks tab keeps both views aligned so you can review past courses and copy them back anytime.

### Added & Fixed

- **Reliable Direct Gradebook Numeric Extraction (`src/utils/marks/gradebook.ts`, `src/scan/blackboardApi.ts`, `src/scan/scanPipeline.ts`, `src/content/domStreamScraper.ts`, `src/content/scraper.ts`, `src/utils/marks/marks.ts`, `src/rulebook/b5-applicability.ts`):**
  - Expanded `gradebookToUpdates` and `fetchCourseGradebook` to parse numeric `displayGrade.text` strings (`"18"`, `"18.5 / 20"`, `"85%"`), `manualScore`/`overriddenScore` fields, fallback `v1` grades without `userId`, and public `v2` gradebook endpoints when `v1` omits or fails on a column.
  - Added `/ultra/grades` DOM fallback scraping in `scrapeUltraGradesPage()`, preserved raw points-only numeric columns when `maxScore` is omitted (`formatScore` as `18 pts`), and exempted already-graded items from Rulebook B5 quota/makeup suppression (`B5.0.2`).
- **Official Final Grade Overrides & Banner SSB Academic Transcript Importer (`src/core/transcriptParser.ts`, `src/popup/modules/transcriptModal.ts`, `src/mobile/app/10c-transcript-modal.js`, `src/utils/marks/gpa.ts`, `src/core/targetGpa.ts`, `src/utils/marks/grades.ts`, `src/utils/sync/`):**
  - Added per-course `officialGrade` + `officialGradeUpdatedAt` on `UserCourseConfig` (synced and timestamp-merged across Firebase Vault devices in `sanitizeCloudCourses` and `mergeCoursesMarkGroups`), letting students lock registrar letter grades (`A`, `B+`, etc.) directly inside Marks or Transcript Import while retaining coursework marks below.
  - Added **Import Transcript** (`#modal-transcript-import`) in both the Extension and Companion PWA to parse open Banner SSB Academic Transcript tabs (or pasted/uploaded transcript HTML/text) and prompt for explicit checkbox + grade confirmation before saving active course final grades or historical archived terms.
- **Linked Term Switcher on Courses Tab (`src/popup/index.html`, `mobile-web/companion/index.html`, `src/popup/modules/coursesView.ts`, `src/popup/marksViewController.ts`, `src/mobile/app/09-profile-semesters.js`, `src/mobile/app/11-courses-editor.js`):**
  - Added synchronized Term selector (`#select-courses-semester-view`) on the Courses tab in both Extension and Companion so switching terms updates Marks and Courses together, displaying archived term courses and schedules with `+ Copy` back to Current Term.

---

## [1.8.57] - 2026-12-05

### Fixed

- **Complete Cross-Device Encrypted Firebase Vault Sync (`src/mobile/app/05-sync-fetch.js`, `src/mobile/app/16-pairing-cloud-sync.js`, `src/mobile/core.ts`, `src/utils/sync/firebaseSync.ts`, `src/background/serviceWorker.ts`, `src/popup/modules/syncController.ts`, `src/utils/tasks/taskMerge.ts`, `src/core/semesters.ts`, `src/userscript/storageBridge.ts`, `src/worker/`):**
  - Updated Companion `pushStateToCloud()` and `fetchTasksFromServer()` to use `BB.mergeCloudTasks()`, reconcile `tasks`, `tombstones`, `courses` (including per-course `markGroups`), `profile`, and `semesters` locally on every push/pull cycle without losing task metadata (`summary`, `gradeFeedback`, `completedAt`, `gradeSourcesBefore`, `timeSource`).
  - Added `sem_<id>` deletion tombstones in `mergeArchivedSemesters()`, Extension, and Companion so deleting archived semesters propagates cleanly without resurrecting across devices.
  - Preserved `profile`, `semesters`, `semestersUpdatedAt`, `paymentsUpdatedAt`, `preferences`, and `backupEpoch` across Extension `pushTasksToFirebase()`, background `overwriteCloudVault()` / `pullTasksFromFirebaseToLocal()`, iOS Safari `syncUserscriptVault()`, and Cloudflare Worker `/api/tasks`, `/api/sync`, and `newerProfileJs`.

---

## [1.8.56] - 2026-12-05

### Fixed & Updated

- **Mark Groups Persistence & Cross-Device Sync (`src/types.ts`, `src/utils/sync/syncMerge.ts`, `src/utils/sync/cloudSanitize.ts`, `src/popup/modules/coursesView.ts`, `src/mobile/app/11-courses-editor.js`, `src/mobile/app/10b-mark-groups-modal.js`, `src/core/calibrationWizard.ts`, `src/core/courseImporter.ts`):**
  - Preserved `markGroups`, `markGroupsPromptDismissed`, and `markGroupsUpdatedAt` when saving course edits in the Extension and Companion editors, Calibration Wizard, and course importers.
  - Fixed Companion Mark Groups persistence in `src/mobile/app/10b-mark-groups-modal.js` so changes write through `applyCoursesFromPhone` (`bbs_mobile_courses*`) and re-render `renderGradeTracker()` instead of legacy unused storage keys.
  - Added per-course `markGroupsUpdatedAt` conflict resolution (`mergeCoursesMarkGroups`) across `mergeForCloudWrite`, `05-sync-fetch.js`, and `syncController.ts` so unrelated course updates on one device never wipe Mark Groups organized on another while still honoring explicit deletions.
- **Phone Push & Notification Deduplication (`src/mobile/app/04-notifications-push.js`, `src/worker/04-web-push.js`, `src/worker/05-router.js`, `mobile-web/companion/sw.js`):**
  - Added persistent `deviceId` tracking (`bbs_push_device_id`) and server-side subscription deduplication in `/api/push/subscribe` and `runPushTick` so re-subscribed endpoints on the same device merge prior `sent` records instead of sending multiple duplicate notifications.
  - Serialized `runPushTick`, `subscribeServerPush`, `checkUpcomingDeadlines`, `saveStoredTasksForNotifications`, and Service Worker deadline checks (`notifiedMap` pre-stamping, `localStorage` sync-back from SW cache, and `getNotifications({ tag })` quiet suppression) to prevent duplicate bursts during overlapping timers or crons.
- **Firefox Add-ons (AMO) Live Store Links (`mobile-web/index.html`, `mobile-web/landing-motion.js`, `scripts/seoPages.mjs`, `README.md`, `export/extension/README.md`, `mobile-web/llms.txt`, `docs/INSTALL_EXTENSION.md`):**
  - Updated desktop & Android Firefox install instructions, Schema.org metadata, SEO university pages, and documentation badges to link directly to the approved Mozilla Firefox Add-ons listing (`https://addons.mozilla.org/en-US/firefox/addon/blackboarder/`, `v1.8.54+`), keeping GitHub Release ZIPs as a fallback option.

---

## [1.8.55] - 2026-12-02

### Added

- **Tabular Marks Ledger & Collapsible Nested Mark Groups (`src/core/markGroups.ts`, `src/utils/marks/gradesTable.ts`, `src/utils/marks/gradesI18n.ts`, `src/popup/modules/markGroupsModal.ts`, `src/mobile/app/10b-mark-groups-modal.js`):**
  - Redesigned the Marks list in both the Extension and Phone Companion into an aligned tabular grid matching the structured announcement summary style (`Assessment`, `Score`, `%`, Actions), keeping `Waiting`/`Submitted` subtitles cleanly inside the row without badge overlap.
  - Added hierarchical **Mark Groups** so professor-uploaded summary/rollup columns (`CourseWork_with_Bonus`, `CourseWork_without_Bonus`, `Out of 55`, `Quizzes Average`, `HW Average`, etc.) can wrap child assessments and nested sub-groups without double-counting toward GPA.
  - Added **Smart Auto-Matching Quick-Add** (`suggestMembersForMarkGroup`, `buildAutoGroupsForDetectedRollups`) to automatically suggest/build nested groups while excluding Final Exams, other rollup rows, and Midterms unless the group cap accommodates them, plus inline prompts on courses with unorganized rollup marks.
  - Added **Drag-and-Drop** organization in both Extension and Companion Marks tables (including top-level ungrouping dropzones) and persisted group collapse state across re-renders (`bbs_collapsed_mark_groups`).
- **Automatic Unattainable Target GPA Reconciliation (`src/core/targetGpa.ts`, `src/popup/marksViewController.ts`, `src/mobile/app/10b-mark-groups-modal.js`):**
  - Automatically checks saved Term SGPA and Cumulative CGPA targets whenever marks update or the Extension/Companion opens; when a target becomes unattainable, clamps it to the highest obtainable GPA and displays a notification modal explaining the previous and new target GPAs.

### Fixed & Updated

- **Unified Dynamic Modal Styling & Overflow Guards (`src/popup/styles/`, `src/mobile/styles/`, `src/popup/modules/debugStick.ts`):**
  - Standardized Mark Groups, Target Adjusted, and Debug Stick overlays on `.modal-backdrop` / `.modal-dialog` / `.modal-card` / `.modal-footer` markup and enforced strict multi-line wrapping and overflow containment across deadline action bars and Marks columns.
- **Bilingual Language Switch, Companion Alerts & Built-In Parser Confirmation (`src/popup/modules/language.ts`, `src/engine/hybridExtractor.ts`, `src/engine/aiExtractor.ts`):**
  - Fixed English/Arabic toggle persistence and localized icon retention across views, refined Companion notification/alert handling, kept AI confirmation additive (`confirmDeadlinesWithAi`) on top of built-in offline parser details, and removed Cloudflare Clairic hooks so Blackboarder stays offline-first with optional BYO AI keys.

---

## [1.8.50] - 2026-11-26

### Added

- **Locked Operator Console (`/admin/`), Targeted Global Announcements & Remote Hotfix Config:**
  - Added client announcement filtering, bilingual EN/AR banner rendering, HTTPS action validation, remote hotfix kill-switch checks, and optional ECDSA P-256 signature verification (`src/core/adminBroadcasts.ts`, `src/utils/adminSync.ts`, `src/popup/modules/adminBanners.ts`, `src/popup/styles/16-admin-banners.css`).
  - Integrated periodic admin announcement polling & OS notification delivery in `src/background/serviceWorker.ts`, background exam refresh kill-switch & URL overrides in `src/background/examRefresh.ts`, and auto-scan host kill-switch enforcement in `src/content/scraper.ts`.
  - Added matching companion banner display, Web Push `admin_broadcast` handling, and hardened multi-factor `/admin/` backend authentication.
- **Browser Sidebar Mode Toggle (`src/utils/sidePanel.ts`, `src/popup/index.html`, `src/popup/modules/settingsView.ts`, `src/background/serviceWorker.ts`):**
  - Added **Open in Side Panel** inside Settings > General > Appearance & Help whenever the browser supports `chrome.sidePanel.setPanelBehavior` (automatically hidden on unsupported browsers). Switches toolbar icon clicks between popup and pinned sidebar seamlessly and opens the sidebar immediately when enabled from the popup.

---

## [1.8.49] - 2026-11-26

### Added

- **First-Scan Course & API Calibration Wizard (`src/core/calibrationWizard.ts`, `src/popup/modules/calibrationModal.ts`, `src/popup/styles/15-calibration.css`, `src/scan/syllabusScanner.ts`, `src/popup/index.html`):**
  - Automatically scans enrolled courses and inline/attached syllabi on a student's first Blackboard scan (`allowLocalFallback: true` fallback to `analyzeCourseDocument` without requiring an API key) and opens an editable review wizard (**Courses > Calibrate**) to confirm course names, codes, credit hours, weekly class schedules, rooms, quiz/assignment/exam counts, and "best N of M" drop rules.
  - Embeds step-by-step optional API key setup instructions (IFM K2 Horizon, OpenRouter, custom OpenAI-compatible) with live **Test & Save** and **Re-Scan Syllabi**.
- **Full Arabic (`العربية`) RTL UI & Auto-Updating Bilingual Task Mirrors (`src/core/i18n.ts`, `src/core/arabicTranslator.ts`, `src/engine/aiTranslator.ts`, `src/popup/modules/language.ts`, `src/core/deadlineSummary.ts`, `src/core/taskActionsHtml.ts`, `src/popup/styles/14-summary-actions.css`, `src/mobile/styles/12-summary-actions.css`):**
  - Added **App Language** (`English` / `العربية`) selector under Settings > General in both Extension and Mobile Companion, updating UI labels and RTL/LTR direction dynamically while preserving cross-app layout parity.
  - Generates synchronized Arabic task mirrors (`task.ar`) on extraction, import, manual entry, and professor follow-up updates based on content signatures (`computeTaskTranslationSig`), with optional background AI batch refinement.
- **Cross-Device Shared Preferences Sync (`src/core/sharedPreferences.ts`, `src/utils/syncMerge.ts`, `src/utils/storage/settingsStorage.ts`, `src/utils/firebaseSync.ts`, `src/utils/vaultCrypto.ts`, `src/utils/backupRestore.ts`, `src/worker/`, `src/mobile/`):**
  - Synchronizes shared Extension & Companion settings (`language`, `theme`, `showClassesInCalendar`, `showPaymentsInCalendar`, `calendarFeedShow`, `reminderHoursBefore`, `classReminderMinutes`) encrypted inside the AES-256-GCM vault with timestamp resolution (`pickNewerSharedPreferences`), keeping device-local AI keys and auto-scan toggles separate.

### Updated

- **Landing Page, SEO Pages & Project Documentation (`mobile-web/index.html`, `mobile-web/landing-motion.js`, `mobile-web/llms.txt`, `scripts/seoPages.mjs`, `README.md`, `export/extension/README.md`, `AGENTS.md`, `docs/*.md`):**
  - Updated all feature guides, settings tables, and marketing/university pages for Calibration Wizard, Arabic UI/mirrors, Hide/Restore toggles, and shared settings sync, and updated store guidance to accurately distinguish live **Chrome Web Store** support across Chromium browsers (including desktop Edge), `v1.8.34` on **Microsoft Edge Add-ons**, and GitHub Release ZIP loading while **Firefox Add-ons** publishing is pending.

---

## [1.8.48] - 2026-11-26

### Added

- **Manual Hide / Restore Toggle on Deadlines (`src/core/taskActionsHtml.ts`, `src/popup/modules/taskActions.ts`, `src/mobile/app/08-task-cards-reading.js`, `src/mobile/app/14-modals-actions.js`):**
  - Added a one-click **Hide** (`eye-off`) toggle button alongside card actions across Deadlines cards, Calendar Day Drawer cards, Reading Sheet, and the Mobile Companion, moving any selected deadline into `Hidden (N)` with an instant **Undo** toast and restoring back via **Restore** (`visibilityLocked: 'hidden' | 'active'`).
  - Added `data-id` attributes to Calendar Day Drawer `.day-summary-card` elements (`src/popup/modules/dayDrawer.ts`) so the Debug Stick displays full `taskDiagnostics` and `rulebookTrace` there too.

### Fixed

- **Prevent Range Extensions from Merging into Completed Assignment 1 & Fix Best-N-of-M Makeup Quota (`src/core/syllabusWeights.ts`, `src/utils/taskMerge.ts`, `src/core/makeupFilter.ts`):**
  - Fixed `extractAssessmentNumber()` and `areTasksDuplicates()` so multi-item extension announcements like `"Assignments 1-3 (Extended Deadline)"` no longer parse as `#1` and silently collapse into completed `"Assignment 1"`; they now survive cleanly as dedicated cards routed to `Hidden (N)` when items 1–3 are completed.
  - Updated `isBonusText()` so `"optional"` inside makeup quiz announcements isn't mislabeled Bonus Credit unless explicit bonus/extra-credit wording appears, updated `isMakeupSupersededByCompletedOriginal()` to evaluate best-N-of-M `comp.count` quotas cleanly, and excluded hidden/review/extension entries when scanning regular same-kind items.

---

## [1.8.47] - 2026-11-26

### Fixed

- **Fix Banner Room Repair Ping-Pong & Dedup Matching Symmetry (`src/utils/taskRepair.ts`, `src/core/courseSchedule.ts`, `src/core/examSchedule.ts`, `src/core/makeupFilter.ts`):**
  - Preserved Banner hall suffixes like `-STU008` in `extractRoomFromText()` and prevented `repairTaskWeightsAndRooms()` from re-parsing synthetic `Room:` / `Date:` Banner strings on `banner_exam_*` or `CRN:`-stamped tasks (unless a `[Professor Update]:` note is present), stopping back-to-back scans from repeatedly modifying `room` and reporting `"Updated 1 exam"`.
  - Updated `sameCourseForExam()` and `mergeExamScheduleTasks()` to match `resolveCourseInfo()` names first (like `compareTaskCourses`), honor `resolveSingletonSyllabusKey()` / bare `"Exam"` matches within 14 days, and guard completed unannounced gradebook items with empty due dates from swallowing upcoming Banner finals.
  - Updated `areTasksIncompatibleForDedup()` to keep distinct official `banner_exam_*` sittings on separate dates (`> 24h` apart, such as two unnumbered Midterms in the same course) and protect upcoming Banner exams against completed gradebook entries even when `dueDate` is empty.

---

## [1.8.46] - 2026-11-26

### Fixed

- **Prevent Restored Banner Final Exams from Being Re-Merged & Re-Tombstoned (`src/core/makeupFilter.ts`, `src/utils/taskMerge.ts`, `src/core/examSchedule.ts`, `src/utils/tombstones.ts`, `src/utils/storage/tasksStorage.ts`, `src/content/scraper.ts`, `src/background/serviceWorker.ts`, `src/popup/modules/syncController.ts`, `src/utils/syncMerge.ts`):**
  - Added `areTasksIncompatibleForDedup()` and `isBannerExamTask()` so `deduplicateTaskList()` never collapses an active official Banner exam (`banner_exam_*`) into a `dismissed`, `hidden`, `review_session`, `makeup`, or non-exam (`project`/`assignment`) sibling or a past completed item from another week, stopping `saveTasksMergingLatest` from immediately re-tombstoning freshly restored exams on every scan.
  - Exempted `banner_exam_*` rows from `isUneditedExtraPastSyllabusQuota` (`B5.3.1`) and restored `status: 'pending'` / active visibility if an exact `banner_exam_*` match was previously `dismissed` or `hidden`.
  - Added `pruneSupersededTombstones()` across `saveTasksMergingLatest`, `mergeForCloudWrite`, `pullTasksFromFirebaseToLocal`, and `pullTasksFromFirebaseIfNewer` so restoring an exam permanently erases its older tombstone instead of re-syncing it back from Firebase.
  - Awaited `getUserCourses()` inside `runExamScheduleScan()` before matching exam rows and updated `#bbs-floating-badge` pending count to exclude `visibility === 'hidden'` items.

---

## [1.8.45] - 2026-11-26

### Fixed

- **JSON Backup Restore Protection (`src/utils/backupRestore.ts`, `src/mobile/app/16-pairing-cloud-sync.js`, `src/popup/modules/syncController.ts`, `src/background/serviceWorker.ts`):**
  - Refreshed restored task `updatedAt` timestamps in `applyBackupAuthoritatively()` and stripped self-contradictory tombstones for IDs present in the backup so newer post-backup tombstones or cloud snapshots can never immediately delete restored tasks (such as an imported Final Exam) or re-inject old makeups.
  - Applied `saveUserCourses`, `setStorageTombstones`, and `setLocalBackupEpoch` before evaluating Rulebook visibility and saving tasks, and cleared stale `bbs_last_scan_checkpoint` and `bbs_exam_schedule_read` caches on restore.
  - Added `isLocalBackupEpochNewer()` guards in popup and service worker Firebase pulls plus `backupEpoch` preservation and conflict guards in mobile `pushStateToCloud()` (`16-pairing-cloud-sync.js`), preventing an active phone companion or background pull from stripping `backupEpoch` or overwriting a freshly restored backup.
  - Loaded `getUserCourses()` inside background `pullTasksFromFirebaseToLocal()` before running `deduplicateTaskList` so background Firebase sync never drops `visibility: 'hidden'` due to empty course/syllabus state in a cold-woken service worker.
- **Makeup & Extended Assignment Recognition (`src/core/makeupFilter.ts`, `src/core/syllabusWeights.ts`, `src/rulebook/b5-applicability.ts`):**
  - Expanded `MAKEUP_SIGNAL_RE` and `resolveMakeupTarget()` to recognize `"Makeup Assignment"` / `"Make-up Homework"` and reversed-order titles like `"Midterm Make-up"` or `"Quiz 1 Makeup"`.
  - Extended `extractAssessmentNumber()` (`Assign`/`Exp`) and `isCompletedExtensionOrRangeTask()` so range catch-up announcements (`Assignments 1-3 (Extended Deadline)`) still transition to `Hidden` when all required homeworks in that syllabus quota are completed and none in the range remain pending.

---

## [1.8.44] - 2026-11-25

### Fixed

- **Rulebook Visibility Persistence, Real-Time Re-Evaluation & Edge Cases (`src/rulebook/`, `src/popup/`, `src/utils/taskMerge.ts`, `src/core/makeupFilter.ts`, `src/mobile/`):**
  - Bumped `updatedAt` monotonically in `evaluateTaskList()` and `applyGradeAllocationRules()` whenever Rulebook Branch `B5` or `B6` updates `visibility`, `hiddenReason`, `weight`, or `ignoreMark`, and added `visibility`, `hiddenReason`, `hiddenReasonLabel`, and `visibilityLocked` to `OPTIONAL_FIELDS` in `mergeCloudTasks` (`src/utils/taskMerge.ts`) and `src/mobile/app/05-sync-fetch.js` so equal-timestamp or older cloud copies never revert auto-hidden deadlines back to active.
  - Awaited `getUserCourses()` in `popup.ts` and `pullTasksFromFirebaseIfNewer` (`syncController.ts`) before running Rulebook deduplication, updated startup/sync signatures to detect visibility & grade-allocation transitions even when array length is unchanged, and re-evaluated `evaluateTaskList()` immediately on task completion/edit/course-recalc across both Extension and Mobile Companion so checking off a Midterm, Quiz, or Assignment moves superseded makeups and completed range extensions straight into `Hidden`.
  - Extended `isMakeupSupersededByCompletedOriginal()` to recognize `"1st Exam"` / `"Exam 1"` midterms and unnumbered `"Makeup Quiz"` deadlines when prior quizzes up to that date are completed, and allowed multi-item extension range matching (`Assignments 1-3`) across matching syllabus components.
- **Exam Schedule Matching & Deleted Exam Recovery (`src/core/examSchedule.ts`, `src/content/scraper.ts`, `src/background/examRefresh.ts`, `src/popup/`):**
  - Prevented `mergeExamScheduleTasks` fuzzy fallback matching from claiming `hidden`, `dismissed`, makeup, practice, or exam-review tasks when pairing official Banner exams.
  - Interactive Exam Schedule page scans (`StudentExamPage`) and **Full Re-scan** (`refreshExamSchedule(true)`) now automatically clear tombstones and restore deleted **upcoming** official Banner exams (e.g., an accidentally deleted Final Exam) while keeping past deleted exams suppressed and reporting accurate schedule scan counts.
  - Added **Recover Deleted Deadlines & Re-scan** inside Settings > Scanning (`#btn-restore-deleted-rescan`) so any accidentally deleted announcement or assessment can also be recovered in one click.

---

## [1.8.43] - 2026-11-25

### Added

- **Unified Rulebook Engine (`src/rulebook/`) & Hidden ("Not For Me") Deadlines (`Option A`):**
  - Introduced the compiled TypeScript Rulebook (`src/rulebook/types.ts`, `b5-applicability.ts`, `b6-allocation.ts`, `index.ts`) with zero runtime DSL overhead and lazy `explainTaskDecision()` `rulebookTrace` reporting inside the Debug Stick X-Ray inspector.
  - Instead of permanently deleting superseded makeup exams, completed multi-item range extensions (e.g. `Assignments 1-3 (Extended Deadline)`), extra items past a completed syllabus quota, or dated post-exam review/paper-viewing sessions, Rulebook Branch `B5` now routes them to `visibility: 'hidden'` with a human-readable `hiddenReasonLabel`, while Branch `B6` strips their grade weight (`ignoreMark: true`) so they never appear on Calendar, active Deadlines, Overdue badges, Notifications, `/feed.ics`, Marks, GPA, Syllabus Progress, or Target GPA.
  - Added a **`Hidden (N)`** filter chip alongside `Pending`, `All`, and `Completed` in both the Chrome Extension and Mobile Companion Deadlines tabs, with 1-click **Share** (for forwarding times/rooms when friends ask), **Restore** (`visibilityLocked: 'active'`), and permanent **Delete**.

### Fixed

  - Split `gh release create` and asset uploads in `release.yml` with exponential retry loops so transient `uploads.github.com` drops on `BlackboarderWidget.exe` or `.zip` uploads never fail the Release job.
  - Updated `pushReminderFor` in `04-web-push.js` to skip `visibility === 'hidden'` and `status === 'dismissed'` tasks, isolated per-user push tick errors so one corrupted user record never crashes the entire tick, and added transient 429/5xx HTTP retries across `push-cron/worker.js`, `push-reminders.yml`, and `publish-stores.mjs`.
  - Enabled `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24` across workflows to silence Node 20 runner deprecation warnings.

---

## [1.8.42] - 2026-11-25

### Fixed

- **Completed Range-Extension Suppression & Unallocated Due-Date Protection (`src/core/makeupFilter.ts`, `src/core/targetGpa.ts`, `src/popup/modules/debugStick.ts`):**
  - Added `extractReferencedAssessmentNumbers` and `isCompletedExtensionOrRangeTask` to detect multi-item extension and missed-work announcements (such as `Assignments 1-3 (Extended Deadline)` / `"This is your chance to do a missed assignment"`), suppressing and tombstoning them automatically whenever all referenced assessments (`1`, `2`, `3`) are already completed or graded in the same course.
  - Added `stripAlreadyAllocatedWeights` so any kept catch-up/extension reminder (e.g. when one of the referenced items is still incomplete) or extra unnumbered reminder in a fully allocated syllabus component has its duplicate grade weight stripped (`weight: undefined`, `ignoreMark: true`) and is excluded from Target GPA, Syllabus Progress, and Marks calculations.

---

## [1.8.41] - 2026-11-25

### Added & Fixed

- **Permanent Makeup Purge & Tombstoning (`src/core/makeupFilter.ts`, `src/utils/taskMerge.ts`, `src/popup/popup.ts`, `src/mobile/app/05-sync-fetch.js`):**
  - Fixed a number-extraction edge case where concatenating `title` and `weightDisplay` (`makeup exam` + `25% (Midterm Exam)`) parsed `25` as an exam sequence number and prevented matching completed `Midterm 1` / `Midterm Exam` records.
  - Normalized course matching across Roman numerals (`Physics I` vs `Physics 1`), section-suffixed course codes (`1430115_01`), and syllabus `courseId` mappings, and added syllabus component completion checks so makeup tasks are suppressed whenever the target component is already completed.
  - Recorded deletion tombstones whenever redundant makeup or duplicate tasks are purged on startup, scan, or cloud merge so neither local storage nor Firebase Vault can resurrect previously stored items.
- **Bonus Assessment Auto-Detection, Manual Bonus Deduplication & Completed Syllabus Quotas (`src/core/makeupFilter.ts`, `src/utils/taskMerge.ts`, `src/engine/localExtractor.ts`, `src/engine/aiExtractor.ts`, `src/utils/streamParser.ts`):**
  - Scanners now detect explicit bonus / extra-credit wording (English and Arabic) and stamp `isBonus: true` automatically.
  - Manually added bonus items (such as a hand-entered `Bonus Quiz`) now deduplicate cleanly with scanned assessments of the same type in the same course when scanned without a bonus label, preserving `isBonus: true` and manual settings.
  - Auto-extracted, unedited non-bonus items whose syllabus component quota (`count` / `outOf`) is already 100% completed or graded are automatically suppressed so extra phantom quizzes or labs never appear once all required syllabus items are finished.
- **Side-by-Side Unpacked Test Build (`dist-dev/`) & Interactive `Debug Stick` X-Ray Inspector (`scripts/build.js`, `src/popup/modules/debugStick.ts`, `src/popup/styles/15-debug-stick.css`):**
  - `npm run build` now emits `dist-dev/` (`Blackboarder [DEV]`), allowing side-by-side unpacked installation alongside the Chrome Web Store build with zero extension ID collision.
  - Added an interactive `Debug Stick` inspector (enabled by default in `dist-dev/`, or unlocked in any build via `Alt+Shift+D` or 5 clicks on `#ext-version-badge`) that highlights hovered UI elements and generates a one-click, secret-redacted JSON X-Ray report of the clicked DOM element, raw `DeadlineTask`, syllabus component quota counts, engine flags, and all sibling tasks in that course.

---

## [1.8.40] - 2026-11-25

### Fixed

- **Final Examination Classification & Coverage List Protection (`src/engine/localExtractor.ts`, `src/engine/hybridExtractor.ts`, `src/utils/taskMerge.ts`):**
  - Recognized `Final Examination`, `Midterm Examination`, `Laboratory Final Examination`, and `Make-up Examination` directly as exams instead of falling through to `lab`, preventing exam announcements from matching or overwriting completed/graded lab reports (such as gradebook `Lab. Report` rows) via bare-title substring merges.
  - Skipped numbered/bulleted experiment and topic lists under `Coverage` / `will cover all laboratory experiments listed below` headers so covered past experiments are never re-created as new lab deadlines.
- **Completed-Exam Makeup Suppression (`src/core/makeupFilter.ts`, `src/engine/hybridExtractor.ts`, `src/utils/taskMerge.ts`):**
  - Automatically suppresses auto-extracted, unedited makeup exams/quizzes (e.g. `makeup exam for those who missed the midterm`) whenever the student already completed, submitted, or received a grade on the corresponding original exam in the same course, while preserving makeup deadlines for students who have not completed the original exam or manually added/edited the makeup item.
- **Time Range Parsing, Summary Topics Cleanup & Dark Mode Polish (`src/engine/localDateTime.ts`, `src/core/deadlineSummary.ts`, `src/popup/styles/04-cards.css`):**
  - Extended time range parsing to handle `5:00 to 6:00 PM` (without a leading `from`) so start times inherit `PM` cleanly instead of parsing as `05:00 AM`.
  - Added strict word boundaries and administrative phrase guards in `extractTopicsFromSegments` so words like `Coverage` or `section Instructor` never produce truncated fragments in the `Topics` summary row, and fixed `.high-priority-tag` contrast in dark mode.

---

## [1.8.39] - 2026-11-25

### Added & Improved

- **Strict Singleton & Syllabus-Category Deduplication (`src/core/syllabusWeights.ts`, `src/utils/taskMerge.ts`, `src/engine/hybridExtractor.ts`, `src/scan/scanPipeline.ts`):**
  - Added `resolveSingletonSyllabusKey` to enforce at most 1 deliverable per singleton syllabus category within a course (such as `Final Exam`, `Midterm Exam`, `Course Project`, or any custom syllabus component with `count === 1` or `outOf === 1`). When a scan discovers a generically titled deliverable (such as `Exam`) categorized under `Final Exam`, it merges cleanly into the existing `Final Exam` rather than creating a duplicate card, while multi-item components (`Quiz 1` vs `Quiz 2`, numbered `Midterm 1` vs `Midterm 2`, and `Practice` tests) remain distinct.
- **Uniform Structured Deadline Summary & Collapsible `Professor Notes` Dropdown (`src/core/deadlineSummary.ts`, `src/engine/aiExtractor.ts`):**
  - Standardized all deadlines across every course onto a consistent ordered Summary grid (`When`, `Room`, `Weight`, `Topics`, `Rules`, plus optional `Score` and concise `Summary` overview), extracted deterministically from chronological professor announcements and enriched optionally by AI when configured.
  - Moved full chronological announcement posts and follow-up updates into a collapsed **`Professor Notes`** dropdown (`<details class="prof-notes-dropdown">`) with update badges and one-click Copy / Full View actions.
- **Unified Deadline Action Buttons Across Extension & Companion (`src/core/taskActionsHtml.ts`, `src/popup/modules/taskActions.ts`, `src/popup/modules/`, `src/mobile/app/`):**
  - Standardized every deadline card, Day Drawer card, Reading Sheet, Reading Pane, and Selected Day row across both Chrome Extension and Mobile Companion to share identical equal-height button sizing, order, and semantics (`[Mark Done / Pending]`, `[Edit]`, `[Share]`, `[Calendar]`, `[Delete]` with 5-second Undo toast support).
- **`Doctor Update` -> `Professor Update` Terminology:**
  - Updated multi-announcement note tags (`[Professor Update]:`), UI labels (`Professor Notes`), and AI prompts to use consistent academic terminology while retaining full backward compatibility for legacy `[Doctor Update]:` history already stored in user vaults.

---

## [1.8.38] - 2026-11-24

### Improved

- **Primary No-AI Extraction Engine & Optional AI Confirmation (`src/engine/localExtractor.ts`, `src/engine/localDateTime.ts`, `src/engine/hybridExtractor.ts`, `src/engine/aiExtractor.ts`):**
  - Solidified the offline built-in parser as the primary extraction engine: added multi-line block pairing (so separate `Date:`, `Time:`, and `Room:` lines resolve together), ordinal assessment normalization (`2nd quiz` -> `Quiz 2`, `الكويز الثاني`), Arabic-Indic / Eastern Arabic digit normalization (`normalizeDigits`), dot time separators (`10.30 a.m.`), Arabic time indicators (`ظهراً`, `عصراً`, `ص`, `م`), cross-noon range inference (`11:00 - 12:30 pm`, `من 1 إلى 2 مساءً`), explicit time-change/reschedule target extraction (`moved from 10:00 AM to 2:00 PM` no longer picks the old time), and deterministic extraction confidence scoring.
  - Upgraded the optional AI provider layer in `extractDeadlinesHybridDetailed` with `confirmDeadlinesWithAi`: clean, high-confidence local extractions stand on their own without spending tokens, while ambiguous local extractions (low confidence, tentative/rescheduled phrasing, or missing cued room/time) are verified by the configured AI model with safe automatic fallback to the local parser on any error.
- **Classroom / Room & Sequential Multi-Announcement Reconciliation (`src/core/announcementReconcile.ts`, `src/core/courseSchedule.ts`, `src/utils/taskRepair.ts`, `src/utils/taskMerge.ts`, `src/scan/scanPipeline.ts`, `src/scan/blackboardApi.ts`):**
  - Rewrote `extractRoomFromText` with global `.matchAll()` scanning and relocation/negation awareness (`moved from A8-103 to A8-204`, `Lab 2 exam ... Room 205`, `قاعة الامتحان: بالقاعة A12-007`, `Building M9, Room 104`, `held in MB-102`, `EB2-104`, `M9-G05`, Arabic-Indic digits).
  - Added sequential multi-announcement reconciliation (`extractAnnouncementFieldDelta`, `applyAnnouncementDeltaToTask`, `resolveLatestFieldsFromNotes`, `announcementPostedAt`): every announcement about an existing deadline appends to professor notes chronologically (`[Doctor Update]:`) and checks each field (`date`, `time`, `room`, `weight`) independently so unmentioned or matching values stay intact while updated rooms, timings, or postponed dates update in place without losing previously announced times/rooms. `repairTaskWeightsAndRooms` and `mergeDuplicatePair` evaluate `[Doctor Update]:` segments oldest-to-newest so initial segments never revert later updates.
  - Extended `stripHtmlToText` to decode `&ndash;`/`&mdash;`/`&rsquo;`/`&rdquo;` entities and `runScanPipeline` to re-extract edited Blackboard announcements.
- **Extension Performance, UX & Landing Polish (`src/popup/`, `src/content/`, `mobile-web/`):**
  - Memoized popup DOM lookups (`state.ts`) and GPA trajectory plans (`dayDrawer.ts`, `tasksView.ts`), pre-bucketed calendar weekday class lookups with delegated cell click/keyboard handlers (`calendarView.ts`), added `requestAnimationFrame` search debouncing + `/` focus and `Escape` clear shortcuts + `content-visibility: auto` on `.task-card`, and added `WeakMap` stream-item and course-ID caching in `activityFilter.ts` and `courseColorPainter.ts`.
  - Restored linear inline university links in the landing hero (`mobile-web/index.html`) and unified underlined links and footer links across `index.html`, `subpage.css`, and `legal.css` with a scale-free left-to-right sliding underline animation.

---

## [1.8.37] - 2026-11-22

### Fixed

- **Authoritative "Use Existing Key" & JSON Backup Restore (`src/utils/backupRestore.ts`, `src/utils/firebaseSync.ts`, `src/popup/modules/settingsSync.ts`, `src/popup/modules/syncController.ts`, `src/background/serviceWorker.ts`, `src/mobile/app/`):**
  - Connecting an existing Sync Key via **Settings > Sync > Use Existing** now cancels any pending sync timers, reads Firebase's raw cloud vault first (`skipLocalMerge`), unconditionally replaces all local tasks, courses, quick links, payments, semesters, tombstones, and profile with Firebase's data (regardless of local timestamps), switches the active Sync Key last, and **never** pushes stale local data back up to Firebase.
  - Restoring a JSON backup now completely replaces all local stores without merging prior local tasks/tombstones, stamps fresh collection timestamps and a `backupEpoch`, and directly overwrites the Firebase vault under the active Sync Key (`overwriteCloudVault`) without pulling or merging old cloud items back in. Other devices and the Companion Web App adopt any newer `backupEpoch` cleanly instead of resurrecting pre-restore tasks.
  - Companion Web App pairing now resets all local stores (including semesters, profile, payments, and backup epoch) whenever switching to any new Sync Key (including from an unpaired state).
- **Future-Proof Chronological Marks Sorting (`src/utils/marks.ts`, `src/utils/gradebook.ts`, `src/scan/scanPipeline.ts`, `src/utils/taskMerge.ts`, `src/utils/cloudSanitize.ts`):**
  - Removed the `t.updatedAt` fallback from `completedAt` in `buildMarksSummary` so re-syncing, editing, or repairing an undated completed task can never promote it to the top of Marks.
  - Extracted Blackboard's immutable `columnCreated` timestamp and `columnPosition` display index from `/gradebook/columns`, preserved `columnDueDate`/`columnCreated`/`columnPosition`/`completedAt`/`gradedAt` across `deduplicateTaskList` and cloud sanitization, restricted number tie-breaking to matching assessment families (`Quiz 4 > Quiz 3`), and added Blackboard internal column PK sequence tie-breaking (`_1928185_1 > _1916865_1`).

---

## [1.8.36] - 2026-11-21

### Added

- **Connect Existing Sync Key (`src/popup/index.html`, `src/popup/modules/settingsSync.ts`):** Added a **Use Existing** button and input panel right under **Settings > Sync > Personal Sync Key** so students switching to the Chrome Web Store build (or a new browser) can paste their `BBS-...` Sync Key or full pairing link and immediately pull their cloud vault without overwriting it.
- **Complete Backup Export & Restore (`src/popup/modules/settingsSync.ts`):** `Export JSON` and `Restore JSON` now include `payments`, `semesters` (archived terms/CGPA), `tombstones`, and `extraSites` alongside `tasks`, `courses`, `quickLinks`, `profile`, and `settings`.

---

## [1.8.35] - 2026-11-21

### Added

- **Chrome Web Store Launch & Zero-Data-Loss Migration (`src/popup/index.html`, `src/popup/modules/settingsUpdates.ts`, `mobile-web/index.html`, `mobile-web/landing-motion.js`):** Updated Desktop landing page install steps, Hero CTA, and FAQ to link directly to Blackboarder on the Chrome Web Store (`kciflchaejgedgjookkmnkgjhbhhabjb`) with store-managed automatic updates, and added an interactive **Chrome Web Store Migration** banner and card on legacy unpacked installs so existing users can export a JSON backup / Sync Key, switch to the store version, and restore without losing data.
- **Contact, Feedback, Privacy Policy & Terms Links Across All Surfaces (`src/popup/index.html`, `src/popup/modules/settingsUpdates.ts`, `mobile-web/companion/index.html`, `mobile-web/index.html`):** Added **05 // Contact & Feedback** (`#contact`) to the landing page and direct **Send Feedback / Report Issue**, **Privacy Policy**, and **Terms of Service** links inside **Settings > Updates** across both the browser extension and the phone Companion Web App.

---

## [1.8.34] - 2026-11-21

### Added

- **AI-Gated Automatic Blackboard Syllabus Discovery & Review (`src/scan/syllabusScanner.ts`, `src/popup/modules/courseImporter.ts`, `src/popup/modules/coursesView.ts`, `src/popup/modules/scanBanner.ts`, `src/popup/index.html`):** On the first successful Blackboard scan when an AI API key is configured (or manually anytime from **Courses > Scan Syllabi**), Blackboarder inspects enrolled course contents and attachments for syllabus files and inline outline documents (`syllabus`, `course outline`, `specification`, Arabic equivalents), extracts their text (PDF via `pdfjs`, Word `.docx`, text, HTML), parses weights/schedules through AI, and opens the shared confirmation review modal (`#modal-course-import`) before saving anything into existing courses. Crawling is strictly disabled unless an AI API key is present.
- **Built-In Syllabus Extractor Upgrades (`src/core/courseDocument.ts`):** Improved non-AI local extraction to match AI handling across comma/semicolon inline weight lists (`Midterm 30%, Quizzes 20%, Final 50%`), points-based grading tables with explicit `Total` normalization, tabular assessment rows with prose notes in separate columns, expanded assessment headers, `0-60` credit hour ranges (including `Module Credits` / `CATS` and `0`-credit workshops), alphanumeric/term-suffixed course codes (`RES691_SEP26`), and title-only modules.

### Improved & Fixed

- **Linear 3-Step First-Time Walkthrough (`src/popup/index.html`, `src/popup/modules/settingsWalkthrough.ts`):** Streamlined onboarding into three sequential steps (1. University & Postgraduate -> 2. AI Key & Phone Sync -> 3. Scan Blackboard) with completed-step progress indicators and a one-click jump to **Settings > Scanning** for optional AI setup.
- **Enrolled Course Name Preservation (`src/core/courseHelper.ts`):** Fixed `parseCourseDetails()` so subject prefixes with spaces (such as `RES691 Qualitative Research Methods and Paradigms`) no longer strip the first course title word when extracting clean names.

---

## [1.8.33] - 2026-11-21

### Fixed

- **Enrolled Course Auto-Registration Beyond UOS 7-Digit Codes (`src/core/blackboardColors.ts`, `src/scan/blackboardApi.ts`, `src/content/courseColorPainter.ts`, `src/utils/storage/coursesStorage.ts`, `src/content/activityFilter.ts`):** `parseMemberships()` now extracts alphanumeric subject codes (such as `RES691` from `RES691_SEP26` and `DTC001`) alongside 7-digit UOS catalogue numbers, `discoveredCoursesWithColors()` and `autoRegisterDiscoveredCourses()` keep all real enrolled Blackboard memberships (even without an undergraduate catalogue number) so every enrolled course registers instead of stopping at `1 Course`, `isOrientationOrSandboxCourse()` filters `Library Essentials` guides, and `activityCourseLabel()` strips external-ID prefixes (`RES691_SEP26 - ...`) so courses do not create duplicate stream filter chips.

### Added

- **Flexible Postgraduate & Non-Credit Hour Weighting (`src/utils/gpa.ts`, `src/core/userCourses.ts`, `src/core/semesters.ts`, `src/core/targetGpa.ts`, `src/core/courseDocument.ts`, `src/core/courseImportView.ts`, `src/popup/index.html`, `mobile-web/companion/index.html`, `src/popup/modules/coursesView.ts`, `src/mobile/app/11-courses-editor.js`):** Supported `0` to `60` credit hours (`0.5` steps) across Course Editor, syllabus import, GPA/CGPA, and Target Grade calculations, preserving explicit `0`-credit non-GPA courses (e.g. Doctoral Training Centre or workshops) instead of silently defaulting them to `3` credit hours.

---

## [1.8.32] - 2026-11-21

### Fixed

- **Extension Release ZIP URL & Missing Manifest Prevention (`src/utils/updateChecker.ts`, `updater/blackboarder-updater.ps1`):** Switched `GITHUB_ZIP_URL` from GitHub's source repository archive (`archive/refs/heads/main.zip`, where `manifest.json` sits inside `dist/`) to the packaged release asset (`releases/latest/download/blackboarder-extension.zip`) so downloading/extracting the extension ZIP always puts `manifest.json` at the folder root, and hardened `Remove-StaleExtensionFiles` to never run without `manifest.json` present.
- **Windows Auto-Update Host Registration & Error Visibility (`updater/blackboarder-updater.ps1`, `src/background/autoUpdate.ts`, `src/utils/updateBanner.ts`, `mobile-web/index.html`, `mobile-web/landing-motion.js`, `docs/INSTALL_EXTENSION.md`):** Resolved canonical NTFS segment casing when computing unpacked extension IDs, added Chrome Beta/Dev/Vivaldi/Opera registry and profile lookup, surfaced helper update failures directly instead of falling back to ZIP download prompts, and made Step 03 explicit about running `update.bat` / `update.sh` once for unattended updates.

---

## [1.8.31] - 2026-11-21

### Added


---

## [1.8.30] - 2026-11-21

### Added

- **British University in Dubai (`buid`) Preset (`src/core/universities.ts`, `public/manifest.json`, `scripts/build.js`, `src/utils/blackboardSites.ts`):** Added built-in support for BUiD (`blackboard.buid.ac.ae`, `*.buid.ac.ae`) across manifest permissions, dark mode, page/HTTP scanning, Safari Userscript matching, and GPA mapping.

### Fixed

- **"Other university" (`other`) Session Detection & University of Sharjah Login Fallback (`src/background/httpScanner.ts`, `src/background/scanOrchestrator.ts`, `src/popup/modules/scanBanner.ts`, `src/popup/modules/settingsWalkthrough.ts`, `src/popup/modules/dayDrawer.ts`, `src/popup/universitySettings.ts`):** Fixed `resolveBlackboardOrigin()` and UI **Open Blackboard** actions so choosing "Other university" never falls back to `elearning.sharjah.ac.ae` or triggers UOS session-expired errors. Scanning now infers the active/open Blackboard tab origin (including direct `activeTab` injection for custom LMS domains), opens custom Blackboard URL settings when none is configured yet, clears stale session warnings on university switches, and records unknown hosts as `'other'` rather than `'uos'`.

---

## [1.8.29] - 2026-11-21

### Changed

- **Instant View & Modal Switching (`src/popup/styles/05-modals-weights.css`, `src/mobile/styles/01-header-layout.css`, `src/mobile/styles/06-drawers-modals.css`):** Removed `panelFadeIn`, `sectionFadeIn`, `modalFadeIn`, and `modalIn` entry animations so switched sections and opened modals render on the exact same frame as the button `.active` highlight with zero delay.

---

## [1.8.28] - 2026-11-21

### Changed

- **Add Custom Deadline Modal in Extension (`src/popup/index.html`, `src/popup/modules/navigation.ts`, `src/popup/modules/overlayController.ts`, `src/popup/popupDraft.ts`):** Converted `#view-add` into a floating `#modal-add-task` dialog matching Companion PWA, opening over the currently active tab (Calendar, Deadlines, Marks, Courses, Payments, or Settings), keeping `#btn-add-modal` highlighted while open, supporting Escape/backdrop dismissal, and preserving typed draft fields plus underlying tab state across popup closes.

### Fixed

- **Unpaid Fees Banner Width & Wrapping (`src/popup/styles/12-payments.css`, `src/mobile/styles/11-payments.css`):** Aligned `#deadlines-payments-strip` to the `14px` horizontal inset of `.controls-bar` and task cards in the extension Deadlines tab, and switched `.payments-strip-text` to `flex: 1 1 auto; min-width: 0; display: block;` so fee summary text wraps cleanly alongside the Payments button.

---

## [1.8.27] - 2026-11-21

### Changed

- **Active Header Button Highlights (`src/popup/modules/navigation.ts`, `src/mobile/app/14-modals-actions.js`):** Extended the active inverted highlight (`.active` white button in dark mode / dark button in light mode, matching Payments) to both **Settings** (`#btn-settings-toggle`) and **Add Custom Deadline** (`#btn-add-modal` / `#btn-web-add`).

---

## [1.8.26] - 2026-11-20

### Added

- **Ignore / Include Mark Toggle in Marks Tab (`src/types.ts`, `src/utils/marks.ts`, `src/utils/gpa.ts`, `src/utils/grades.ts`, `src/popup/marksViewController.ts`, `src/mobile/app/10-marks-tracker.js`):** Every mark row (including Blackboard gradebook columns and bonus rows) now has an Ignore button (eye icon) to exclude duplicate or aggregate columns (such as "Out of 55" or "CourseWork without Bonus") from GPA, course percentage, target grade planning, and syllabus progress calculations while keeping the row visible with an `Ignored` pill and Undo toast across extension, Companion PWA, cloud Vault sync, and future gradebook scans.

---

## [1.8.25] - 2026-11-20

### Changed

- **Instant Hover on Non-CTA Controls (`src/popup/styles/11-design-marks.css`, `src/mobile/styles/09-onboarding-design.css`):** Removed hover color/border transition delays from all secondary buttons, tabs, icon buttons, calendar tiles, task cards, filter/course/quick-link chips, and accordion headers so hover states respond instantaneously, reserving smooth hover transitions strictly for the primary CTA buttons with the 3D offset lift.

---

## [1.8.24] - 2026-11-20

### Fixed

- **Locked Desktop Extension Popup Dimensions Across All Menus (`src/popup/styles/02-base.css`, `src/popup/styles/05-modals-weights.css`):** Scoped `< 480px` mobile popup responsiveness strictly to touch screens (`(max-width: 479px) and (pointer: coarse)`), locked `html` min/max height to `600px`, and gave `.popup-views-scroll` and `.view-panel` explicit `width: 100%` so desktop popups never shrink horizontally or vertically when switching to Finance/Payments or any other tab.
- **Persistent Drafts When Adding or Editing Financial Deadlines (`src/popup/popupDraft.ts`, `src/popup/modules/paymentsView.ts`, `src/popup/modules/navigation.ts`):** Closing the extension while adding or editing an item inside `#modal-payment` now preserves the open modal, edit target ID, and all unsaved form fields across reopens identically to academic deadlines.

---

## [1.8.23] - 2026-11-20

### Changed

- **Unified Swiss Grid Design System (`docs/DESIGN_SYSTEM.md`, `mobile-web/index.html`, `src/popup/styles/`, `src/mobile/styles/`, `src/userscript/overlayUi.ts`, `src/content/content.css`):** Updated `DESIGN_SYSTEM.md` from the landing page tokens and unified light/dark surfaces (`--bg`, `--bg-alt`, `--surface`, `--surface-elevated`, `--surface-hover`), borders (`#e2e8f0` / `#cbd5e1` light, `#2c2c36` / `#3f3f4c` dark), typography stacks (`Inter Tight`, `Inter`, `--font-mono`), and primary accent tokens (`#18181b` / `#f4f4f6`) across Landing Page, Extension, Companion PWA, Blackboard floating pill, and Safari Userscript overlay.
- **Landing Page Scroll Reveal Animations (`mobile-web/index.html`, `mobile-web/landing-motion.js`):** Added `IntersectionObserver` scroll-reveal choreography (`bb-reveal` / `is-in`) with subtle staggered entrances for feature grids, workbench panels, device preview cards, adaptive install steps, FAQs, and closing panels while respecting `prefers-reduced-motion`.

---

## [1.8.22] - 2026-11-20

### Added

- **Android Mobile Extension Support (`public/manifest.json`, `scripts/build.js`, `scripts/package.js`, `src/popup/styles/`):** Added `gecko_android` (`>= 120.0`) and `data_collection_permissions` metadata, dedicated `dist-firefox/` and `release/blackboarder-android-firefox.zip` builds stripping Chromium-only `sidePanel` / `nativeMessaging` permissions, and `@media (max-width: 479px)` responsive popup sizing for Firefox for Android, Edge Android, and Quetta.
- **iPhone & iPad Standalone Safari Userscript (`src/userscript/`, `mobile-web/blackboarder.user.js`):** Built a free open-source Userscript bundle (zero Apple Developer account required) reusing Blackboarder's DOM/REST scanner, dark mode, course color painter, activity filter, and AES-256-GCM encrypted Firebase Vault sync so iPhone and iPad Safari users can scan Blackboard directly on mobile and sync live into the Companion PWA.
- **Device-Adaptive Install Section on Landing Page (`mobile-web/index.html`, `mobile-web/landing-motion.js`):** `#install` now auto-detects Desktop, Android, and iPhone/iPad visitors (with a manual 3-platform switcher locked to constant height for zero layout shift) and dynamically adapts both the hero CTA and install steps to guide users cleanly into their platform's scanner and the Companion PWA.

---

## [1.8.21] - 2026-11-20

### Changed

- **CTA-Only 3D Button Offset Animation (`src/popup/styles/11-design-marks.css`, `src/mobile/styles/09-onboarding-design.css`):** Scoped the Swiss tactile 3D offset hover/press animation exclusively to primary CTA buttons (`.btn-scan-main`, `.btn-primary`, `.btn-primary-action`, `.btn-save-action`) with crisp `0.12s` response, keeping secondary, card-row, and icon buttons flat and instant in both the extension and companion while leaving the landing page unchanged.

---

## [1.8.20] - 2026-11-20

### Restored

- **Swiss Tactile 3D Button Offset Animation (`src/popup/styles/11-design-marks.css`, `src/mobile/styles/09-onboarding-design.css`):** Restored the Swiss 3D hard-offset hover/press animation (`translate(-1.5px, -1.5px)` with crisp `2px 2px 0 var(--text-subtle)` offset shadow, snapping flush on `:active` and guarded by `@media (hover: hover)` and `prefers-reduced-motion: reduce)`) across action buttons in both the extension and web companion while keeping the dark-mode contrast fixes intact.

---

## [1.8.19] - 2026-11-20

### Fixed

- **Extension & Companion Button Hover Contrast (`src/popup/styles/`, `src/mobile/styles/`):** Fixed hardcoded light-mode hover fills (`#f1f5f9`, `#fff`, `#f4f4f5`, `#cbd5e1`) on `.task-card-footer .btn-card-action:hover`, `.btn-card-delete`, `.btn-danger:hover`, `.selected-day-item:hover`, `.btn-drawer-close:hover`, and mobile `.btn-card-action:hover` / `.filter-chip:hover` that overrode dark-mode tokens and painted white text on a white background when hovering Share, Edit, or Delete buttons. Removed the 3D button offset transform from inside the compact extension popup and companion app while keeping it on the landing page.
- **Payment & Fee Deadline Modal Submission (`src/popup/modules/paymentsView.ts`, `src/popup/index.html`, `src/mobile/app/17-payments.js`, `mobile-web/companion/index.html`):** Fixed `openPaymentModal` formatting `YYYY-MM-DD` instead of `YYYY-MM-DDTHH:mm` for `<input type="datetime-local" id="payment-due-date">` and fixed `form-payment` submit appending a duplicate `T23:59:00` suffix onto `datetime-local` values (which threw `RangeError: Invalid time value` and prevented saving financial deadlines). Normalized bare portal domains (`banner.sharjah.ac.ae` -> `https://banner.sharjah.ac.ae`) so optional portal URLs never block submission.

### Changed

- **Explicit State Machines & Storage Helper Reuse (`src/popup/modules/`, `src/mobile/app/`, `src/utils/`):** Added explicit finite state machines (`createStateMachine`) for extension update actions (`updateActionMachine` in `settingsUpdates.ts`), syllabus/schedule course importing (`courseImportMachine` in `courseImporter.ts`), AI announcement extraction (`aiExtractMachine` in `aiExtractModal.ts`), mobile QR camera scanning (`qrScanner.machine` in `00-state.js`), cloud scan request polling (`cloudScanMachine` in `12-settings.js`), and Web Companion self-updates (`webUpdateMachine` in `03-boot-sw.js`), while removing the duplicate `Escape` key listener in `13-modals-init.js` that closed the underlying Day Sheet when dismissing a nested modal. Refactored `paymentsStorage.ts` and `semestersStorage.ts` to reuse `src/utils/storage/env.ts` helpers behind the `src/utils/storage.ts` barrel.

---

## [1.8.18] - 2026-11-20

### Fixed

- **Windows Widget Self-Updater File Lock Resilience (`windows-widget/SelfUpdater.cs`):** Fixed `Access to the path is denied.` during in-app updates when an older process is still running from a locked `.exe.old` image or when the executable folder restricts temporary file writes. Downloads now stream into `%LOCALAPPDATA%\Blackboarder\updates` with live percentage progress (`IProgress<string>`), normalize `.exe.old*` process paths back to canonical `BlackboarderWidget.exe`, terminate stale duplicate widget processes before swapping, dynamically pick an unlocked `.old.N` backup slot, and fall back to a detached post-exit `cmd.exe` swap helper if an in-place move is ever blocked.

### Changed

- **Windows Widget Responsive Layout & 60fps Live Preview (`windows-widget/SettingsForm.cs`, `windows-widget/LiquidGlassRenderer.cs`, `windows-widget/TrayApplicationContext.cs`):** Added `UpdateResponsiveLayout()` so all left-column cards, inputs, trackbars, and wrapped status labels dynamically adapt to the available scroll client width on window resize, maximize, and DPI scaling without vertical scrollbar overlap, while scaling the right Live Real-Time Preview frame proportionally in 16:9. Added thread-safe in-memory pre-scaled wallpaper bitmap caching and font resolution caching in `LiquidGlassRenderer`, double-buffered `ResizeRedraw` card panels (`BufferedCardPanel`), and a 45ms preview debounce for instant slider interaction.

---

## [1.8.17] - 2026-11-20

### Fixed

- **Windows Widget Background Sync, Self-Update Exit & Error Reporting (`windows-widget/`):** Fixed `TrayApplicationContext.BackgroundAutoUpdateCheckAsync` calling `BeginInvoke` on an uncreated `_contextMenu` handle and releasing the single-instance mutex off-thread (which stranded `v1.8.7` in the tray while relaunched binaries exited as duplicates), added an eager UI-thread marshaler control (`_uiInvoker`), `--wait-pid` handoff, and a UI-thread shutdown watchdog so updates always cleanly restart into the new build. Replaced in-place lockscreen image overwrites and stale render fingerprints with atomic alternating output paths, midnight date-boundary tracking, wallpaper mtime change detection, `MemoryStream` base wallpaper reads, descriptive error formatting (eliminating blank `"Error applying widget:"` dialogs), and a visible error state on the Live Real-Time Preview box.

### Changed

- **Extension & Companion Swiss Linearity (`src/popup/styles/11-design-marks.css`, `src/mobile/styles/09-onboarding-design.css`):** Aligned selection inversion, tabular figures (`tabular-nums`), display title tracking, and tactile Swiss 3D hard-offset hover/press states across primary action buttons in both the extension and companion web app while respecting `prefers-reduced-motion`.
- **Worker Static Caching & Archive Routing (`src/worker/05-router.js`):** Added no-cache HTML rules for `/old/` and clean caching/content-type handling for `/llms.txt` and `/og-preview.png`.

---

## [1.8.13] - 2026-11-18

### Changed

- **Purposeful, Emoji-Free Push & System Notifications (`src/utils/calendar.ts`, `mobile-web/companion/sw.js`, `src/worker/04-web-push.js`, `src/mobile/app/`, `src/background/serviceWorker.ts`):** Removed all decorative emojis from push and desktop notifications and redesigned titles and bodies to surface immediate, high-signal information alongside the app icon/badge: exact time remaining (`Due in 1h 30m: Quiz 1 · Calculus I` / `Due Now`), full course name and code, assessment type, syllabus weight (`Worth 10% of grade`), bonus or point totals (`25 pts`), exact due schedule (`During class` vs specific time), and room or submission location (`Location: Room W9-102`, `Location: In-class assessment`, `Submission: Online on Blackboard`, or `Portal: University Finance / Payment Portal`).

---

## [1.8.12] - 2026-11-18

### Fixed

- **Extension In-App Update Reliability (`src/background/autoUpdate.ts`, `src/popup/modules/settingsUpdates.ts`, `updater/blackboarder-updater.ps1`):** Clicking **Update now** now triggers an immediate extension reload (`chrome.runtime.reload()`) once new files land on disk instead of waiting for `reloadWhenIdle()` while the popup/side panel is still open, surfaces `'error'`, `'dev-checkout'`, and `'up-to-date'` responses explicitly in toast notifications instead of silently resetting the button, and skips locked or byte-identical self-updater scripts (`updater/host.bat`) during Windows file copies while cache-busting the GitHub ZIP request and cleaning up stale files even on matching-build runs.

---

## [1.8.11] - 2026-11-18

### Fixed

- **Payments View & Modal Visual Parity (`src/popup/`, `src/mobile/`, `mobile-web/companion/`):** Added the missing `10px 14px 20px` view-panel padding to `#view-payments` matching Courses and Marks, aligned `#view-payments` header typography, compact action buttons, and stat boxes with Settings/Courses, switched `#modal-payment` to use the exact `.modal-backdrop` / `.form-label` / `.form-input` / `.form-select` / `.modal-close-btn` classes used by `#modal-edit-task`, and restored `.toggle-control-row` styling on mobile.

---

## [1.8.10] - 2026-11-18

### Fixed

- **Empty Deadlines Strip Visibility (`src/popup/styles/12-payments.css`, `src/mobile/styles/11-payments.css`):** Added `[hidden] { display: none !important; }` rules for `.payments-deadlines-strip` and `.payments-header-badge` so the `display: flex` rule no longer renders an empty bordered strip above the Deadlines list when no unpaid fees exist.

---

## [1.8.9] - 2026-11-18

### Fixed

- **Extension & Web App Auto-Update Reliability (`updater/blackboarder-updater.ps1`, `updater/blackboarder-updater.sh`, `src/mobile/app/03-boot-sw.js`):** Fixed stale bundle pruning in the Windows/macOS/Linux native updaters where `dist/src/` caused built extensions to be skipped as source checkouts, and updated mobile `isUserBusy()` to guard open `.modal-overlay` and `.day-sheet-drawer` dialogs during background reloads.
- **Deadline Scanning & Assessment Naming (`src/utils/streamParser.ts`, `src/engine/localExtractor.ts`, `src/scan/scanPipeline.ts`):** Added `lab` classification and `toEnglishDeadlineTitle` normalization for stream deadlines, preserved multi-word `Lab Report` and hyphenated (`Quiz-2`, `Assignment-1`) titles during local extraction, and upgraded bare announcement titles when stream cards carry specific names.
- **Payments Category Saving, Portal Labels, & Design Alignment (`src/popup/`, `src/mobile/`, `mobile-web/companion/`):** Fixed the `<select id="payment-category">` `late_fee` option value, fixed `pt.title` portal button rendering in the web companion, and aligned `#view-payments` and calendar payment cards with the shared two-tone Swiss Grid card/icon/spacing system across extension and mobile.

---

## [1.8.8] - 2026-11-18

### Added

- **Payments & Financial Deadlines Management (`src/core/payments.ts`, `src/popup/modules/paymentsView.ts`, `src/mobile/app/17-payments.js`):** Added a dedicated Payments section accessible from the header in both the Chrome extension and the companion web app without crowding the four main navigation tabs, complete with verified UOS Student Account / Tahseel portal links, step-by-step payment channels, published Fall/Spring installment presets, currency totals, and due-soon / overdue summaries.
- **Calendar, Reminders, ICS Feed, & Encrypted Cloud Sync Integration (`src/utils/paymentsStorage.ts`, `src/utils/vaultCrypto.ts`, `src/background/serviceWorker.ts`, `src/worker/`):** Projected unpaid financial deadlines onto the Calendar, Day Drawer, Deadlines tab (with a quick summary banner), RFC 5545 `/feed.ics` calendar subscriptions, extension badge/notifications, and Web Push cron alerts (toggleable per device), sealed end-to-end inside the Zero-Knowledge Vault with tombstone-aware sync merges.
- **Banner Finance Portal Page Scanner (`src/core/financePageParser.ts`, `src/content/scraper.ts`):** Added safe DOM table extraction on signed-in student finance summary pages to import installments and due dates without guessing unverified university APIs.

---

## [1.8.7] - 2026-11-16

### Added

- **Unified Activity Stream Preloader & Smarter Course Filter (`src/content/activityFilter.ts`, `src/content/blackboard-dark.js`):** Replaced Blackboard's default Activity loading flicker with a unified Swiss Grid preloader from `document_start` until courses and notification batches finish loading in the background, seeded course chips immediately from active enrollments, and excluded non-academic tiles (Orientation, University).
- **Bonus Marks & Bonus Deadlines with Target Selection and Quick Score Entry (`src/popup/`, `src/mobile/`, `src/utils/marks.ts`, `src/utils/grades.ts`):** Added pure points vs. percentage (`%`) bonus selection, **Bonus On What** category targeting (`Course Total` or any syllabus component), optional due-date linking from Add Bonus Mark so bonus quizzes appear in Calendar & Deadlines, optional quick score entry on completing manual assessments (`+ Score`), and bonus mark deletion with instant Undo in both extension and companion app.
- **Modularity & Accessibility Hardening (`scripts/lint-check.js`, `src/content/`, `src/core/`, `src/engine/`, `src/popup/modules/marksModals.ts`, `src/utils/taskMarkSanitize.ts`):** Split oversized modules so every `.ts`, `.js`, and `.css` source file stays `<= 800` lines, enforced the modularity limit in `lint-check.js`, removed dead code, and upgraded interactive labels and controls across modals and content UI.

### Changed

- **Windows & Cross-Platform Widget Design Alignment (`windows-widget/`, `widgets/`, `src/worker/01-widgets-wallpaper.js`):** Aligned Windows native desktop/lock-screen widgets, SVG/Android cards, and iOS Scriptable widgets with the Blackboarder Swiss Grid and frosted Liquid Glass visual spec.

### Fixed

- **Quiz Instruction Merging, Gradebook Protection, & Chronological Marks Ordering (`src/scan/scanPipeline.ts`, `src/engine/localDateTime.ts`, `src/utils/taskMerge.ts`, `src/utils/marks.ts`):** Merged undated and topic-listing quiz announcements cleanly onto matching deadlines without duplicates, fixed HTML line-break and ordinal/multi-date extraction edge cases, prevented bonus tasks from matching or deleting official Blackboard gradebook marks, and stopped re-scanned gradebook marks without due dates from jumping above newer assessments in Marks.

---

## [1.8.6] - 2026-11-15

### Added

- **Windows Widget Automatic Self-Update (`windows-widget/SelfUpdater.cs`, `windows-widget/TrayApplicationContext.cs`, `windows-widget/SettingsForm.cs`):** Added automatic GitHub Releases self-updating for `BlackboarderWidget.exe` (`yvs1n/blackboarder-extension/releases/latest`), checking on startup and every 3 hours when idle, validating the downloaded PE executable size and MZ header, swapping the in-use binary safely on NTFS, relaunching automatically, and providing an **Auto-Update** toggle plus **Check for Updates** action in both Settings and the system tray menu. Synchronized `<Version>` in `BlackboarderWidget.csproj` with `package.json` during `npm run build`.

---

## [1.8.5] - 2026-11-15

### Changed

- **Pure Neutral Black Liquid Glass Widgets (`widgets/blackboarder-widget.js`, `src/worker/05-router.js`, `src/worker/01-widgets-wallpaper.js`, `windows-widget/`):** Removed the dark blue background tint (`#0F172A` / `#070A12`) across iOS Scriptable, Android/SVG, and Windows widgets in favor of neutral pure black glass (`#000000`) with Apple Liquid Glass optical specular highlights and crisp edge rims.
- **Windows Glass Transparency Slider (`windows-widget/AppConfig.cs`, `windows-widget/SettingsForm.cs`, `windows-widget/LiquidGlassRenderer.cs`):** Added a **Glass Transparency** slider (`0%` to `100%`, default `68%`) and unlocked `0px–40px` blur control so users can dial Windows widgets all the way to crystal-clear iPhone Liquid Glass with optical rim refraction and readable shadowed typography.

---

## [1.8.4] - 2026-11-14

### Fixed

- **Windows Widget Crash & Hang Fix (`windows-widget/`):** Fixed a WinForms UI-thread deadlock when loading Settings live preview (`SettingsForm.RenderLivePreviewAsync`), guarded Gaussian blur dimensions against small-bitmap out-of-bounds reads (`FastBlurEngine`), added deterministic theme fingerprinting (`SyncEngine`), protected background power/session handlers, and wired global unhandled exception logging to `crash.log` (`Program.cs`).
- **Windows Widget Student ID Header (`windows-widget/SyncEngine.cs`, `windows-widget/SettingsForm.cs`):** Passed `profile` from `/api/tasks` and offline `tasks_cache.json` through to `LiquidGlassRenderer.RenderWidget` and live preview so `Blackboarder • <studentId>` renders consistently on desktop, lock screen, and mobile.

### Changed

- **Website-Synced Auto-Updating Widgets for Mobile & Windows (`src/worker/05-router.js`, `src/mobile/app/12-settings.js`, `widgets/blackboarder-widget.js`, `windows-widget/`):** Added shared `widgetConfig` schema on `/api/tasks` and `/api/widget-config` so theme colors, glass opacities, spacing, radii, and copy update live from website deployments and cache offline on both platforms. Updated iOS Scriptable **Copy Widget Script** to copy a tiny one-time loader that fetches and caches `/companion/widget.js` locally on the iPhone (`blackboarder_cache/widget_code.js`) so users never need to re-paste on widget updates.

---

## [1.8.3] - 2026-11-14

### Added

- **Windows Desktop Companion Release Packaging (`windows-widget/`, `export/extension/workflows/release.yml`):** Added the .NET 8 `BlackboarderWidget` Windows desktop and lock screen companion source into `windows-widget/` and updated the public release workflow to compile and attach `BlackboarderWidget.exe` on every GitHub release so in-app download links work without 404 errors.

### Changed

- **Documentation, Landing Page, & Guide Alignment (`README.md`, `export/extension/README.md`, `docs/`, `AGENTS.md`, `mobile-web/index.html`):** Updated installation, quick-start, and FAQ docs across both repositories and the landing page to point to **Settings > Updates** (**Automatic Updates** & **Show Changelog After Update** toggles) instead of the old manual `update.bat` / `update.sh` setup step, fixed the desktop widget reference to **Settings > General**, and removed stale wallpaper / shortcut copy.

---

## [1.8.2] - 2026-11-14

### Added

- **Automatic Updates Toggle & Auto-Install (`src/background/autoUpdate.ts`, `src/popup/modules/settingsUpdates.ts`):** Added an **Automatic Updates** switch (`#setting-auto-update`, enabled by default) in **Settings > Updates** so new GitHub builds download automatically through the updater helper and reload when idle, or pause at **Update Available** when disabled.
- **Post-Update Changelog Popup & Settings Toggle:** Embedded release highlights from `CHANGELOG.md` into `BUILD_INFO` (`scripts/build.js`), added a **Show Changelog After Update** toggle (`#setting-show-changelog`), added a collapsible **What's New** section (`#details-ext-changelog`) in **Settings > Updates**, and added the `#modal-changelog` summary dialog shown on first popup open after an update.

### Changed

- **Complete Old-File Cleanup on Extension Update (`updater/blackboarder-updater.ps1`, `updater/blackboarder-updater.sh`):** Swept the extension install directory during updates (when not a git/source checkout) to delete all stale files not in the incoming `version.json` manifest (including old hashed Vite bundles) and remove empty subdirectories.
- **Widget Active-Task Filtering & iOS Large Capacity (`widgets/blackboarder-widget.js`, `src/worker/01-widgets-wallpaper.js`):** Excluded tasks marked as done from desktop and mobile widgets, aligned Windows widget styling with mobile frosted glass cards, and increased the iOS Large Scriptable widget limit to show more upcoming deadlines.

### Removed

- **Dead Files & Obsolete Feature Artifacts:** Deleted unused `scripts/package-mac-app.py`, `mobile-web/Blackboarder-Mac.zip`, `mobile-web/install-mac.sh`, `mobile-web/widgets/`, `widgets/ios/README.md`, and `docs/syllabus/README.md`, and trimmed obsolete Apple Shortcuts / wallpaper URL handlers from companion scripts and docs.

---

## [1.8.1] - 2026-11-14

### Changed

- **Widget Visual Alignment & Hierarchy Across iOS and Windows:**
  - Restored preferred frosted liquid-glass aesthetic in iOS Scriptable widget (`widgets/blackboarder-widget.js`) with course color accent bars, header with student ID, and summary pill (`2 Quizzes • 1 HW • 1 Exam`).
  - Aligned assessment text hierarchy across iOS Scriptable and Windows/desktop widget (`src/worker/01-widgets-wallpaper.js`): assessment title displayed in large bold text on top, with course name and room number in small secondary text underneath.
  - Standardized status indicators (due day on top, due time or `✓ Done` on bottom) across mobile and desktop widgets.
- **Mobile Companion Settings Streamlining:**
  - Removed obsolete wallpaper URL section from the companion app (`mobile-web/companion/`).
  - Adapted widget setup dynamically to the student's detected device model (Scriptable for iOS, Google Play Web Widget & KWGT for Android).
- **Extension Desktop Companion Setup:**
  - Moved desktop companion app setup to **Settings > General** (`#settings-page-general`) in the extension and removed widget cards from Calendar settings.
  - Automatically identifies whether the user is on Windows or macOS, displaying download and setup instructions exclusively for their active operating system.

---

## [1.8.0] - 2026-11-13 (Milestone Release)

### Added

- **Modular Extension Popup, Storage, Companion App, and Worker Architecture:**
  - Decomposed `src/popup/popup.ts` and `src/popup/popup.css` into focused modules under `src/popup/modules/` (18 files including split `settingsSync.ts`, `settingsUpdates.ts`, `settingsWalkthrough.ts`, and `overlayController.ts`) and `src/popup/styles/` (11 cascade-ordered stylesheets).
  - Decomposed `src/utils/storage.ts` into single-purpose submodules under `src/utils/storage/` (`env.ts`, `settingsStorage.ts`, `tasksStorage.ts`, `scanStorage.ts`, `quickLinksStorage.ts`, `coursesStorage.ts`) behind a backwards-compatible `storage.ts` barrel export.
  - Decomposed `mobile-web/companion/app.js`, `mobile-web/companion/styles.css`, and `mobile-web/_worker.js` into modular sources under `src/mobile/app/`, `src/mobile/styles/`, and `src/worker/`, assembled deterministically during `npm run build` and `npm run bundle:worker`.
- **Shared Explicit State Machine Primitives (`src/core/stateMachine.ts`, exported in `BBCore`):** Added zero-dependency `createStateMachine()` and `createArmedAction()` helpers with validated transition tables so UI workflows cannot enter invalid states or leave dangling timers.
- **Popup Overlay Stack & Companion Global `Escape` Dismissal:** Unified modal and Day Drawer lifecycle management in `src/popup/modules/overlayController.ts` with strict LIFO overlay stacking and automatic focus restoration, plus `closeTopMobileOverlay()` in `src/mobile/app/00-state.js`.
- **Multi-Platform Liquid Glass Widgets & Dynamic Wallpapers:** Introduced cross-platform frosted glass widgets and dynamic wallpaper automation across iOS, Android, macOS, and Windows:
  - **iPhone and iPad (iOS):** Live vector SVG dynamic wallpaper generation (`/api/wallpaper?key=...`) automated via Apple Shortcuts, with course color pills, strike-throughs for finished tasks, and pending counters; updated Scriptable accessory widgets with active task filtering and completion checkmarks.
  - **Android:** Instant Live Web Widget frosted glass cards (`/widget?key=...`), KWGT custom widget integration (`widgets/android/blackboarder-kwgt.json`), and lock screen dynamic wallpaper automation.
  - **Windows and Mac Desktop:** Native Windows 11/10 companion application (`BlackboarderWidget.exe`) connecting via personal Sync Key; high-resolution desktop dynamic wallpaper generation (`/api/wallpaper?key=...&w=...&h=...&pos=bottom`) automated via macOS Shortcuts.
  - **Hardware & Device Detection Engine (`src/core/deviceDetection.ts`):** Automatically detects user hardware (iPhone models from 16 Pro Max to SE, Android manufacturers, MacBook Pro/Air and iMac display bounds, Windows PCs) to adapt Settings > Calendar and the post-pairing onboarding wizard with tailored quick-copy buttons and platform guides.

### Changed

- **Smooth 60fps Popup Scrolling:** Moved extension popup scrolling into a dedicated flex viewport shell (`.popup-views-scroll`), eliminated `position: sticky` header thrashing, replaced `content-visibility: auto` height estimation jitter with `contain: layout style paint`, and removed costly card `box-shadow` hover repaints.
- **Explicit Scan Banner & Two-Step Cloud Delete Machines:** Replaced implicit DOM class/timer checks in `src/popup/modules/scanBanner.ts` with an explicit `scanUiMachine` (`idle | scanning | cancelling | succeeded | failed`), and replaced `deleteArmedTimer` on `#btn-delete-cloud-data` with `createArmedAction`.
- **Unified Action Button Styling:** Standardized `.btn-secondary` and `.btn-card-action` across light and dark themes to match the bordered `.btn-outline-action` aesthetic used by Copy Phone Pairing Link.
- **Chronological Marks Sorting:** Completed assessments and tasks in the Grades card are now ranked from newest to oldest by posting, due, or completion date (`dueDate`, `submittedAt`, `completedAt`, `createdAt`), rather than by when the mark was released.
- **Documentation & Landing Page Accuracy:** Corrected phone app URLs (`blackboarder.pages.dev/companion/`), Firefox extension helper path (`about:debugging#/runtime/this-firefox`), performance implementation details, settings tab labels, and modular file trees across `README.md`, `export/extension/README.md`, `AGENTS.md`, `docs/`, and `mobile-web/index.html`.
- **Companion Desktop Extension Parity & Fixed Calendar Shape:** Updated the desktop Companion view (`>= 641px`) to share the extension's 4-tab sections bar (Calendar, Deadlines, Marks, Courses) and header action order (`Refresh`, `+`, `Settings`), while keeping the `900px+` two-column dashboard (fixed `496x356` calendar + Up Next on the left beside sticky Deadlines on the right).
- **Streamlined Landing Page Widget Guidance:** Replaced verbose multi-platform installation tabs with an in-panel notice directing users to device-tailored widget guides within the web companion (Settings > Calendar) and browser extension (Settings > Sync).

### Fixed

- **Overlay, Drawer & Timer Races:** Cancelling a scan no longer leaves stale 3.5s reset timers active on rapid re-scans, reopening the Calendar Day Drawer within 220ms of closing no longer hides it mid-transition, and pressing `Escape` closes only the topmost popup overlay (including `#modal-ai-extract` and `#modal-walkthrough`) with module cleanup intact.
- **Shorthand Lab Assessment Matching:** Improved component name matching for shorthand assessment names (e.g. `Q1. Density-Errors`, `R-Density`) to correctly attach scores to their respective course syllabus components.
- **Push Notification Stale Acknowledgment and Foreground Throttling:** Throttled foreground alert toasts and ensured stale past deadlines are acknowledged cleanly without duplicate notifications when opening the app.

---

## [1.7.0] - 2026-11-03 (Milestone Release)

### Added

- **Dedicated Marks Primary Tab:** Introduced a dedicated top-level Marks tab across both the Chrome extension and mobile web companion, sitting cleanly alongside Calendar, Deadlines, and Courses. Unclutters course configuration so students have a focused academic command center.
- **Multi-Semester Academic Journey Tracking:** Full multi-term academic tracking allowing students to snapshot active terms into archived semester records (compact credit summaries or full task archives), switch between historical semesters, and review transcript history.
- **Automated Semester Partitioning ("Organize Terms"):** Automatically partitions enrolled course lists returned by Blackboard by detecting Banner term codes (e.g. `_2510`, `_2520`, `_2610`) and seasonal markers, keeping current coursework active while archiving past terms with a single click.
- **Cumulative CGPA & Scholarship Retention Predictor:** Added scholarship retention target planning that reverse-calculates the exact semester Term SGPA required to achieve or retain university scholarship thresholds based on prior completed credits and starting GPA.
- **Trajectory-Weighted Target GPA Planner:** Analyzes historical course momentum and allocates realistic course targets based on past performance trajectories rather than uniform leaps.
- **Nearest Attainable GPA Auto-Snapping:** Automatically snaps target GPA inputs to the closest mathematically attainable discrete combination on the university scale ($A = 4.0, B+ = 3.5$) and informs the student of the planned target.
- **Collapsible Target Grade Breakdown Accordion:** Redesigned the Target Grade Breakdown into an interactive, collapsible accordion with visual trajectory progress bars, momentum trend badges, upcoming score targets, and interactive chips.
- **Manual Bonus Marks and Extra Credit Tracking:** Added support for manual bonus marks (`isBonus: true`) that add directly to earned course points without inflating syllabus required weight, adjusting target GPA requirements accordingly.
- **Assessment Target Badges Formatted as Percentages:** Upcoming pending assessment cards in both the extension and companion now display clean target badges formatted with explicit percentages (e.g. `[★ Target: 78.9% (B+)]`).
- **Direct Finals and Exam Portal Scanning:** Enhanced exam schedule scanning across Banner Student Exam Pages, university portals, and nested iframes with broad bilingual column recognition.

### Changed

- **Compact Marks and Grades Card Layout:** Dense, scannable course grade presentation matching the Courses tab cards with 3px left color accent borders, subtitle metadata rows, and completion progress bars.
- **Balanced Dual-Column GPA Overview:** Top stat section organized into symmetrical, equal-height Current Academic Standing vs Academic Goal blocks with planned SGPA indicators.
- **Explicit Percentage Display for Predicted Grades:** Displays predicted grades explicitly as percentages across card headers, status lines, target selection chips, and upcoming assessment targets.

### Fixed

- **Completed Assessment "Waiting" Marks Deduplication:** Fixed a bug in `buildMarksSummary` where assessments first recorded as `waiting` or `submitted` with a known syllabus weight and later matched to a graded entry did not accumulate their earned weight into the course total.
- **Target GPA Downward Relaxation & Companion GPA Snapping:** Fixed `calculateTrajectoryTargetPlan` so selecting a target GPA below the current baseline relaxes non-guaranteed courses downward toward the target, synchronized secondary GPA inputs, resolved a `ReferenceError` in `snapTargetGpa` in Term SGPA mode on mobile, and connected `getCurrentTrajectoryPlan` and `snapTargetGpa` to `activeSyllabi`.
- **Popup Semester Persistence & In-Place Task Toggling:** Loaded archived semesters (`bbs_semesters`) on popup startup and storage updates, rendered initial views synchronously before draft restoration, and fixed repeated in-place status toggling in the `All` filter view.
- **Syllabus Table Gutter Detection & Arabic Regex Boundaries:** Prevented two-column syllabus assessment tables from being split vertically by column gutter detection in `documentText.ts`, and removed ASCII `\b` word boundaries around Arabic month names and syllabus keywords in `localExtractor.ts` and `courseDocument.ts`.
- **Restored Missing SVG Sprites:** Added definitions for `#icon-help-circle` and `#icon-award` across extension and companion SVG sprites.
- **Scraper Lifecycle Guard:** Added top-level window guard (`__BBS_SCRAPER_INITIALIZED__`) preventing duplicate MutationObservers, event listeners, or profile badges on extension reloads.
- **Codebase Simplification and Cleanup (Phases 1-3):** Pruned dead code, deduplicated helper functions, consolidated notification logic, and eliminated orphaned test fixtures.

---

## [1.6.0] - 2026-11-01 (Milestone Release)

### Added

- **Strict Read-Only Personal Sync Key Protection:** Locked the personal Sync Key input in extension Settings to read-only by default to guarantee high-entropy 130-bit keys and eliminate risk of cloud data collisions or overwrites.
- **Cloud Account Collision Detection:** Detects existing cloud records before linking custom keys, prompting with an explicit confirmation intercept before any data can be overwritten.
- **New Sync Key Confirmation & Instant Backup Export Modal:** Replaced instant key regeneration with a confirmation modal (`#modal-regen-key-confirm`) offering a one-click full JSON backup export before unlinking devices.
- **Mobile Post-Pairing Setup Onboarding Modal:** Interactive onboarding sheet (`#modal-post-pairing-setup`) appearing immediately after pairing to configure calendar classes, push reminders, calendar feeds, and widget scripts.
- **User-Triggered 1-Click Extension Updates:** Background service worker checks GitHub via lightweight HTTP; when an update is available, an Update Available banner with an "Update now" button automatically pulls or downloads the new release.
- **Hardware-Accelerated CSS View Transitions:** Smooth 120-140ms view transitions with cubic-bezier easing across tab switches, guarded by `prefers-reduced-motion`.
- **Critical Typography Font Preloading:** Preloads Inter and Inter Tight WOFF2 web fonts in the companion web app and extension popup to eliminate Flash of Invisible Text (FOIT).
- **Tactile Micro-Interaction Feedback:** Subtle scale transforms on buttons and interactive chips for instant tactile response.

### Changed

- **Minified Companion Core Bundle:** Production minification for `mobile-web/companion/core.js` reduces file size by 45% (from 261.4 KB to 144.2 KB).
- **Virtualized Rendering with content-visibility:** Applied `content-visibility: auto` to offscreen deadline task cards and agenda items to minimize layout and paint cycles.
- **Debounced Search Filtering:** 100ms debounce on search inputs across extension and companion app to prevent main-thread layout thrashing.
- **Stale-While-Revalidate Service Worker Caching:** Upgraded companion service worker caching strategy for instantaneous (< 15ms) cold app launches.
- **High-Contrast Mobile OLED Toggles:** Distinct slate charcoal track and white slider knob in dark mode for unmistakable active visibility.
- **Redesigned Sync Key Layout:** Symmetrical twin tactile buttons (`Copy Key` and `New Key`) beneath a full-width monospace key display.

### Fixed

- **Automatic Unpairing on Deleted Cloud Keys:** Connected secondary devices detect deleted or reset sync keys during sync and unpair cleanly without resurrecting stale data.
- **Immediate Cloud Fetch on Key Entry:** Entering a sync key immediately triggers a full cloud fetch to pull all academic data into view.
- **Ultra Activity Stream Profile Badge Cleanup:** Mutex and render queue prevent race conditions and duplicate student profile badges during page loads.

---

## [1.5.0] - 2026-10-31 (Milestone Release)

### Added

- **Mozilla Firefox WebExtension Support:** Added `browser_specific_settings.gecko` and `scripts: ["background.js"]` alongside service worker declarations in `manifest.json`, providing native Firefox MV3 support alongside Chromium browsers.
- **Student Identity & Academic Profile Discovery:** Automatic extraction of student name, ID number, email, college, and major from Blackboard REST API (`/users/me`) and Banner exam portals, displaying an academic badge on Blackboard Ultra, popup, and companion app.
- **Liquid Glass Scriptable iOS Widgets:** Redesigned iOS home screen widgets (`widgets/blackboarder-widget.js`) with an obsidian liquid glass aesthetic, dynamic course color accent pills, and up to 8 active deadlines.
- **Cancellable Live Scan Notification Bar:** Clicking the close button (`✕`) on the floating scan banner immediately aborts background HTTP and tab fallback scans, cancels in-flight requests, and resets the interface.
- **Course Filter Bar Scroll Navigation Chevrons:** Interactive horizontal scroll navigation chevron buttons on the course legend bar with `ResizeObserver` dynamic overflow indicators.
- **Unified Full State Backup & Restore in Settings:** Complete state export/import (tasks, courses, colors, schedules, rooms, syllabus weights, quick links, university profile, and alert preferences) in a single JSON file.

### Changed

- **Centralized Deletion Tombstones and UI Utilities:** Unified deletion tombstones in `src/utils/tombstones.ts` and common UI helpers in `src/utils/uiCommon.ts`, shared with companion app via `BBCore`.
- **Dead Code and Markup Pruning:** Removed unreferenced SVG symbol sprites, unused form inputs, and orphaned helper routines, reducing DOM overhead and bundle weight.
- **Doctor Announcement Display Standard:** Standardized announcement quotes into a compact Linear-styled reading card with inline toggle and full reading modal sheet.

### Fixed

- **Companion PWA Startup Calendar Cell Rendering:** Hoisted schedule configuration and resolved startup references to prevent runtime errors during PWA cold launch.
- **Dynamic Calendar Classes Mobile Updates:** Wired companion class toggles to immediately refresh month grids, day sheets, and agenda views.
- **Permanent Duplicate Deadline Elimination:** Fixed task ID mutations during gradebook merges that previously generated duplicate cloud entities.
- **Rescheduling and Completed Task Date Protection:** Due dates and titles of completed or graded tasks are permanently locked against accidental shifts.
- **Space-Separated Course Code Matching:** Generically normalized spaced course codes (e.g. "1502 101" vs "1502101") to prevent cross-course collisions.

---

## [1.4.0] - 2026-10-29 (Milestone Release)

### Added

- **Banner Student Exam Portal Scraping:** Midterms and finals extracted from the university exam schedule page (`StudentExamPage`) with official dates, times, rooms, exam methods, and room overrides.
- **Unified Dual-Scanner Pipeline:** Scans Blackboard over background HTTP first (`httpScanner.ts`), falling back cleanly to tab scanning (`scraper.ts`) when necessary with session `X-Blackboard-XSRF` tokens.
- **PWA Cloud Scan via Firebase Realtime Database:** Trigger full Blackboard scans remotely from the mobile companion web app through Firebase scan requests.
- **Gradebook Unannounced Mark Persistence:** Unannounced grades posted directly to gradebook columns are preserved as completed items with column due dates rather than being discarded or scheduled as fake deadlines for today.
- **Submitted Assessment Mark Safety:** Items marked as submitted without published grades strictly clear scores to prevent premature zero or placeholder display (`sanitizeTaskMarks`).

### Changed

- **Announcement Reading Modal:** Updated announcement inspector to a clean, minimal Swiss Grid layout.
- **Dynamic Assessment Matching:** Replaced hardcoded date filters with generic ordinal and Arabic number normalization.

### Fixed

- **Synthetic Gradebook Deadline Purging:** Permanently removed legacy synthetic completed tasks (`gbmark_` and untimed `gbcol_`) and safely migrated marks to real course tasks (`purgeSyntheticGradebookTasks`).
- **Activity Stream HTTP Parsing with Cookies Permission:** Ensured background HTTP requests to Ultra activity stream include session XSRF tokens from the `BbRouter` cookie.
- **Eliminated Layout Flickering on Reopen:** Popup fetches directly from local storage before initial render, eliminating intermediate visual jumps.
- **Double Scan Notification Deduplication:** Unified background and tab scan completion events into a single toast notification.
- **Popup Save Race Condition Resolution:** All persistence routines utilize `saveTasksMergingLatest` to prevent concurrent edits from overwriting fresh marks.

### Removed

- **Built-in Courses and Hardcoded Syllabus Defaults:** Courses, class schedules, and syllabus weights come solely from student enrollment, file imports, or manual entry.

---

## [1.3.0] - 2026-10-27 (Milestone Release)

### Added

- **Universal Multi-University Architecture:** Built-in presets for University of Sharjah (UOS), UAE University (UAEU), Abu Dhabi University (ADU), Zayed University (ZU), American University in Dubai (AUD), American University of Sharjah (AUS), American University of Ras Al Khaimah (AURAK), and custom university support with customizable grading scales.
- **Document Syllabus & Class Schedule Importer:** Client-side document reader (`src/core/documentText.ts`) parsing PDF (via pdf.js), Word (.docx), and text files into course meeting times, rooms, credit hours, and assessment weight distributions with AI fallback.
- **Class Schedule Reminders & Calendar Visualization:** Meeting times converted into daily calendar classes with configurable advance notification alarms (Settings > Alerts).
- **RFC 5545 WebCal Subscription Feed:** Dynamic calendar feed URL supporting deadlines, classes, or both, converted accurately across time zones with daylight saving time support.

### Changed

- **Unified Courses Management Tab:** Combined course details, class schedules, and syllabus weight breakdowns into a single Courses tab across both extension and companion app.
- **Synchronized 6-Section Settings Layout:** Standardized Settings sections (General, Sync, Calendar, Alerts, Data, Updates) with identical card titles and controls in both apps.

### Fixed

- **Atomic Cloud Synchronization with ETags:** Cloud writes verify ETags and merge concurrent modifications on HTTP 412 Precondition Failed, preventing data loss across multi-device saves.
- **Quick Links Sync by Timestamp:** Quick links carry explicit modification timestamps so newest edits win cleanly.
- **Persistent Note Clearing:** Clearing a task's notes, room, or weight permanently persists across sync cycles without reverting.

---

## [1.2.0] - 2026-10-27 (Milestone Release)

### Added

- **Blackboard Ultra Course Color Injection:** Dynamically repaints Ultra course cards, calendar events, stream bars, and course headers with user-configured course colors (`src/content/courseColorPainter.ts`).
- **Blackboard Ultra Polished Dark Mode:** High-contrast dark theme scoped to `html.bbs-dark-active` replacing Blackboard's default grey mode without altering core layout.
- **Activity Stream Filtering:** Filter bar above the Blackboard Ultra activity stream to filter by course and category (Exams, Assignments, Grades, Materials, Announcements).
- **Instant Camera QR Code Pairing:** Pair mobile devices instantly by scanning a QR code containing the sync key and sealed AI pass (`#ai=...`).
- **Multi-Provider AI Engine:** Configurable AI providers in Settings (OpenRouter, IFM K2 Horizon, or custom OpenAI-compatible endpoints) with sealed key encryption.
- **Dedicated Grades & Projected GPA Summary:** Real-time GPA calculation based on credit hours, course letter conversions, and "best N of M" drop rules.

### Changed

- **Universal Two-Tone Monochrome Theme:** Strict geometric design system with bundled Inter and Inter Tight typography, 0px border-radius, and single solid primary actions.
- **Offline PWA Resilience:** Robust service worker caching allowing offline launching, viewing, and queuing of mutations.

### Security

- **Strict Namespace Isolation:** Synchronizer validates scoped `$syncKey` namespaces, rejecting unauthenticated or root-level requests.
- **Sliding-Window Rate Limiting:** Enforced sliding-window request throttling across API endpoints.
- **Cryptographic High-Entropy Keys:** Upgraded sync keys to 130-bit `BBS-` prefixed high-entropy tokens.

---

## [1.1.0] - 2026-10-21 (Milestone Release)

### Security & Privacy

- **Automatic Sync Key Provisioning:** Unique cryptographically random key generation preventing fallback to shared buckets.
- **Least-Privilege Extension Permissions:** Removed unnecessary permissions from `manifest.json`.

### Design System & Two-Tone Theme

- **Swiss Grid Universal 0px Radius:** Implemented universal `*, *::before, *::after { border-radius: 0 !important; }` across all stylesheets.
- **Monochrome Neutral Two-Tone Theme:** High-contrast monochrome palette (`#18181b` light, `#f4f4f6` dark) replacing legacy neon greens.
- **Typography Standardization:** Eliminated all em-dashes in favor of standard hyphens across documentation and UI text.

### Scraper & Runtime Resilience

- **Scoped Stream Queries:** Optimized DOM selector queries in Ultra stream scrapers.
- **Extension Context Invalidation Recovery:** Graceful recovery and user prompts when extension reloads invalidate content script contexts.

### Code Hygiene & Testing

- **Automated Hygiene Script:** Added `scripts/lint-check.js` verifying compilation, Swiss Grid rules, color compliance, JSON validity, and typography.
- **Comprehensive Test Suite:** 34 test suites verifying sync isolation, course matching, syllabus weights, and calendar feeds.

---

## [1.0.0] - 2026-09-28 (Initial Release)

- **3-Tier Hybrid Extraction Pipeline:** Local regex parsing, keyword classification, and OpenRouter Generative AI deep extraction.
- **Academic Quick Links:** Quick access bar for attendance records, marks portal, and degree audit.
- **Syllabus Grade Tracker:** Weight calculation for assignments, quizzes, and exams.
- **Live RFC 5545 WebCal Feed:** Dynamic `.ics` calendar feed for iOS, macOS, Android, and Outlook.
- **Offline-First PWA:** Mobile web companion app with offline caching and background service worker.
