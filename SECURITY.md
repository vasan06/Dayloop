# Security policy

DayLoop uses Firebase-authenticated, user-scoped server APIs. The native Windows
installer is an unsigned preview until device acceptance and signing are complete.

## Reporting a vulnerability

Use the repository's private vulnerability reporting option when available, or
contact the repository owner privately. Do not post exploit details, credentials,
authentication tokens or other users' records in public issues. Include the
affected version, a minimal reproduction using synthetic data and suggested impact.

## Credentials and recovery

- Never commit database credentials, service account keys, signing keystores,
  OAuth tokens, recovery identities or GitHub access tokens.
- Only public Firebase client configuration belongs in Vercel or compiled clients.
  Backend authorization remains mandatory, even when an origin is authorized.
- Backups are opt-in, encrypted to an offline age identity, and signed. Use a
  private backup repository, restricted GitHub token, TLS-verified read-only
  database connection and an independently preserved trusted signing public key.
  Validate restoration into a separate empty staging database before production
  recovery. OAuth grants and local-device-only media are not backed up.
- Comply with account deletion and retention requirements when retaining or
  recovering encrypted historical snapshots. Do not automatically restore
  production data, revive deleted accounts or resume notification workers.
- Treat private repository access, encrypted backup bytes and decryption/signing
  keys as distinct controls. A private repository alone is not encryption.
