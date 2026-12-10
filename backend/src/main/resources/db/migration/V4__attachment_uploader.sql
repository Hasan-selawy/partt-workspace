ALTER TABLE attachments
    ADD COLUMN uploaded_by bigint REFERENCES accounts(id),
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
