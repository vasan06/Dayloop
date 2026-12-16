-- Fresh opt-in: historical Drive grants are not automatically re-enabled.
CREATE TABLE drive_transfer_connections (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 drive_owner text NOT NULL, refresh_token text NOT NULL
);
CREATE TABLE drive_transfer_consent (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 state text UNIQUE NOT NULL, verifier text NOT NULL, expires_at timestamptz NOT NULL,
 confirmation text, refresh_token text, drive_owner text
);
