ALTER TABLE projects ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS sort_position INTEGER CHECK (sort_position >= 0);
CREATE INDEX IF NOT EXISTS projects_user_sort_idx ON projects(user_id, sort_position NULLS LAST, updated_at DESC) WHERE archived_at IS NULL;
