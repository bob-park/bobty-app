-- Transfers that ended, on this device only. Times are Unix milliseconds. `source` and `folder` are
-- kept as a transfer takes them, so it can be sent again.
CREATE TABLE transfer_history (
    id            TEXT PRIMARY KEY,
    host_id       TEXT NOT NULL,
    host_name     TEXT NOT NULL,
    direction     TEXT NOT NULL,
    name          TEXT NOT NULL,
    is_folder     INTEGER NOT NULL,
    source        TEXT NOT NULL,
    folder        TEXT NOT NULL,
    status        TEXT NOT NULL,
    done_bytes    INTEGER NOT NULL,
    total_bytes   INTEGER NOT NULL,
    failed_files  INTEGER NOT NULL,
    skipped_files INTEGER NOT NULL,
    skipped_links INTEGER NOT NULL,
    code          TEXT,
    local_path    TEXT,
    started_at    INTEGER NOT NULL,
    ended_at      INTEGER NOT NULL
);

CREATE INDEX transfer_history_ended_at ON transfer_history (ended_at);
