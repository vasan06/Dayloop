-- Preserve existing note pages; link newly created project notes by ID.
ALTER TABLE note_pages ADD COLUMN IF NOT EXISTS project_id UUID;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='note_pages_project_owner_fk' AND conrelid='note_pages'::regclass) THEN
        ALTER TABLE note_pages ADD CONSTRAINT note_pages_project_owner_fk
            FOREIGN KEY (project_id, user_id) REFERENCES projects(id, user_id);
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS note_pages_project_idx ON note_pages(user_id, project_id);
