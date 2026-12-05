# DayLoop v1.2.0 — Build 16

Branch: build-16, based on main (6b8022a). Android version code floor: 31.
Status: development candidate; no deployment, tag, release or merge.

## Changes
- Seven-day combined habit chart, selectable series/details, floating tooltips and mobile chart scrolling.
- Improved swipe navigation without stealing gestures from controls or overlays.
- Shared rich block editor for task notes and regular notes; new project pages are linked by project ID and open their exact editor. Legacy unlinked pages are preserved.
- Share the startup profile request with the workspace; deduplicate in-flight requests; show the Google account chooser on web and Android.
- Add accounts, switch between saved accounts, and remove saved sessions. The Firebase SDK owns credentials; native SQLite caches and query clients remain account-scoped. Flush pending note drafts before switching.
- Settings entry to the separately key-gated admin workspace, with CORS allowance for its existing key header.
- Reminders carry account ownership; avoid clearing the schedule while notification data is still loading.
- Permanent deletion requires typed DELETE and recent Firebase reauthentication. Backend identifies the owner from the verified token, atomically deletes workspace records and sync history, blocks deleted-UID recreation, and queues attachment/Firebase cleanup with retries. The device attempts to clear its local database and reminders after acceptance.

## Deployment review (before merge)
- Back up the production PostgreSQL database and attachment storage. Migrations 012 and 013 add project-note relationships and account-deletion state; the startup migration runner serializes execution. Test against staging first.
- Account deletion is unavailable unless the backend has FIREBASE_ADMIN_CREDENTIALS_JSON containing a valid service-account JSON for the configured Firebase project with permissions to read/delete Firebase users. Configure this only as a server-side secret, never in the frontend, repository or APK. The deletion worker is activated when configured. Confirm deletion with disposable staging accounts only. Completed deletion keeps a minimal hashed UID tombstone to reject old tokens; backups expire according to the deployment's retention policy.
- Verify Firebase Android OAuth configuration and the existing release signer. Confirm Android version code is strictly greater than the published APK. Do not publish from this branch.
- Test Android Google selection, saved accounts, offline sync, reminders, back/swipe gestures and local cache deletion on a physical device before releasing. Other devices' offline caches are not remotely erased while disconnected; account access is rejected by the server on reconnect.
- Startup optimization avoids redundant profile requests; real cold-start timing has not been benchmarked.

## Local validation
- TypeScript typecheck and production web build: passed.
- Backend: 17 tests passed on an isolated PostgreSQL 17 cluster, including project owner isolation, account deletion guard, cascades, tombstone, and retry. All migrations applied; a second run applied none. No production data used.
- Mobile sync: 11 tests passed.
- Playwright: 18 existing/Build 16 regression tests passed together; the additional Firebase-mocked account-switch test passed separately (19 total).
- Native Android Java compilation: passed (Gradle compileDebugJavaWithJavac, 95 tasks). No physical device was connected; APK installation and live Android behavior are not verified. Firebase calls in automated auth tests are mocked; live Firebase account deletion and switching remain staging acceptance checks.
- No credentials or production records were committed.

## Release checklist
- [x] Web typecheck and build
- [x] Backend tests and isolated migrations
- [x] Mobile sync unit tests
- [x] Browser regression and account switch tests
- [x] Android Java compilation
- [ ] Live Firebase staging acceptance
- [ ] Android physical-device acceptance
- [ ] Review and approve pull request
