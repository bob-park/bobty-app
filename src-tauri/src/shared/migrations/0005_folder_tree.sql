-- The folder this folder is in; NULL is the top. It may name a deleted folder or close a cycle
-- after a sync, so read it through Vault::groups.
ALTER TABLE vault_groups ADD COLUMN parent_id TEXT;
