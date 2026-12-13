# Deploying the private Google Drive library

Media originals and generated previews are stored in each user’s connected Google Drive. Google Cloud Console is used to enable the Drive API and configure Google OAuth; **no Cloud Storage or Firebase Storage bucket is used**. The DayLoop API stores connection metadata and encrypted tokens in PostgreSQL. When Drive isn’t configured or connected, new uploads are blocked rather than stored elsewhere.

Legacy server-disk attachments remain readable and deletable through the authenticated legacy API. New uploads to that old endpoint are disabled. No existing files are moved or deleted by this update.


In Google Cloud, enable the Google Drive API, configure the OAuth consent screen and declare only `https://www.googleapis.com/auth/drive.file`. Create a Web application OAuth client. Register the exact public HTTPS URL of the API callback, typically `https://api.example.com/api/v1/drive/callback`. Add authorized testers while the consent screen is in testing. Production deployments must complete the applicable Google publishing requirements.

Configure these secrets and settings **on the API server**. Restart after changing them.

- `DAYLOOP_DRIVE_CLIENT_ID` and `DAYLOOP_DRIVE_CLIENT_SECRET` come from the same Web application client.
- `DAYLOOP_DRIVE_REDIRECT_URI` must exactly match the registered callback.
- `DAYLOOP_DRIVE_ENCRYPTION_KEY` is a stable Fernet key. Generate it using Python’s `Fernet.generate_key()` and keep it in the deployment secret manager. Back it up securely. Losing it requires reconnection.

Configure reverse-proxy and ASGI access logging to omit OAuth callback query strings (for Uvicorn use `--no-access-log`). Run the database migrations. OAuth codes and tokens must stay out of request/body tracing. Production requires authenticated DayLoop sessions and TLS. Android users open Google consent in their system browser and enter the one-time confirmation back in the app.

Open **Notes → Media library → Connect Google Drive**. Complete Google consent and enter the confirmation in the same DayLoop account within ten minutes. Task and Note editors expose **Drive attachments** for uploading or linking existing library entries. All formats upload as original bytes, up to 25 MiB per file. Small JPEG previews may accompany supported raster images. Choose **View original quality** on supported images to retrieve the original bytes directly from Drive. Open or download the original for editing. Drive chooses the viewer for supported formats. For other formats, download the original and open it in a suitable app.

Disconnect removes DayLoop’s stored connection and keeps files in Drive. Manage Google’s grant separately in the Google Account third-party connections page. Reconnecting the same Google account restores its library. Detaching only removes the link to that Task or Note.

[Google OAuth web-server deployment](https://developers.google.com/identity/protocols/oauth2/web-server) · [Drive API authorization scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)

For an existing Render service, enter these four values under Environment on the API service and deploy. Adding `sync: false` entries to the Blueprint does not configure an existing service automatically. A 503 before Google opens can mean this setup is incomplete. Keep credentials server-side; never add them to Vite or APK configuration.

## Check readiness before opening Google

On the API host, run this in the same environment as the running service. It prints only missing or invalid variable names (never secret values):

```sh
cd backend
python -c 'from app.features.attachments.drive import configuration_issues; print(configuration_issues() or "Drive settings present and valid in shape")'
```

A successful check confirms that the variables are present, the callback URL has the expected path, and the encryption key is valid in shape. It does **not** verify the Google Cloud client, the registered callback, or the consent screen. Test these using a permitted Google account. If the encryption key was lost or replaced, disconnect and reconnect to restore access to the originals; files in Google Drive are not deleted.

In the app, the verified owner can open **Settings → Administration → Integrations → Google Drive** for the same checks and provisioning instructions. The page shows which settings are missing, invalid, or set; it never reads their values into the browser or writes deployment settings. After redeploying the API, select **Check setup again** and open **Notes → Media Library** to test Google consent.
