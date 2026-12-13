-- Only records archived by an administrator can be restored from Admin.
CREATE TABLE IF NOT EXISTS admin_workspace_archives (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('tasks','habits','notes','trackers')),
    record_id UUID NOT NULL,
    archived_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, kind, record_id)
);
CREATE INDEX IF NOT EXISTS sync_change_log_admin_activity_idx ON sync_change_log(changed_at DESC)
    WHERE entity IN ('tasks','habits','habit_entries','note_pages','tracker_definitions','tracker_entries');
