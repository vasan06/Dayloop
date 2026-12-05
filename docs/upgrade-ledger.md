# DayLoop corrective upgrade ledger

## Baseline audit
- Latest real published GitHub release: v1.2.0, published 2026-12-05T08:37:05Z, code 31. Tag and main both point to 4c9f37b. Previous stable tag v1.1.3 is 6b8022a. Start from main to preserve already deployed schema changes and account functionality; do not reset database or revert wholesale. Branch fix/v1.3.0-corrective-upgrade; target code 32, build 17. Android Gradle derives versions from release.json; package com.dayloop.app and signing unchanged.
- PR 38 (d04a829) changed 38 files, including shared Notes editor, project links, auth, account switching/deletion, reminders, chart CSS, gestures, migrations 012/013. No tracker or habit page redesign was in that diff. Owner's physical device findings override prior automated completion claims. No physical device proof for this corrective branch yet.
- React/TypeScript frontend, custom SVG charts, CSS tokens and responsive Shell; FastAPI features for accounts/profile, habits, notes, trackers, notifications, projects/tasks, finance/admin; PostgreSQL and native SQLite. Android Capacitor wrapper uses native Java updater, Google sign-in, Gradle. Further per-item root-cause audit required.
- Tracker history: older 738331c implementation exposed number/duration/boolean, unit, target, frequency, sparkline, prior entry notes, create/edit/archive, record. Later d1aa5d9 added historical edit. Full historical feature audit still needed for item 9.
- Testing must distinguish browser test fixtures from physical Android or live Firebase; no real accounts or production database touched.

## Item status
| Item | Status | Evidence / root cause |
|---|---|---|
| 1 Update logo | Needs physical device | Four browser acceptance tests passed at 360/412px light/dark; eight screenshots captured; native compile passed. |
| 2 Streak history | Browser verified | One expandable habit row; 4 mobile viewport tests, 3 streak unit tests, 4 screenshots. Physical device pending. |
| 3 Habit heatmap | Browser checked | Heatmap spacing and grid scoped to habit history; history/list regression passed; screenshot captured. |
| 4 Reminder resolution | Backend verified | Filter resolved source records and pending reminders; preserve later habit occurrences. Fresh PostgreSQL integration test passed; native delivered alerts need device review. |
| 5 Notes | Browser verified | Task and project share block editor; linked project notes can open in-place; task save and project open tests passed. |
| 6 Swipe | Browser verified | Swipe across workspace destinations while retaining existing primary tab order; horizontal and vertical gesture regression passed. |
| 7 Tour logo | Implemented | Tour logo animation respects reduced motion; typecheck and build pass; dedicated visual test pending. |
| 8 Account deletion | Needs live validation | Reauthentication and typed confirmation retained; attempt all local cleanup steps after server acceptance. Backend deletion tests pass; production Firebase Admin configuration and real-device cleanup unverified. |
| 9 Trackers | Browser checked | Number, Yes/No and duration; frequency, unit and target creation fields restored; previous-entry edit test passed. Full historic feature parity not independently established. |
| 10 Finance header | Browser checked | Transaction controls wrap/stack at narrow widths; finance month regression passed. |
| 11 Themes | Browser verified | Forest, Lavender, Terracotta, Slate, Rosewood, Sandstone paired light/dark presets; persistence and dark-mode distinction tested. |
| 12 Project banners | Browser checked | Searchable covers with restored classic/generated options and legacy preview class; 163 existing icon tiles and cover selection tested. |
| 13 Habit modes | Browser verified | Persistent cards/list selector with retained habit actions and progress; reload test passed. |
| 14 Tasks | Implemented | Priority classes and explicit overdue label; typecheck/build passed; dedicated visual acceptance pending. |
| 15 Calendar | Implemented | Chronological combined event/task agenda with due times and task links; typecheck/build passed; dedicated agenda test pending. |
| 16 Account menu | Implemented | Account popover includes switch-account shortcut to saved sign-ins. Existing account isolation test passes; full design review pending. |
| 17 Charts | Browser verified | Responsive measured chart SVGs remove forced horizontal scroll; seven-day chart and interaction regressions passed. |
| 18 Android insets | Needs physical device | Use Capacitor SystemBars appearance and safe-area injection; Capacitor sync and Android Java debug compile passed; physical device pending. |
| 19 Startup | Build verified | Lazy project appearance picker, theme before render. Main JS bundle 652 to 586.47 kB approx; no real startup timing benchmark. |

## Per-item evidence

### Item 1 - Update notification on the logo
- Root cause: AndroidUpdate independently rendered a fixed top-right button after dismissal, and opened an update modal automatically for ordinary releases.
- Changed: AndroidUpdate.tsx (shared state, persistent availability and explicit download/verify/install phases), App.tsx (provider), ReleaseInfo.tsx (existing logo dot/anchored popover), release-info.css and quality.css (position and touch targets), DayLoopUpdaterPlugin.java (verification progress event only), release.json (version bump), corrective-item-1.spec.ts (browser acceptance tests).
- Preserved existing GitHub metadata checks, native checksum/package/signing verification, APK install permission checks and mandatory-update modal for releases requiring one. Ordinary update availability never covers the header. Package name and signing config unchanged.
- Evidence: docs/screenshots/item-1-{360,412}-{light,dark}-{dot,popover}.png (8 actual Chromium renders, native bridge and API fixtures). Four tests assert header button hit targets, panel version text, persistence after dismissal, download failure/retry, verification, ready/install states, removal after installed version changes, and mandatory update policy. Direct image inspection through Desktop Commander was denied by its allowed-directory configuration; screenshots were captured and layout/interactivity assertions passed but no independent visual inspection or physical-device run was performed.
- Validation: typecheck and production web build passed; 23 browser tests and 11 sync tests passed before final mandatory-policy/current-version test additions. Final typecheck, production build and 4 targeted tests passed after those changes. 17 backend tests passed against a fresh isolated PostgreSQL 17 database (unchanged backend). Android Java compile passed; no production-signed APK, real phone install, live updater download, or new-theme checks completed. No frontend lint script in package.json. Existing large-bundle warning remains.
- Status: Needs physical device. Subsequent corrective changes are tracked below. Do not treat physical Android acceptance as complete.

### Item 2 - Streak overview
- Removed duplicate habit chart/list/disclosure; one row per habit with current/best counts, expandable daily history, 30/90/all period controls, explicit status and run markers. API adds per-habit schedule and best streak; missed dates before first input included. Existing schedule history is not reconstructed.
- Typecheck passed; 3 backend tests and 6 existing browser regressions passed. Four new viewport/theme browser tests passed after correcting locale-sensitive selectors. Screenshots item-2-*.png captured, independent visual review pending.

## Consolidated corrective candidate validation
- All 19 screenshot-listed areas have implementation changes. This is not a claim of complete original-spec parity or all acceptance criteria. The full earlier pasted specification was not retrievable in the current session; six palette names and the account-menu shortcut approach were selected as practical implementations.
- Final frontend typecheck and production build passed. 27 full-suite browser tests passed; four additional targeted browser tests passed (31 total). 21 backend tests passed on a newly initialized isolated PostgreSQL database. 11 mobile-sync unit tests passed. Capacitor sync and Gradle :app:compileDebugJavaWithJavac passed with Android SDK 36/JDK 21.
- Screenshots refreshed for items 1/2; added theme and habit screenshots. Layout assertions and browser interactions are automated; independent visual inspection not performed.
- Main JS chunk 586.47 kB (181.25 kB gzip), compared with prior approximately 652 kB (204 kB gzip). The >500 kB warning persists. No actual cold-start timing measured.
- Physical phone acceptance, signed APK installation, live updater, production account deletion and native notification delivery remain unverified. Keep PR #39 draft until reviewed. No merge, deployment or release.
