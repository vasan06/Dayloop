CREATE TABLE drive_connections (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 drive_owner text NOT NULL, refresh_token text NOT NULL
);
CREATE TABLE drive_consent (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 state text UNIQUE NOT NULL, verifier text NOT NULL, expires_at timestamptz NOT NULL,
 confirmation text, refresh_token text, drive_owner text
);
CREATE TABLE drive_media (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 operation uuid NOT NULL, checksum text NOT NULL, ready boolean NOT NULL DEFAULT false,
 UNIQUE(user_id,drive_owner,operation),
 drive_owner text NOT NULL, file_id text NOT NULL, name text NOT NULL, image_type text, preview text,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,drive_owner,file_id), UNIQUE(user_id,id)
);
CREATE TABLE drive_links (
 user_id uuid NOT NULL, media_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('task','note')),
 target uuid NOT NULL, PRIMARY KEY(media_id,kind,target),
 FOREIGN KEY(user_id,media_id) REFERENCES drive_media(user_id,id) ON DELETE CASCADE
);
