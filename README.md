# DayLoop

**DayLoop** is a personal workspace for tasks, habits, projects, notes, trackers, and money. It runs on the web and on Android, with an unsigned Windows preview, where core workspace data and pending edits can be kept offline.

> For Android, get the [latest signed APK and release notes](https://github.com/vasan06/Dayloop/releases/latest). Install updates over your existing app instead of uninstalling it.

## Product

| Area | Current experience |
| --- | --- |
| Landing and accounts | Public landing, sign-in/sign-up, Firebase email/password and Google web sign-in, account onboarding and profile |
| Dashboard | Daily overview, shortcuts, progress indicators, activity heatmap |
| Tasks | Task lists, details, status, priority, subtasks, project assignment and dependencies |
| Projects | Projects, task organisation, project details and custom banners |
| Habits | Scheduled check-ins with saved comments, measurable inputs and streak history |
| Calendar | Events with completion and deletion actions |
| Notes | Editable pages and typed knowledge blocks |
| Finance | Editable transactions, paginated ledger, Cash and UPI, spending breakdowns, budgets and savings goals |
| Trackers | Custom measurements and monthly tap-to-edit history |
| Analytics | Progress visualisations and activity heatmaps |
| Settings | Workspace, appearance, account preferences and release history |
| Admin | Verified-owner analytics, member and feedback tools, audited record changes |
| Media | Device-local originals, task/note links and portable local media backups |

See [Admin workspace](docs/admin-workspace.md) for owner provisioning. Choose a device folder for local media on Android and supported web browsers. Other browsers keep imports in local browser storage; export a backup before clearing site data. Existing Drive originals are untouched and listed under **Settings → Storage → Export older attachments**.

**Optional Google Drive copies.** Local stays the default. To enable manual transfers, configure the Drive API and a Google OAuth web client on the backend. Register the exact HTTPS `/api/v1/drive/callback` URL, set `DAYLOOP_DRIVE_CLIENT_ID`, `DAYLOOP_DRIVE_CLIENT_SECRET`, `DAYLOOP_DRIVE_REDIRECT_URI`, and a Fernet `DAYLOOP_DRIVE_ENCRYPTION_KEY`, then apply migrations. Do not log query strings for the OAuth callback. Users connect their own Drive in **Settings → Storage**, then choose what to copy or re-import from Media Library. DayLoop uses the narrow `drive.file` scope and lists only copies created by this feature. It does not scan the rest of Drive, sync files, or delete remote copies. Disconnecting does not remove any files. Large imports need a device folder (Android or a compatible browser).

## Architecture

```text
frontend/ ─ React 19, TypeScript, Vite, React Router, TanStack Query
     │      └─ shared web UI, pages, Firebase web auth, CSS
     ├─ Browser / PWA
     └─ mobile/ ─ Capacitor Android shell and GitHub Actions APK
                     │
                     ▼
backend/ ─ Python FastAPI API (Firebase token verification)
     │
     ├─ PostgreSQL (application records)
     ├─ Device media folder or local browser storage (no cloud upload)
     └─ Optional PostgreSQL-backed reminder worker
```

PostgreSQL remains the server-side source of truth; Android uses local SQLite for offline workspace data and queued changes. Redis, MongoDB and AWS are not required. Browser and mobile clients **never connect directly to PostgreSQL**. The backend stays independently running and reachable; packaging an APK does not host the backend.

## Repository layout

```text
frontend/                 React SPA, layouts, routes, feature pages, hooks and styling
backend/                  FastAPI, migrations, models, services, tests and worker
mobile/                   Capacitor config, Android build dependencies and mobile guidance
.github/workflows/        Signed Android APK CI and release publishing
scripts/publish_android.py  GitHub Releases publisher
release.json               Product version and release notes
docs/                     Additional engineering documents
.env.example              Documented local configuration placeholders (no secrets)
README.md                 Project and setup documentation
```

## Local web development

Prerequisites: Node.js/npm, Python, PostgreSQL, Git. PostgreSQL 17 is suitable.

1. Create a dedicated PostgreSQL role and database. Use your own strong local password.
2. Copy `.env.example` to `.env`; set `DAYLOOP_ENV=development` and replace the production placeholders with your local `DATABASE_URL`, CORS origins, and API settings.
3. Create `backend/.venv`, install `backend/requirements.txt`, and apply the existing SQL migrations using the documented backend migration command.
4. Copy `frontend/.env.example` to `frontend/.env`, then configure the Firebase **web client** keys if using Firebase.
5. From the repository root run:

```bash
npm ci
npm run dev
```

The launcher (`python backend/app.py`) runs Vite and FastAPI and streams their logs in one terminal. Web UI: `http://127.0.0.1:5173`; API: `http://127.0.0.1:8000`; API docs: `http://127.0.0.1:8000/docs`.

In local-only development you can use the development identity if explicitly enabled. **Never expose a development-auth API to the public internet.**

## Android installation and in-app updates

DayLoop shares its React frontend between web and Capacitor Android. APK distribution uses GitHub Releases rather than Supabase Storage, keeping update traffic separate from the application database and Render API.

### First installation (one time)

1. Open [GitHub Releases](https://github.com/vasan06/Dayloop/releases/latest) and download `DayLoop.apk`. No ZIP extraction is necessary.
2. Follow Android’s installer prompts. If DayLoop is already installed, update it in place.
4. Install over the existing app if its application ID and signing certificate match and the new version code is higher. Otherwise, back up or sync all local data before considering a one-time reinstall.

### Future updates

The updater-enabled Android app checks the public GitHub release API at launch and on resume, with a six-hour in-session polling interval. When a newer compatible version is advertised, it presents release notes and an Update now button. Android may require permission to install from DayLoop and a system installer confirmation. Compatible upgrades preserve application storage; the updater does not clear storage or sign users out. Actual upgrade data preservation still requires device testing.

### CI and publishing

Only pushes to main that change `release.json` (or an explicit manual run) enter the Android publisher. Native dependency, source and web changes still run regular CI without publishing. A main-only preflight checks release/tag availability and monotonic version codes before costly checks or packaging; an already-published version is a successful no-op. Draft/orphaned tags and failed lookups stop early. A deliberate release builds the React app, syncs Capacitor, compiles the signed internal APK, and verifies package identity, version and certificate. The publisher creates a draft release, uploads DayLoop.apk and update.json, verifies the uploaded APK hash, and publishes the release last. Manually dispatched non-main builds produce an artifact only. Artifact retention is three days.

The publisher requires a public release repository for token-free downloads. The workflow uses its built-in GitHub token; no Supabase updater bucket, table or service-role credential is required.

### GitHub configuration

- Repository variables: DAYLOOP_API_URL (HTTPS ending in /api/v1), VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_APP_ID, and optional Firebase client variables.
- Existing repository secret: DAYLOOP_ANDROID_DEBUG_KEYSTORE_BASE64. Preserve and privately back up the exact signing keystore.
- Optional secret: FIREBASE_ANDROID_JSON_BASE64 for the Android Firebase client configuration.
- Optional variable: DAYLOOP_VERSION_OFFSET, a fixed offset added to GITHUB_RUN_NUMBER when necessary to ensure new build codes exceed every previously distributed version. Do not reduce the offset. The user-facing build is release.json build; androidVersionCode is separate and must increase for APK upgrades.

The application ID is com.dayloop.app. Do not change the signing key or application ID for routine updates. CI uses release.json for product metadata and preserves the semantic product version and generates the Android version code from the workflow run number plus the configured offset. The native updater verifies SHA-256, package identity, signing certificate and increasing version code before invoking Android's installer. Downloads are limited to HTTPS and approved GitHub hosts, with a 100 MiB APK limit.

### Release verification checklist

- Confirm CI package/version/certificate checks and release asset upload succeed.
- Install the first updater-enabled APK, then publish a higher-version test build.
- Verify update discovery, permissions, download interruption, incorrect checksum rejection, signature mismatch rejection and downgrade prevention.
- Confirm existing local and synced records survive the in-place update.
- Do not treat a successful web build as proof of native behavior.

### Android limitations and prerequisites

- **Backend/database:** Keep your current Python API and PostgreSQL; however, both must be available to the phone through a reachable API endpoint. `localhost` on Android means the Android device, not your PC. Backend CORS must allow the Android WebView origin as appropriate.
- **Firebase:** Enable Google as a sign-in provider and register the APK signing certificate fingerprints for `com.dayloop.app` in the existing Firebase project. Android obtains a Google ID token through the native account picker and exchanges it with the Firebase Web SDK. See the [mobile configuration guide](mobile/README.md#api-and-firebase).
- **Native behavior:** Browser notifications, push, notification actions while closed, attachment pickers, deep links, back navigation and offline data sync need device verification or Capacitor/native integrations. Do not promise their native behavior solely from a successful APK build.
- **Configuration:** Android compiled assets must use `VITE_API_URL` pointing to HTTPS. App frontend build settings are publicly extractable from an APK; they must not contain secrets.
- **Development:** See [mobile/README.md](mobile/README.md) for local Android commands and the native build lifecycle.

## Authentication and data security

Firebase Authentication verifies users in production; FastAPI verifies Firebase ID tokens and authorizes access to application records. Store Firebase Admin credentials and `DATABASE_URL` **only on the API host**. Keep `.env`, service-account JSON, Android keystores and secrets untracked. Client-side Firebase app configuration is not equivalent to backend administrator credentials.

## Render, Supabase and legacy data cutover

`render.yaml` hosts only the FastAPI backend. Configure its `DATABASE_URL` with a PostgreSQL connection string and `sslmode=require` (or stronger); production rejects a database URL without TLS. Set `FIREBASE_PROJECT_ID=dayloop-a5c00`, `DAYLOOP_ENV=production`, `DAYLOOP_AUTH_MODE=firebase`, the verified owner email in `DAYLOOP_ADMIN_OWNER_EMAIL`, and `CORS_ORIGINS` containing the web origin and `https://localhost` for Android. Keep database credentials and service-account secrets out of `VITE_*` and APK settings. Set web `VITE_API_URL` and GitHub Actions `DAYLOOP_API_URL` to the public HTTPS Render URL ending in `/api/v1`. The actual Render URL must be supplied after service creation.

Run `python -m app.db.migrate` from `backend` against staging first; the runner records applied migration filenames and skips them on rerun. Before any legacy import, export every device's pending edits and conflicts, make a separate SQLite backup, and preserve both originals and exports. Use `python -m app.db.import_sqlite SOURCE.sqlite BACKUP.sqlite` for backup and inventory, then use a fresh backup path with `--apply` only against staging. The importer rolls back on conflicting rows and verifies imported counts and Firebase UIDs. Compare relationships and authenticated records against the source before production cutover. Mobile SQLite and its legacy queue remain installed until this per-device reconciliation is complete; removing the dependency now risks losing unsent edits. PostgreSQL backup and recovery should use the project's supported database backup or `pg_dump`/`pg_restore` procedures, verified with a staging restore before cutover.

The daily `DayLoop service health` GitHub Actions workflow checks public health and admin-key-protected database readiness with bounded retries for cold starts. Set GitHub variable `DAYLOOP_API_URL` and secret `DAYLOOP_ADMIN_KEY` to match the backend. Optional `DAYLOOP_DB_WARN_BYTES` emits a database-size warning. GitHub Actions failure alerts report outages; the workflow does not keep the service awake or prevent provider quota and inactivity limits. The frequent Render wake check runs only when repository variable `DAYLOOP_WAKE_ENABLED=true`; manual checks remain available. Disabling it allows normal free-tier cold starts. Regular CI runs on pull requests and main rather than every feature-branch push. GitHub integrations that automatically request external AI reviews must be managed in their own settings; these workflows never call them.

## Validation

```bash
npm run build
npm run typecheck
cd backend
.venv/Scripts/python.exe -m pytest -q
```

For Android, use the signed internal APK and perform on-device smoke testing of login, API connectivity, navigation, task CRUD, calendar events, notes, finance, habits, streaks, notification actions and in-place updates. Run npm run test:e2e for available browser regression tests.

## Development status / roadmap

The existing React interfaces and API foundation support the product areas above. Still requiring end-to-end validation or expansion: complete offline mutation sync and conflict resolution, push/email adapter delivery, recurring scheduling, enhanced knowledge-management features, extensive browser/mobile accessibility and security tests, native Google authentication, native background notification submissions, deadline notifications, encrypted backup automation, offline streak history, release retention automation, native updater compilation and in-place upgrade verification.

## License

See [LICENSE](LICENSE).

### Product release versioning

Set the next Android version in `release.json` before merging an Android release: patch for fixes (1.1.2 to 1.1.3), minor for features (1.1.2 to 1.2.0), major for incompatible changes (1.1.2 to 2.0.0). CI publishes the matching vMAJOR.MINOR.PATCH tag and refuses duplicate or non-increasing versions. Android version codes remain independently monotonic. Never rename a published tag or remove the hidden dayloop-update metadata.

### PC browser deployment (Vercel)

Production web: [dayloop-flame.vercel.app](https://dayloop-flame.vercel.app). Connect this repository in Vercel and use the repository root (not `frontend/`) as the project root. The checked-in `vercel.json` builds the Vite frontend, preserves React Router deep links, and forwards only `/api/v1/*` to the existing DayLoop API without caching authenticated responses. Do not put database credentials or admin keys in Vercel.

Set these **public Firebase web client values** using the same Firebase project as Android: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` (`dayloop-a5c00`), and `VITE_FIREBASE_APP_ID`. Add the deployed Vercel domain in Firebase Authentication → Settings → Authorized domains. Leave `VITE_API_URL` unset (or set it to `/api/v1`) so the same-origin API proxy is used. Direct, absolute API URLs require an exact backend CORS origin.

Verify sign-in, a direct refresh of `/tasks`, and save/reload with a disposable account before declaring the web deployment ready. Serving the frontend on Vercel does not eliminate the existing Render API's cold starts.

### Windows desktop preview

The `desktop/` Tauri 2 workspace embeds the same compiled React frontend in Windows WebView2, not a separate database or codebase. GitHub Actions **DayLoop Windows preview** builds an unsigned NSIS installer on relevant PRs. A merge changing `desktop/release.json` publishes a separate non-latest `windows-v*` prerelease containing `DayLoop-Windows-Setup.exe` and `SHA256SUMS.txt`. It never replaces the Android APK or Android latest-release channel. Existing Windows users may see a SmartScreen warning for an unsigned test build. Do not distribute it as a production installer until signing, installation and login are verified.

The first preview supports the email/password auth path; Google sign-in in an embedded user agent is intentionally unavailable until a system-browser OAuth handoff is implemented and tested. Google-only accounts can continue using mobile or the web. Android-specific native notifications, APK updating and device storage are not automatically available on desktop. Desktop must use the absolute HTTPS API URL; authorize `http://tauri.localhost` in the Render API's exact `CORS_ORIGINS` only when enabling that Windows client. No client should receive server secrets.

On a Windows developer machine with Rust/MSVC and WebView2, configure the same public Firebase values, set `VITE_DAYLOOP_DESKTOP=1` and the absolute `VITE_API_URL`, then run `npm ci`, `npm run build`, `npm ci --prefix desktop`, and `npm --prefix desktop run build`. The desktop workflow verifies build configuration and packages the shared assets.


### Encrypted weekly server backup (opt-in)

PostgreSQL remains the live database. GitHub is an encrypted recovery archive, not a transactional database or a live synchronization service. The same backend protects persisted records from Android, Windows and browser clients.

The server exports only an explicitly reviewed application table allowlist inside one read-only, repeatable-read transaction using the existing connection pool. Each table's PostgreSQL CSV is streamed directly into age v1.4 encryption; plaintext files are never created. `categories/<category>/<table>.csv.age` preserves typed data and relationships; `metadata.json.age` contains migration versions, column types, per-table totals and user IDs/counts for indexing. The public manifest contains ciphertext hashes, not user records. OAuth credentials/consents, expiring notification action tickets and the nonportable sync change feed are excluded; device-only originals, provider-managed schemas and unsynced edits are not included. Users reconnect external storage after recovery. The separate private [DayLoop-Backups](https://github.com/vasan06/DayLoop-Backups) releases are dated recovery points, never plaintext commits.

**One-time setup (Build 44):**

1. Render → DayLoop API → Environment: set `DAYLOOP_BACKUP_AGE_RECIPIENT` to the public age recipient (including post-quantum `age1pq1…`). Keep the corresponding private identity in two secure offline locations, never in GitHub/Render/chat. The build command is `pip install -r requirements.txt && python -m app.features.backup.install_age` (backend root). If this service is manually configured rather than synced from render.yaml, update its build command and redeploy after merging. The age release is pinned and checksum verified.
2. GitHub → Dayloop → Settings → Environments → `dayloop-backup`, selected deployment branch `main` only. Add secret `DAYLOOP_BACKUP_REPO_TOKEN`, a fine-grained token limited to DayLoop-Backups (Contents read/write; Metadata read). Add secret `DAYLOOP_BACKUP_SIGNING_KEY_PEM`, a dedicated ECDSA P-256 private PEM. Keep its independently trusted public key offline to verify restores; rotate expiring repository tokens.
3. No extra database URL, API password, Firebase credential or user login is required. The workflow requests a short-lived GitHub OIDC JWT. The private export route verifies the signature, audience, issuer, immutable repo/owner IDs, exact main workflow and protected environment; neither regular users nor admin credentials authorize it. The encryption recipient is configured on the backend, not supplied by requests.
4. Keep repository variable `DAYLOOP_BACKUP_ENABLED=false` until the merged backend is deployed, setup is complete, and the owner has set a finite retention/erasure policy. Set it to `true`, manually dispatch the backup on main, then verify the actual private release and its encrypted ZIP, signature and checksum. The weekly schedule remains Sunday 03:30 IST (best effort). No live secrets or data are available to PR fixtures. The bundle cap is 512 MiB. If the protected export fails, the runner reports only an approved stage/reason, app table name, and SQLSTATE (never error bodies or record contents). Extra historical migration markers are retained in encrypted metadata; every current migration is required. Review storage and retention regularly; never assume a successful CI fixture means a production backup succeeded.

**Staging recovery** (format 2, never automatic production rollback): create a separate empty `dayloop_restore_*` PostgreSQL database with staging-only credentials and matching application migrations (run the source-version migration runner against staging). Keep workers and external integrations disconnected. On a secure recovery machine, install the backend requirements, age v1.4+ and OpenSSL. From the `backend` directory:

```bash
python -m app.features.backup.snapshot verify /secure/DayLoop-snapshot.zip
# Set DAYLOOP_RESTORE_DATABASE_URL securely to the isolated staging database.
python -m app.features.backup.snapshot restore-staging /secure/DayLoop-snapshot.zip --identity /secure/age-identity --signature /secure/DayLoop-snapshot.sig --signer-public-key /secure/backup-public.pem
```

Recovery verifies the detached signature and every ciphertext checksum before decrypting, rejects schema mismatches and nonempty databases, imports in dependency order in a single transaction and checks per-user counts. The sync feed is rebuilt by database triggers; clients must discard old cursors and reconcile unsynced changes before a controlled cutover. Check completed account deletions against later tombstones, review pending notifications, sample account-scoped reads and obtain owner approval before any production recovery. Older format-1 archives can still be read using the legacy `scripts/backup_snapshot.py` verification and restore commands; the scheduled workflow no longer invokes direct database dumping.

### Windows in-app updates (Build 42+)

Windows now uses the same wide workspace layout as the browser. The Windows installer still bundles its own frontend; for a new desktop release, bump `desktop/release.json` (and `desktop/package.json`, lockfile, Tauri config and Cargo version) together. Android release metadata is independent. For v1.4.1 preview users, install the first signed Windows release manually once; future Windows releases appear in the sidebar logo with release notes, download progress, signature verification and explicit install/restart.

Before merging the first signed release, create a GitHub Actions environment **`dayloop-windows-release`** and restrict deployments to `main`. From a trusted computer with Node installed, run `npm ci --prefix desktop`, then from `desktop/` run `npx tauri signer generate -w "$HOME/.dayloop/windows-updater.key"` (make the parent folder first and choose a strong password). Securely back up the generated private key/password outside GitHub; losing the key prevents existing clients from receiving trusted updates. In the protected environment, add:

- Variable `DAYLOOP_WINDOWS_UPDATER_PUBLIC_KEY`: the contents of the generated `.pub` file.
- Secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: the private key contents and its password. Never commit either or send them in chat.

PR builds generate disposable signing keys and verify their artifacts without using production secrets. The installer compilation needs only the public update trust key, not the private key or password. A separate signing step normalizes and validates the original key records, signs the exact built installer, and verifies its key identity. Incorrect or unavailable signing credentials leave a clearly labeled manual-only installer and SHA-256 checksum; the signed channel remains untouched. If signing succeeds, independent minisign verification and checksum checks precede publication of a versioned `windows-vX.Y.Z` prerelease and then advancement of the separate `windows-updater` feed. A manual-only release consumes its Windows version; restore the original matching credentials and increment the desktop version for the next signed release. Never regenerate an established production key to fix input formatting. This does not change the Android latest release or generate an APK. The updater signature verifies authenticity within DayLoop, not Windows Authenticode reputation. A real Windows install/restart and Google system-browser sign-in remain separate acceptance checks. If publication succeeds but promotion fails, retain the versioned release and use the verified manifest from that release to repair the update channel; do not overwrite an existing version or rotate the key silently.
