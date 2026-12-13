-- Existing members don't receive another welcome guide.
ALTER TABLE users ADD COLUMN shortcut_guide_eligible boolean NOT NULL DEFAULT false;
ALTER TABLE users ALTER COLUMN shortcut_guide_eligible SET DEFAULT true;

CREATE TABLE shortcut_guide_opens (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id uuid NOT NULL,
    PRIMARY KEY (user_id, session_id)
);
