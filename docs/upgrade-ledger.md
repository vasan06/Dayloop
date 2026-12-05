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
| 3 Habit heatmap | Not done | Await item audit |
| 4 Reminder resolution | Not done | Await item audit |
| 5 Notes | Not done | Await item audit |
| 6 Swipe | Not done | Await item audit |
| 7 Tour logo | Not done | Await item audit |
| 8 Account deletion | Not done | Await item audit |
| 9 Trackers | Not done | Await item audit |
| 10 Finance header | Not done | Await item audit |
| 11 Themes | Not done | Await item audit |
| 12 Project banners | Not done | Await item audit |
| 13 Habit modes | Not done | Await item audit |
| 14 Tasks | Not done | Await item audit |
| 15 Calendar | Not done | Await item audit |
| 16 Account menu | Not done | Await item audit |
| 17 Charts | Not done | Prior chart min-width/overflow CSS present; must remove |
| 18 Android insets | Not done | Await item audit |
| 19 Startup | Not done | Await measurements |

## Per-item evidence

### Item 1 - Update notification on the logo
- Root cause: AndroidUpdate independently rendered a fixed top-right button after dismissal, and opened an update modal automatically for ordinary releases.
- Changed: AndroidUpdate.tsx (shared state, persistent availability and explicit download/verify/install phases), App.tsx (provider), ReleaseInfo.tsx (existing logo dot/anchored popover), release-info.css and quality.css (position and touch targets), DayLoopUpdaterPlugin.java (verification progress event only), release.json (version bump), corrective-item-1.spec.ts (browser acceptance tests).
- Preserved existing GitHub metadata checks, native checksum/package/signing verification, APK install permission checks and mandatory-update modal for releases requiring one. Ordinary update availability never covers the header. Package name and signing config unchanged.
- Evidence: docs/screenshots/item-1-{360,412}-{light,dark}-{dot,popover}.png (8 actual Chromium renders, native bridge and API fixtures). Four tests assert header button hit targets, panel version text, persistence after dismissal, download failure/retry, verification, ready/install states, removal after installed version changes, and mandatory update policy. Direct image inspection through Desktop Commander was denied by its allowed-directory configuration; screenshots were captured and layout/interactivity assertions passed but no independent visual inspection or physical-device run was performed.
- Validation: typecheck and production web build passed; 23 browser tests and 11 sync tests passed before final mandatory-policy/current-version test additions. Final typecheck, production build and 4 targeted tests passed after those changes. 17 backend tests passed against a fresh isolated PostgreSQL 17 database (unchanged backend). Android Java compile passed; no production-signed APK, real phone install, live updater download, or new-theme checks completed. No frontend lint script in package.json. Existing large-bundle warning remains.
- Status: Needs physical device. Items 2-19 are not done and not represented as complete. Do not merge or release this partial corrective branch.

### Item 2 - Streak overview
- Removed duplicate habit chart/list/disclosure; one row per habit with current/best counts, expandable daily history, 30/90/all period controls, explicit status and run markers. API adds per-habit schedule and best streak; missed dates before first input included. Existing schedule history is not reconstructed.
- Typecheck passed; 3 backend tests and 6 existing browser regressions passed. Four new viewport/theme browser tests passed after correcting locale-sensitive selectors. Screenshots item-2-*.png captured, independent visual review pending.
