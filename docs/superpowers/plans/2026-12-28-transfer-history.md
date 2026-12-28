# Transfer Size and History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show transferred / total bytes in the running transfer toast, and keep finished SFTP transfers in a history panel that survives a restart.

**Architecture:** The toast change is one pure function. For the history, `files::Queue` calls a new `on_end` callback just before a transfer becomes over; `lib.rs` writes it to a new SQLite table through `files::history` and emits `files://history`. The SFTP tab shows the table in a 320 px panel on the right.

**Tech Stack:** Rust, rusqlite, Tauri 2, React, React Query, Zustand, Tailwind 4. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-28-transfer-history-design.md`

## Global Constraints

- Don't change dependencies, or migrations `0001`–`0005`.
- **The installed Bobty on this Mac holds real data. Never run a development build against it.** Its data is in `~/Library/Application Support/com.bobpark.bobty/`: don't open, copy, move or delete anything there. Migration 0006 would also lock the installed version out (`SCHEMA_TOO_NEW`). Every app start uses the `--config` command of Task 6 (identifier `com.bobpark.bobty.dev`); never a plain `yarn tauri dev`, and never start a built release binary. Rust tests use only in-memory databases and temp folders.
- Keep the newest 500 records. Local only: write through `state.db`, never `state.vault(…)`, which wakes the sync.
- A failed history write is logged and never changes a transfer.
- Code and comments in English. Every visible string in both `src/shared/i18n/en.ts` and `ko.ts`.
- Colors only through existing semantic classes. Icons are inline paths in `Icon.tsx`.
- Component bodies follow `docs/agents/conventions/react-sections.md`; `src/utils/*` files under test use `@/` only in `import type`.
- Run `node`/`yarn` through mise. Commits are `<prefix>: <subject>` with the session's attribution lines.

## Review Focus

1. The app quits during a transfer: its record is written before `cancel_all` returns. (Task 3 test)
2. A failed single file has 0 of 0 bytes, because `Run::fail_all` takes its size out: the panel shows the reason only, not "0 B / 0 B". (Task 4 test)
3. Transfer ids start at 1 at every launch: records of two launches must not overwrite each other. (Task 2 test)
4. A server folder whose name is not UTF-8: readable in the panel, still usable for a retry. (Task 2 test)
5. The downloaded file or the server is gone: "Show in Finder" and "Try again" don't crash; the first shows the usual `NOT_FOUND` alert, the second is off with a reason. (Task 5, checked in the app)

## Files

| File | Responsibility |
| ---- | -------------- |
| `src/utils/transfers.ts` | toast text |
| `src-tauri/src/shared/migrations/0006_transfer_history.sql` | the table |
| `src-tauri/src/domain/files/history.rs` | all SQL for the history |
| `src-tauri/src/domain/files/queue.rs` | reports each end |
| `src/domain/files/{apis,queries}/history*` | page access to the history |
| `src/utils/transferHistory.ts` | grouping by day, size text |
| `src/domain/files/components/HistoryPanel.tsx` | the panel |

---

### Task 1: Bytes in the toast

**Files:**
- Modify: `src/utils/transfers.ts` (`progressText`)
- Test: `src/utils/transfers.test.ts`

- [ ] **Step 1: Change the expectations in the existing `progressText` test**

```ts
assert.equal(
  text({ doneBytes: 689 * 1024 ** 2, totalBytes: 1013.2 * 1024 ** 2, bytesPerSecond: 6.2 * 1024 ** 2 }),
  '68% · 689.0 MB / 1,013.2 MB · 6.2 MB/s',
);
assert.equal(
  text({ isFolder: true, doneBytes: 42, totalBytes: 100, doneFiles: 128, totalFiles: 340 }),
  '128/340 · 42% · 42 B / 100 B',
);
assert.equal(text({}), '0% · 0 B / 0 B · 0 B/s');
```

The `scanning` and `waiting` lines stay as they are.

- [ ] **Step 2:** Run `yarn test`. Expected: the `progressText` test fails.
- [ ] **Step 3:** In `progressText`, put `${formatSize(doneBytes, locale)} / ${formatSize(totalBytes, locale)}` after the percentage, for files and folders. Signature unchanged.
- [ ] **Step 4:** Run `yarn test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: show transferred and total size in the transfer toast`.

### Task 2: The history table

**Files:**
- Create: `src-tauri/src/shared/migrations/0006_transfer_history.sql`, `src-tauri/src/domain/files/history.rs`
- Modify: `src-tauri/src/shared/db.rs` (`MIGRATIONS`), `src-tauri/src/domain/files/{mod.rs,model.rs}`
- Test: in `history.rs` and `db.rs`

**Interfaces — produces:**

```rust
// model.rs. `source` and `folder` are what `Request` takes, so they can be sent again.
pub struct Ended { pub started_at: i64, pub ended_at: i64, pub source: String, pub transfer: Transfer }

/// One record, as the page shows it. camelCase; `None` fields are left out.
pub struct HistoryEntry {
    pub id: String,            // "{started_at}-{transfer.id}"
    pub host_id: String, pub host_name: String,
    pub direction: String, pub name: String, pub is_folder: bool,
    pub source: String, pub folder: String,
    pub shown_folder: String,  // computed on read: RemotePath::display for an upload, else `folder`
    pub status: String,        // "done" | "failed" | "cancelled"
    pub done_bytes: u64, pub total_bytes: u64,
    pub failed_files: u32, pub skipped_files: u32, pub skipped_links: u32,
    pub code: Option<String>,  // of the first failure
    pub local_path: Option<String>,
    pub ended_at: i64,         // Unix ms
}

// history.rs, exported as `files::history`
pub fn add(conn: &Connection, ended: &Ended) -> AppResult<()>;   // upsert by id, then prune to 500
pub fn list(conn: &Connection) -> AppResult<Vec<HistoryEntry>>;  // newest ended_at first
pub fn local_path(conn: &Connection, id: &str) -> AppResult<Option<String>>;
pub fn clear(conn: &Connection) -> AppResult<()>;
```

- [ ] **Step 1: Write the failing tests**

In `history.rs`, against `db::open_in_memory()`, with a helper `ended(started_at, id, status) -> Ended`:

- `a_retry_updates_its_record`: add `(1, 1, Failed)` with failure code `DISCONNECTED`, then `(1, 1, Done)`; `list` has one entry, `status == "done"`, `code == None`.
- `ids_of_two_launches_dont_collide`: add `(1, 1, Done)` and `(2, 1, Done)`; `list` has two entries.
- `keeps_the_newest_500`: add 501 with rising `ended_at`; `list().len() == 500`, the first is the newest and the oldest is gone.
- `a_folder_name_that_is_not_utf8_stays_usable`: an upload whose `folder` is `RemotePath::new(b"/a\xff".to_vec()).text()`; `folder` comes back unchanged and `shown_folder == "/a\u{fffd}"`.
- `clear_removes_everything`: `list` is empty, `local_path` of an old id is `None`.

In `db.rs`, `migration_0006_adds_an_empty_history`, following `migration_0005_…`: a database at version 5 with setting `theme = dark` reopens with the setting kept and `transfer_history` empty.

- [ ] **Step 2:** Run `cargo test --manifest-path src-tauri/Cargo.toml --lib`. Expected: compile errors for the missing names.
- [ ] **Step 3:** Write the migration: table `transfer_history`, `id TEXT PRIMARY KEY`, one column per stored `HistoryEntry` field (all but `shown_folder`) plus `started_at`; nullable only `code` and `local_path`; an index on `ended_at`. Append it to `MIGRATIONS`.
- [ ] **Step 4:** Implement `history.rs`. Prune with `DELETE … WHERE id NOT IN (SELECT id … ORDER BY ended_at DESC, started_at DESC LIMIT 500)`. Store `Status` and `Direction` as their serde names.
- [ ] **Step 5:** Run the tests and `cargo fmt --manifest-path src-tauri/Cargo.toml`. Expected: PASS.
- [ ] **Step 6:** Commit `feat: add a table for finished transfers`.

### Task 3: Record every end, and the commands

**Files:**
- Modify: `src-tauri/src/domain/files/{queue.rs,commands.rs}`, `src-tauri/src/lib.rs`, `docs/agents/architecture.md`, `docs/agents/conventions/tauri-commands.md`
- Test: `src-tauri/src/domain/files/queue_tests.rs`

**Interfaces:**
- Consumes: Task 2.
- Produces: `Queue::new(links, on_change, on_end: impl Fn(Ended) + Send + Sync + 'static)`; commands `get_transfer_history() -> Vec<HistoryEntry>`, `clear_transfer_history()`, `show_history_in_finder(id: String)`; event `files://history` (`HISTORY`), no payload.

- [ ] **Step 1: Write the failing tests.** `Case` gets `ended: Arc<Mutex<Vec<Ended>>>`, filled by `on_end`.

- `each_end_is_recorded_once`: upload `a`; after `end()`, one record: `Done`, `source` is the local path of `a`, `started_at <= ended_at`.
- `a_retry_keeps_its_start`: make an upload fail as `one_failure_keeps_the_rest_and_retry_sends_only_it` does, then repair and retry; two calls with the same `started_at` and `transfer.id`, statuses `Failed` then `Done`.
- `quitting_records_what_it_stops`: start the setup of `cancel_removes_parts_of_all_running_files`, `cancel_all(5 s)`; the records are there as soon as it returns, all `Cancelled`.

- [ ] **Step 2:** Run the Rust tests. Expected: compile errors.
- [ ] **Step 3:** Implement. `Job` gets `started_at: i64` and `source: String` (the matching text of `request.sources`). Take times from `vault::now_ms`. At the end of `run`, compute the status once, call `on_end` with a snapshot that has that status, **then** `update` the job. The jobs lock must not be held during `on_end`.
- [ ] **Step 4:** Wire it. In `lib.rs`, `on_end` calls `files::history::add` with `state.db`, `log::error!`s a failure, and emits `HISTORY` after a success. Register the three commands. Let `show_in_finder` and `show_history_in_finder` share one private `reveal(path: Option<String>) -> AppResult<()>`, with the existing check that the path exists.
- [ ] **Step 5:** Update the docs: the `files::Queue` lines in `architecture.md` (running transfers in memory, ends in `transfer_history`, not synced) and the event table in `tauri-commands.md`.
- [ ] **Step 6:** Run the Rust tests and `cargo fmt … --check`. Expected: PASS.
- [ ] **Step 7:** Commit `feat: record finished transfers`.

### Task 4: History on the page side

**Files:**
- Create: `src/domain/files/apis/history.dto.ts`, `src/domain/files/apis/history.ts`, `src/domain/files/queries/history.tsx`, `src/utils/transferHistory.ts`
- Modify: `src/app/App.tsx` (mount the listener next to `useTransfersListener`)
- Test: `src/utils/transferHistory.test.ts`

**Interfaces — produces:**

```ts
export interface HistoryEntry { /* mirrors Rust; direction: Direction; status: 'done' | 'failed' | 'cancelled'; code?, localPath? */ }
export function useTransferHistory(): { history?: HistoryEntry[]; error: AppError | null };  // key ['files', 'history']
export function useHistoryActions(): { clear: () => void; reveal: (id: string) => void };    // clear invalidates the key
export function useHistoryListener(): void;   // 'files://history' invalidates the key

export function groupByDay(history: HistoryEntry[], locale: Locale, texts: { today: string; yesterday: string }, now?: number): { day: string; entries: HistoryEntry[] }[];
export function historySize(entry: Pick<HistoryEntry, 'status' | 'doneBytes' | 'totalBytes'>, locale: Locale): string | undefined;
```

- [ ] **Step 1: Write the failing tests**

`historySize`, locale `en`:

| status | done / total | result |
| --- | --- | --- |
| `done` | 1024 / 1024 | `1.0 KB` |
| `done` | 0 / 0 | `0 B` |
| `failed` | 0 / 0 | `undefined` |
| `failed` | 1024 / 1024 | `1.0 KB` |
| `cancelled` | 1024 / 2048 | `1.0 KB / 2.0 KB` |

`groupByDay`, with `now = new Date(2026, 0, 1, 0, 30)`, locale `en`: entries at 00:10 today, 23:50 on 31 December, 30 December → days `Today`, `Yesterday`, `Dec 30, 2025`; order kept; an empty list gives `[]`. The year shows only when it isn't the current one.

- [ ] **Step 2:** Run `yarn test`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement. Compare local calendar dates (`new Date(y, m, d - 1)` for yesterday), not 24-hour spans.
- [ ] **Step 4:** Add the DTO, `call()` wrappers and queries, following `transfers.ts` / `transfers.tsx`.
- [ ] **Step 5:** Run `yarn test`, `yarn typecheck`, `yarn lint`. Expected: PASS.
- [ ] **Step 6:** Commit `feat: read the transfer history on the page`.

### Task 5: The panel

**Files:**
- Create: `src/domain/files/components/HistoryPanel.tsx`
- Modify: `src/shared/components/icons/Icon.tsx`, `src/domain/files/store/{files.state.ts,slice.ts}`, `src/app/_components/TopBar.tsx`, `src/domain/files/components/{SftpScreen,TransferToasts,FilePane,FileRow}.tsx`, `src/shared/i18n/{en,ko}.ts`, `docs/ui-scenarios/11-sftp.md`

**Interfaces:**
- Consumes: Task 4; `startTransfer` in `SftpScreen`.
- Produces: store `isHistoryOpen: boolean`, `toggleHistory(): void` (localStorage `files.history` = `shown` | `hidden`, closed at first); `<HistoryPanel connectedHostId?: string onRetry: (entry: HistoryEntry) => void />`.

- [ ] **Step 1: Copy**, under `files`:

| key | ko | en |
| --- | --- | --- |
| `history` | 전송 기록 | Transfer history |
| `showHistory` / `hideHistory` | 전송 기록 보기 / 전송 기록 숨기기 | Show transfer history / Hide transfer history |
| `noHistory` | 아직 전송 기록이 없어요 | No transfers yet |
| `clearHistory` | 기록 지우기 | Clear history |
| `clearHistoryTitle` | 전송 기록을 모두 지울까요? | Clear all transfer history? |
| `clearHistoryBody` | 되돌릴 수 없어요. 전송한 파일은 그대로 남아요. | This can't be undone. The files you transferred stay. |
| `today` / `yesterday` | 오늘 / 어제 | Today / Yesterday |
| `connectToRetry(host)` | 다시 시도하려면 오른쪽 창에서 ${host}에 연결하세요 | Connect to ${host} on the right to try again |
| `retryTransfer(name)` | ${name} 다시 시도 | Try ${name} again |

- [ ] **Step 2: Icon and toggle.** Add icon `history`: `<path d="M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.500h4.500M12 8v4.500l3 2" />`. In `TopBar`, when `activeTab === 'sftp'`, an `IconButton` before the gear with `aria-expanded` and `bg-accent-subtle` while open.
- [ ] **Step 3: `HistoryPanel`.** `<aside aria-label={t.files.history}>`, 320 px, `bg-card rounded-xl enter-right`, right of the server pane in the same row.
  - Header 44 px like `FilePane`: title, `trash` (disabled when empty), `close`.
  - Body: `groupByDay` sections, each an `h3` and a `ul`. A row has the direction icon with its label, and three lines: name + time (`hour: '2-digit', minute: '2-digit'`); `hostName · shownFolder`; result + `historySize`. Cut-off text truncates with `title`.
  - Result: `done` in `text-success`; `cancelled` plain; `failed` in `text-error`, `failedFiles(n)` for a folder, else `errorMessage({ code, message: '' }, t.errors)`. Skipped files and links follow in `text-muted`, as in `TransferToast`.
  - `folder` button (`t.files.reveal(name)`) on `done` with `localPath`. `redo` button on `failed`, disabled with tip `connectToRetry` unless `connectedHostId === entry.hostId`.
  - Loading shows `t.files.loading`, an error `errorMessage` with `role="alert"`, an empty list `noHistory`.
  - `trash` opens a danger `ConfirmDialog` with icon `trash`.
- [ ] **Step 4: `SftpScreen`.** Render the panel while `isHistoryOpen`. `connectedHostId` is `host.id` only while `!isChoosing && link.status === 'connected'`. `onRetry` calls `startTransfer({ hostId, direction, sources: [entry.source], folder: entry.folder })`.
- [ ] **Step 5: Room.** `TransferToasts`: `right-84` instead of `right-4` while the SFTP tab is shown with the panel open. `FilePane`/`FileRow`: make the column header row and the listbox each `@container`, and hide the modified column (`w-30`) in both with `@max-[360px]:hidden`. Don't put `@container` on the pane itself: its dialogs and drop overlay are inside.
- [ ] **Step 6: Scenario.** In `11-sftp.md`, add a step and its expected result: open the history, check a done, a failed and a cancelled transfer, restart the app and see them again, retry with and without the connection, clear.
- [ ] **Step 7:** Run `yarn test`, `yarn typecheck`, `yarn lint`. Expected: PASS.
- [ ] **Step 8:** Commit `feat: show the transfer history in the SFTP tab`.

### Task 6: Check the running app

- [ ] **Step 1:** Run all five checks of `docs/agents/testing.md`. Expected: PASS.
- [ ] **Step 2:** Start the app with its own data folder, so the installed app's database is untouched:

```bash
yarn dotenv -e .env.development.local -- yarn tauri dev --config '{"identifier":"com.bobpark.bobty.dev","productName":"Bobty Dev"}'
```

Before touching the app, check which database it has open:

```bash
lsof -c bobty | grep app.db
```

Expected: the development process has only `…/com.bobpark.bobty.dev/app.db`. Only the installed app may have `…/com.bobpark.bobty/app.db`. If the development process has that one, stop it at once and tell the user. Don't quit the installed app.

- [ ] **Step 3:** With a test server, go through the new step of `11-sftp.md`, plus: a large file and a folder show sizes in the toast; quit during a transfer and find it as cancelled after a restart; delete a downloaded file and press "Show in Finder" (`NOT_FOUND` alert).
- [ ] **Step 4:** Look at the panel in light/dark, ko/en, at 1200×760 and 900×600. File names stay readable, and the toast doesn't cover the panel.
- [ ] **Step 5:** After the whole-branch review, run `better-interface` on the changed screens, as `AGENTS.md` requires. Ask before any design change this plan doesn't contain.
