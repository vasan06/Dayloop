# Owner administration readiness

1. Set `DAYLOOP_ADMIN_OWNER_EMAIL` to the single designated owner on the **API server**, then redeploy. Do not place it or privileged credentials in Vite or APK settings.
2. Use the same verified Firebase account in DayLoop. The Firebase project for the account must match the API's configured project. An owner who used Android offline can open Settings online; DayLoop synchronizes their profile once a matching verified session reaches the API.
3. Open **Settings → Administration → Open admin workspace**. A verification or setup notice is not permission: management routes always enforce the verified owner requirement on the API. If you just verified your email, check access again or sign out and back in.
4. `FIREBASE_ADMIN_CREDENTIALS_JSON` for the same project is separately required for account creation and deletion. The owner can still open the workspace and use operations that do not call Firebase Admin. Treat these credentials as a server secret.

If you changed Render Blueprint variables using `sync: false`, populate the values explicitly on the deployed API service under **Environment**. The legacy diagnostics admin key does not authorize user management.

If the same owner email is already associated with a different Firebase UID, access stays blocked to protect that account. Investigate the original Firebase account before making database or identity changes.
