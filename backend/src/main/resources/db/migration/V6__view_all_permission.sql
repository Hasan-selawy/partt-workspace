-- An employee with this right sees every task and client, but still changes only tasks assigned to them.
ALTER TABLE accounts ADD COLUMN view_all boolean NOT NULL DEFAULT false;
