-- Times of an item's earlier versions. Sync reads from them which of two versions came later.
-- Triggers fill it, so no writer can forget. Known hosts are one item per 'address:port'.
CREATE TABLE vault_versions (
    item       TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (item, updated_at)
) WITHOUT ROWID;

CREATE TRIGGER vault_groups_version AFTER UPDATE OF updated_at ON vault_groups
WHEN NEW.updated_at <> OLD.updated_at
BEGIN INSERT OR IGNORE INTO vault_versions VALUES (OLD.id, OLD.updated_at); END;

CREATE TRIGGER vault_hosts_version AFTER UPDATE OF updated_at ON vault_hosts
WHEN NEW.updated_at <> OLD.updated_at
BEGIN INSERT OR IGNORE INTO vault_versions VALUES (OLD.id, OLD.updated_at); END;

CREATE TRIGGER vault_keys_version AFTER UPDATE OF updated_at ON vault_keys
WHEN NEW.updated_at <> OLD.updated_at
BEGIN INSERT OR IGNORE INTO vault_versions VALUES (OLD.id, OLD.updated_at); END;

CREATE TRIGGER vault_snippets_version AFTER UPDATE OF updated_at ON vault_snippets
WHEN NEW.updated_at <> OLD.updated_at
BEGIN INSERT OR IGNORE INTO vault_versions VALUES (OLD.id, OLD.updated_at); END;

CREATE TRIGGER vault_known_hosts_version AFTER UPDATE OF updated_at ON vault_known_hosts
WHEN NEW.updated_at <> OLD.updated_at
BEGIN INSERT OR IGNORE INTO vault_versions VALUES (OLD.address || ':' || OLD.port, OLD.updated_at); END;

-- The password was here, but the local key that opens it is gone. Not the same as a cleared one:
-- sync fills it in again.
ALTER TABLE vault_hosts ADD COLUMN password_lost INTEGER NOT NULL DEFAULT 0;

-- Whether this device syncs, and when it last did. The rest is in the keychain.
CREATE TABLE sync_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
