<p align="center">
  <img src="assets/branding/logo.png" alt="Courseboarder Logo" width="128" height="128" />
</p>

<h1 align="center">Courseboarder</h1>

<p align="center">
  <strong>Any university LMS. One calm workspace.</strong><br/>
  <sub>Formerly Blackboarder. Pull deadlines, exam rooms, syllabus weights, released marks, and GPA from Blackboard, Canvas, Moodle, D2L Brightspace, and any custom university portal into your browser, phone, calendar, and widgets.</sub>
</p>

<p align="center">
  <a href="https://courseboarder.pages.dev/"><img src="https://img.shields.io/badge/Website-courseboarder.pages.dev-18181b?style=flat" alt="Website" /></a>
  <a href="https://github.com/yvs1n/courseboarder-extension/releases/latest"><img src="https://img.shields.io/badge/Version-v2.1.4-blue?logo=github&logoColor=white" alt="Version v2.1.4" /></a>
  <a href="https://courseboarder.pages.dev/chrome-extension"><img src="https://img.shields.io/badge/Chrome-Web_Store-18181b?logo=googlechrome&logoColor=white" alt="Chrome Web Store" /></a>
  <a href="https://courseboarder.pages.dev/edge-extension"><img src="https://img.shields.io/badge/Edge-Add--ons-0078D7?logo=microsoftedge&logoColor=white" alt="Microsoft Edge Add-ons" /></a>
  <a href="https://courseboarder.pages.dev/firefox-extension"><img src="https://img.shields.io/badge/Firefox-Add--ons-FF7139?logo=firefoxbrowser&logoColor=white" alt="Firefox Add-ons" /></a>
  <a href="https://courseboarder.pages.dev/companion/"><img src="https://img.shields.io/badge/PWA-Phone_Companion-18181b?logo=pwa&logoColor=white" alt="Phone Companion PWA" /></a>
  <a href="#-development"><img src="https://img.shields.io/badge/Tests-784_Passing-success?logo=vitest&logoColor=white" alt="Vitest 784 Passing" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-52525b" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="https://courseboarder.pages.dev/">
    <img src="assets/store/promo-marquee-1400x560.png" alt="Courseboarder: Any university LMS. One calm workspace." width="100%" />
  </a>
</p>

<p align="center">
  <a href="#-showcase">Screenshots</a> ·
  <a href="#-universal-lms-support">Supported LMSs</a> ·
  <a href="#-install-everywhere">Install</a> ·
  <a href="#-global-grading-scales--target-gpa">Grading Scales</a> ·
  <a href="#-phone-app-calendar-sync--widgets">Phone & Widgets</a> ·
  <a href="#-zero-knowledge-privacy">Privacy</a> ·
  <a href="#-development">Development</a>
</p>

---

**Courseboarder** (formerly Blackboarder) connects directly to your browser session across major university learning platforms, extracts due dates, clock times, exam halls, and syllabus weight rules from English, Arabic, or mixed announcements, imports released grades, and keeps everything synced end-to-end encrypted across Chrome, Edge, Brave, Opera, Vivaldi, Firefox, Safari on iPhone/iPad, a standalone Phone Companion PWA, native calendars, and frosted widgets.

## Showcase

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="assets/screenshots/workspace-overview.png"><img src="assets/screenshots/workspace-overview.png" alt="Courseboarder Calendar, Up Next, Deadlines Queue and White-Default Tuition Alerts" width="100%" /></a><br/>
      <strong>01. Calendar, Deadlines &amp; Tuition Tracking</strong><br/>
      <sub>Live Month Grid &amp; Up Next queue, chronological <code>[Professor Update]</code> reconciliation, Arabic RTL bilingual mirrors, structured summaries, and unified Tuition &amp; Fees cards.</sub>
    </td>
    <td width="50%" valign="top">
      <a href="assets/screenshots/marks-target-gpa.png"><img src="assets/screenshots/marks-target-gpa.png" alt="Courseboarder Marks Tab, Dual SGPA/CGPA, Target Grade Engine and 14 Global Grading Scales" width="100%" /></a><br/>
      <strong>02. Marks, Target GPA &amp; 14 Global Scales</strong><br/>
      <sub>Dual Term SGPA &amp; Cumulative CGPA, exact final exam score targets, automatic LMS grading scheme detection, Best-N-of-M drops, Mark Groups, and transcript import.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="assets/screenshots/universal-lms-courses.png"><img src="assets/screenshots/universal-lms-courses.png" alt="Courseboarder Universal LMS Support, Courses Tab and Portal Learner Wizard" width="100%" /></a><br/>
      <strong>03. Universal LMS &amp; Syllabus Import</strong><br/>
      <sub>Built-in adapters for Blackboard, Canvas, Moodle, and Brightspace, DOM Page Fallback for locked APIs, the 3-step Portal Learner Wizard, and local PDF/DOCX syllabus parsing.</sub>
    </td>
    <td width="50%" valign="top">
      <a href="assets/screenshots/companion-and-widgets.png"><img src="assets/screenshots/companion-and-widgets.png" alt="Courseboarder Encrypted Vault Pairing and Live Phone Companion PWA" width="100%" /></a><br/>
      <strong>04. Phone Companion, Vault &amp; Widgets</strong><br/>
      <sub>Zero-knowledge AES-256-GCM vault (<code>CBD-</code> keys; legacy <code>BBS-</code> kept working), QR-paired offline Phone PWA, WebCal <code>.ics</code> feeds, and Windows, macOS, iOS, and Android widgets.</sub>
    </td>
  </tr>
</table>

---

## Universal LMS Support

Courseboarder evaluates your portal automatically so built-in LMS platforms work out of the box and any custom campus portal can be taught once and remembered permanently:

| Platform | Automatic Capabilities | Fallback &amp; Extras | Guide |
| :--- | :--- | :--- | :--- |
| **Blackboard Learn &amp; Ultra** | Stream REST API, course announcements, gradebook v1/v2 &amp; `/ultra/grades` scraping, XSRF token handling, Banner exam &amp; transcript scans | Optional Ultra Dark Mode, course color painter, Activity Stream course/type filters | [courseboarder.pages.dev/blackboard](https://courseboarder.pages.dev/blackboard/) |
| **Canvas LMS** | Enrolled courses, Canvas Planner items, assignments, announcements, inline &amp; course grading standards | Automatic pagination, DOM page extraction when campus REST permissions are restricted | [courseboarder.pages.dev/canvas](https://courseboarder.pages.dev/canvas/) |
| **Moodle** | Core calendar events, assignments, quizzes, and course modules across university themes | Built-in DOM page scanner automatically handles classic &amp; custom Moodle themes | [courseboarder.pages.dev/moodle](https://courseboarder.pages.dev/moodle/) |
| **D2L Brightspace** | Course enrollments, Valence/LE content &amp; upcoming deadlines, Brightspace grade schemes (`Ranges`) | Seamless DOM fallback for restricted institutional endpoints | [courseboarder.pages.dev/brightspace](https://courseboarder.pages.dev/brightspace/) |
| **Custom Portals (Portal Learner)** | **Launch Portal Learner** observes your logged-in portal in 3 guided steps to confirm courses, deadlines, and marks | Saves a reusable declarative `SiteRecipe` evaluated ahead of built-in adapters every semester | [courseboarder.pages.dev/universities](https://courseboarder.pages.dev/universities/) |

---

## Global Grading Scales & Target GPA

Students use dozens of different grading systems worldwide. Courseboarder handles them without tedious manual setup:

- **Automatic LMS Grading Scheme Detection:** During scans on Canvas (`grading_scheme` / `grading_standards`), Blackboard (`/gradebook/schemas`), Brightspace (`/grades/schemes/`), and Moodle letter pages, Courseboarder reads your institutional letter cutoffs automatically whenever exposed by your portal.
- **14 Global Grading Archetypes:** Pick directly in **Settings &gt; General** or onboarding:
  - US / North America 4.0 (`+/-`, A 93%), 4.0 Plus/Minus (A 90% · AUC, AUB, ZU), 4.0 Half-Step (A 90%, B+ 85% / 3.5 · UOS, QU), 4.0 High-Bar (A 95% · AURAK), Flat 4.0 (90/80/70/60), and 4.3 Extended Scale (`A+ = 4.3`)
  - Canada 4.0 (Ontario, 50% pass) &amp; Saudi 5.0 Unified (`A+ 95 -> 5.0` · KSU, KAU, KKU, IAU)
  - UK Honours (70/60/50/40 · UH-GAF, BUE, BUiD), Europe ECTS (`A-F -> 4.0` eq.), and German / GUC System (`50%` pass)
  - Australia 7.0 (`HD 85 -> 7.0`), Australia 4.0 eq., and Percentage `0-100%`
  - Plus dedicated Undergraduate &amp; Postgraduate toggles and university presets.
- **Paste Any Scale:** Click **Paste Scale** in **Settings &gt; General** and drop in rows copied straight from your syllabus or handbook (e.g. `A+ 95-100 5.0`).
- **Dual SGPA / CGPA & Target Calculator:** Compute exact percentages needed on remaining exams or coursework to hit your target course letter, Term SGPA, or scholarship Cumulative CGPA, with Best-N-of-M drops, hierarchical **Mark Groups**, bonus points, archived semesters, and Official Final Grade overrides.
  - Explore interactive examples at [courseboarder.pages.dev/gpa-calculator](https://courseboarder.pages.dev/gpa-calculator/).

---

## Key Capabilities

- **Bilingual Offline Extraction (EN / العربية / Mixed):** Built-in local parser extracts assessments, due dates, explicit times, rooms, and syllabus weights with zero AI keys required. Switch **App Language** between English (LTR) and Arabic (RTL) in one click; every extracted or edited task maintains a synced bilingual mirror (`task.ar`).
- **Chronological Professor Update Reconciliation:** Follow-up posts merge onto existing deadlines (`[Professor Update]`), updating rooms, weights, and postponed dates without duplicating tasks or letting older notes overwrite newer ones.
- **Rulebook Triage &amp; Hidden Items:** Automatically routes non-applicable items (completed/superseded makeup exams, completed extensions, exhausted quota extras, dated post-exam review sessions) into **Hidden (N)** so GPA, calendars, alerts, and feeds stay clean while keeping details searchable for reference or sharing. Toggle **Include hidden deadlines** for widgets independently.
- **Tuition &amp; Financial Deadlines:** Track tuition installments, registration deposits, and fees from university payment schedules or manual entries in Calendar, Up Next, Deadlines, WebCal feeds, and notifications without affecting GPA calculations. Customize one unified fee badge and border color in the Payments view (defaults to crisp `#ffffff`).
- **Local PDF / Word Syllabus Import:** Drop any course syllabus `.pdf` or `.docx` in **Courses &gt; Import File** to extract class days, rooms, credit hours, assessment weights, and Best-N-of-M quiz/lab drop rules completely on-device.
- **Extension Quick Actions &amp; Side Panel:** Use the popup or native Browser Side Panel (`Settings > General > Open in Side Panel`) with shared keyboard shortcuts (`Alt+B` quick scan) and Debug Stick inspection tools for troubleshooting.

---

## Zero-Knowledge Privacy

Courseboarder does **not** require email accounts, passwords, or institutional credentials:

- **End-to-End AES-256-GCM Encryption:** Pairing devices derives a 256-bit AES-GCM vault key via HKDF-SHA256 from your random 130-bit secret Sync Key (`CBD-` prefix plus 26 characters; legacy `BBS-` keys remain 100% supported). Tasks, courses, marks, payments, and shared UI preferences are encrypted on-device before leaving your browser or phone.
- **Private Credentials Stay Local:** Your university portal session cookies, passwords, and optional AI provider API keys stay strictly on your device.
- **Web Push &amp; Calendar Access Control:** Read more in [Privacy Policy](https://courseboarder.pages.dev/privacy.html) and [Terms of Use](https://courseboarder.pages.dev/terms.html).

---

## Install Everywhere

All data, courses, marks, and Sync Keys remain intact across store upgrades and manual refreshes.

| Platform / Browser | Recommended Install Route | Release Archive / Alternative |
| :--- | :--- | :--- |
| **Google Chrome, Brave, Opera, Vivaldi** | [Chrome Web Store](https://courseboarder.pages.dev/chrome-extension) (automatic updates) | Unpacked ZIP: [`blackboarder-extension.zip`](https://github.com/yvs1n/courseboarder-extension/releases/latest) |
| **Microsoft Edge** | [Microsoft Edge Add-ons](https://courseboarder.pages.dev/edge-extension) (automatic updates) | Also installs cleanly via [Chrome Web Store](https://courseboarder.pages.dev/chrome-extension) |
| **Mozilla Firefox (Desktop &amp; Android)** | [Firefox Add-ons (AMO)](https://courseboarder.pages.dev/firefox-extension) (automatic updates) | Unpacked / mobile ZIP: [`blackboarder-android-firefox.zip`](https://github.com/yvs1n/courseboarder-extension/releases/latest) |
| **iPhone &amp; iPad Safari** | Free **Userscripts** app + [`blackboarder.user.js`](https://courseboarder.pages.dev/blackboarder.user.js) + [Phone Companion PWA](https://courseboarder.pages.dev/companion/) | Add the Companion PWA to Home Screen via Safari Share |
| **Android Browsers** | [Firefox for Android](https://courseboarder.pages.dev/firefox-extension), Microsoft Edge, or Quetta + [Phone Companion PWA](https://courseboarder.pages.dev/companion/) | Built-in Web Push deadline &amp; class reminders |

For unpacked developer-mode installation and the one-time in-place auto-updater (`update.bat` on Windows / `sh update.sh` on macOS &amp; Linux), see [Installing Courseboarder](docs/INSTALL_EXTENSION.md).

---

## Phone App, Calendar Sync &amp; Widgets

1. **Phone Companion PWA:** Open [courseboarder.pages.dev/companion](https://courseboarder.pages.dev/companion/) on iOS or Android and tap **Scan QR** to pair with **Settings &gt; Sync** in the extension (or copy your Phone Pairing Link).
2. **Native Calendar Feeds (RFC 5545 `.ics`):** In **Settings &gt; Calendar**, copy your private subscription URL for **Apple Calendar**, **Google Calendar**, or **Outlook**:
   ```text
   webcal://courseboarder.pages.dev/feed.ics?key=CBD-XXXXXXXXXXXXXXXXXXXXXXXXXX
   ```
3. **Lock Screen &amp; Desktop Widgets:**
   - **Windows 10 / 11:** Download `BlackboarderWidget.exe` from the [Latest Release](https://github.com/yvs1n/courseboarder-extension/releases/latest) and paste your Sync Key for an offline-cached, self-updating desktop &amp; lock-screen widget.
   - **macOS:** Configure the 1-line dynamic desktop widget setup directly under **Settings &gt; General**.
   - **iPhone &amp; iPad:** Use the **Scriptable** home/lock-screen frosted widget setup in the Companion App (`widgets/ios/`).
   - **Android:** Pin a live Web Widget card or import the **KWGT** preset (`widgets/android/`).
   - Full walkthrough: [courseboarder.pages.dev/calendar-sync](https://courseboarder.pages.dev/calendar-sync/).

---

## Development

Prerequisites: **Node.js 22+** and **npm**.

```bash
git clone https://github.com/yvs1n/courseboarder-extension.git
cd courseboarder-extension
npm ci
npm run build         # compiles extension (dist/), store builds (build/store, build/firefox), and desktop/companion assets
npx tsc --noEmit -p . # TypeScript verification
npm run lint          # type, style, 0px CSS border-radius, typography, and version-sync checks
npm test              # Vitest unit & integration test suite
```

### Architecture Map

How the extension popup/side panel, page scrapers, Universal LMS adapters, rulebook engine, phone companion core, and encrypted cloud sync fit together:

<p align="center">
  <a href="assets/screenshots/architecture-overview.png">
    <img src="assets/screenshots/architecture-overview.png" alt="Courseboarder System Architecture Overview" width="100%" />
  </a>
</p>

<details>
<summary>Inspect inside the Browser Extension &amp; Userscript module</summary>
<p align="center">
  <a href="assets/screenshots/architecture-extension.png">
    <img src="assets/screenshots/architecture-extension.png" alt="Courseboarder Browser Extension &amp; Userscript Architecture" width="100%" />
  </a>
</p>
</details>

### Project Structure

```text
courseboarder-extension/
|-- src/
|   |-- adapters/     Universal LMS adapters (Blackboard, Canvas, Moodle, Brightspace, Portal Learner)
|   |-- core/         Course engine, syllabus weight rules, 14 global scales, payments, semesters, i18n
|   |-- rulebook/     Hierarchical applicability (B5) & grade allocation rules (B6)
|   |-- engine/       Local EN/AR deadline extraction & optional AI confirmation/translation layer
|   |-- scan/         Unified LMS API readers, auto-scan throttling, and shared scan pipeline
|   |-- background/   Chrome/Firefox service worker (HTTP scanner, Portal Learner, notifications, sync)
|   |-- content/      Active-tab scraper, floating Scan button, Ultra dark theme, filters, course colors
|   |-- popup/        Browser popup & Side Panel UI (Calendar, Deadlines, Marks, Courses, Payments, Settings)
|   |-- userscript/   iOS/iPadOS Safari Userscripts scanner + Companion vault bridge
|   |-- mobile/       Phone Companion core engine (window.BBCore)
|   `-- utils/        Vault cryptography, sync merging, GPA math, calendar feed helpers, and local storage
|-- public/           Manifest V3 definition and browser permissions
|-- widgets/          Windows (.NET C#), macOS, iOS Scriptable, and Android KWGT widget implementations
|-- updater/          Optional in-place ZIP / git-clone updater helpers (update.bat / update.sh)
|-- assets/           Shared branding logos, extension icons, bundled Inter fonts, store graphics, and screenshots
|-- docs/             Installation instructions, design system spec, privacy & terms documentation
`-- tests/            Comprehensive Vitest test suite covering extraction, GPA, rules, LMS adapters, and sync
```

---

## Changelog &amp; Support

- **Release Notes:** Full readable version history at [courseboarder.pages.dev/changelog](https://courseboarder.pages.dev/changelog/) and [CHANGELOG.md](CHANGELOG.md).
- **Questions &amp; University Requests:** Browse [FAQs](https://courseboarder.pages.dev/#faq) or submit a grading scale / university portal request via [courseboarder.pages.dev/#contact](https://courseboarder.pages.dev/#contact).

## License

Licensed under the [MIT License](LICENSE). Built by [Yassin Ragab](https://yassinr.me).
