CREATE TABLE IF NOT EXISTS native_notification_actions (
    ticket_hash TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id UUID NOT NULL,
    source_type TEXT NOT NULL CHECK (source_type IN ('task','event','habit')),
    source_id UUID NOT NULL,
    scheduled_at TIMESTAMPTZ NOT NULL,
    source_at TIMESTAMPTZ,
    habit_day DATE,
    expires_at TIMESTAMPTZ NOT NULL,
    result_at TIMESTAMPTZ,
    used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS native_actions_user_expiry_idx ON native_notification_actions(user_id,expires_at);
CREATE INDEX IF NOT EXISTS native_actions_expiry_idx ON native_notification_actions(expires_at);
