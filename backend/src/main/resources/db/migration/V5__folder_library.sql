-- Files can be filed into a workspace folder, with or without a task.
ALTER TABLE attachments ALTER COLUMN task_id DROP NOT NULL, ADD COLUMN folder_id varchar(255);
CREATE INDEX attachments_folder_idx ON attachments (folder_id);
ALTER TABLE file_uploads ALTER COLUMN task_id DROP NOT NULL, ADD COLUMN folder_id varchar(255);

-- Folder tree for the mock storage provider. Drive keeps its own tree.
CREATE TABLE library_folders (
    id varchar(64) PRIMARY KEY,
    parent_id varchar(64) NOT NULL,
    name varchar(255) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (parent_id, name)
);
