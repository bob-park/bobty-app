-- Which system the server runs, e.g. 'ubuntu', as learned at the last login. It doesn't touch
-- updated_at: every device learns it by itself, so there is nothing to sync.
ALTER TABLE vault_hosts ADD COLUMN os TEXT;
