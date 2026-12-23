-- Times are Unix milliseconds. A deleted item keeps only its id and times, so sync can pass the
-- deletion on. BLOB columns are sealed (shared/crypto.rs).
CREATE TABLE vault_groups (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
);

CREATE TABLE vault_hosts (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    address    TEXT NOT NULL,
    port       INTEGER NOT NULL,
    username   TEXT NOT NULL,
    auth_kind  TEXT NOT NULL,
    password   BLOB,
    key_id     TEXT,
    group_id   TEXT,
    tags       TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
);

CREATE TABLE vault_keys (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    algorithm   TEXT NOT NULL,
    public_key  TEXT NOT NULL,
    private_key BLOB,
    passphrase  BLOB,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    deleted_at  INTEGER
);

CREATE TABLE vault_snippets (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    command    TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
);

CREATE TABLE vault_known_hosts (
    id         TEXT PRIMARY KEY,
    address    TEXT NOT NULL,
    port       INTEGER NOT NULL,
    algorithm  TEXT NOT NULL,
    public_key TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
);

CREATE UNIQUE INDEX vault_known_hosts_address ON vault_known_hosts (address, port) WHERE deleted_at IS NULL;
