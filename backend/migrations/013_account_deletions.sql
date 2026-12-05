-- Keep a minimal tombstone after erasure so old Firebase ID tokens cannot
-- recreate a deleted account. Pending rows retain only the cleanup identifiers.
CREATE TABLE IF NOT EXISTS account_deletions (
    uid_hash TEXT PRIMARY KEY,
    firebase_uid TEXT,
    user_id UUID,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS account_deletions_pending_idx
    ON account_deletions(next_attempt_at) WHERE completed_at IS NULL;
