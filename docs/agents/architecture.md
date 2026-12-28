---
title: Architecture
scope: "**"
applies_to: deciding where code belongs, tracing a request, touching app lifecycle
related:
  - ./structure.md
  - ./conventions/rust-modules.md
  - ./conventions/tauri-commands.md
  - ./libs/react-query.md
---

# Architecture

> One process, two halves: a React SPA (one bundle, one screen per window label) and Rust. The frontend reaches Rust only through `call()` → `#[tauri::command]`. Front and back are split into **domains with the same name** on both sides.

## Request path

```
component
  → queries/<domain>.tsx        React Query hook (cache, loading, invalidation)
  → apis/<domain>.ts            typed function per command
  → shared/api  call<T>()       the only `invoke` caller; rejects with AppError
  ⇢ IPC
  → domain/<name>/commands.rs   #[tauri::command], thin: lock state, call domain API
  → domain/<name>/mod.rs        public domain API: validation + rules
  → domain/<name>/repository.rs SQL for this domain's tables
  → shared/db.rs                Connection (opened + migrated at startup)
```

Errors travel back as `AppError` → `{ code, message }` ([error-handling](./conventions/error-handling.md)).

## Rust layers

| Layer | Path | May import `tauri`? |
| ----- | ---- | ------------------- |
| Assembly | `lib.rs` | yes — plugins, setup, `generate_handler!` only |
| App shell | `app/` (state, window, menu, tray, updater, autostart, quit, notify, i18n) | yes |
| Domain adapters | `domain/<name>/commands.rs` | yes |
| Domain core | `domain/<name>/{mod,model,repository}.rs` | **no** |
| Infrastructure | `shared/` (db, error, migrations) | **no** |

Dependencies point one way: `commands → domain core → shared`. The app shell may call a domain's public API (e.g. `updater` reads `settings::auto_update`).

## State

- `AppState { db, key_store, sync_store, changed }` (`app/state.rs`) — one connection, locked per command. `state.vault(|v| …)` gives the vault domain the connection and the field-encryption key, and rings `changed` when something was written.
- `sync::Engine` — one sync at a time, its last status, and a Gist that is unlocked but not imported yet.
- `ssh::Sessions` — running terminals. Panes with an equal target share one SSH connection; it disconnects with its last pane.
- `ssh::Ports` — forwarded ports of every connected server, owned by `Sessions`.
- `ssh::commands::Prompts` — questions (host key, password, one-time code) waiting for the page's answer.
- `ssh::FileLinks` — SFTP connections, one per server, apart from the terminals. An unused one closes after a minute.
- `files::Queue` — transfers. In memory only: they end with the app. Each one that ends goes to the table `transfer_history` (`files/history.rs`, the newest 500), which stays on this device and isn't synced.
- `quit::Asking`, `notify::Notifier` — the open quit question; what the next notification will say.
- `UpdateState` (`app/updater.rs`) — update status and the downloaded bundle, in memory.
- Each **window is a separate JS context**: React Query caches and Zustand stores are per window. Cross-window changes are broadcast as Tauri events ([react-query](./libs/react-query.md#multiple-windows)).

## Startup (`lib.rs` → `setup`)

1. Plugins: single-instance (must be first; a second launch calls `show_main`), log, autostart, updater, dialog, clipboard-manager, notification, opener.
2. Open + migrate `app.db` in the app data dir → `manage(AppState)`, then `Sessions`, `Prompts`, `FileLinks` and `Queue`.
3. macOS app menu (needs `AppState` for its localized labels — keep it after `manage`).
4. Build windows. They are `create: false` in `tauri.conf.json` so no webview can call a command before state exists.
5. Tray, then the periodic updater thread and the sync loop.

## Windows

| Label | Screen | Opened by |
| ----- | ------ | --------- |
| `main` | `src/app/App.tsx` | launch, tray "Open", Dock click (`RunEvent::Reopen`), second launch |
| `settings` | `src/app/settings/SettingsApp.tsx` | `Cmd+,` app menu (macOS), `Ctrl+,` keydown (`useSettingsShortcut`), tray "Settings" |

Closing any window **hides** it (`window::hide_on_close`); the app lives in the tray until "Quit". `settings://opened` makes the settings page start over when it opens, on the tab it is given, and when it hides, so a typed token doesn't stay in it. `Cmd+W` is a changeable shortcut, not a menu item: it closes a dialog, then a pane, and hides the window only when neither is there.

- `main` starts at 1200×760, at least 900×600. macOS uses an overlay title bar, so `TopBar` is the drag region and leaves room for the traffic lights.
- `App` keeps the vault, the SFTP screen and every terminal mounted and hides what isn't shown. `TransferToasts` lies over all of them. `TerminalLayer` renders all panes of all tabs as one flat list, placed by rectangle: unmounting a pane ends its session, so a split, a move or a tab switch must only change its rectangle.

## Terminal sessions

- `open_terminal` returns an id at once. Output and events (`connecting`, `prompt`, `step`, `connected`, `closed`) share one `ipc::Channel`, raw bytes and JSON, so their order is kept.
- `step` is sent when the connection really enters a step: `tcp`, `handshake` (TCP is up), `auth` (host key checked), `shell` (logged in, or reusing a connection that is already open). Nothing is faked with a timer. `connected` comes at the server's answer accepting the shell or the command, or at the first output, whichever comes first; a refused shell fails at the `shell` step. The page shows the steps over the pane (`ConnectSteps`) until `connected`; a pane that had output before shows a failure in its bottom bar instead, so the old output stays readable.
- Flow control: the page calls `ack_terminal` after drawing. With more than 256 KiB unacknowledged, the session stops reading, which holds back that channel only.
- The page closes sessions it can't reach any more: `main.tsx` calls `close_all_terminals` once at startup, because a reload drops every pane.
- `domain/ssh` is the only place that uses `russh`. Its core knows the app through two traits, `Delegate` (user and known hosts) and `Output` (the pane), so its tests run against a real SSH server in the same process.

## Tools and commands on the server

- `Sessions::exec(session_id, script)` runs a script over a connection that is already open, on the first one that still gives a channel. It never logs in, so nothing in the background can ask for a password. It ends after 10 s or 4 MiB.
- A script is one line without `'`, `!` or a line break, because it goes to the server as `sh -c '…'` whatever the login shell is. No `sudo`. A value that came from the server or the page is checked before it goes into a script (`tools/docker.rs`: ids and names).
- Scripts print a marker line before each part, so a greeting from a shell profile does no harm. The parsers (`tools/{stats,processes,docker}.rs`) skip what they can't read.
- A panel asks only while it is shown. All panes of one server use its oldest connected session (`toolSession`), so a click into another pane keeps the panel. A panel is keyed by tool, host and session: nothing of one server shows under another.
- Container logs and shells are panes with a `task` (`PaneTask`): the server runs that command instead of a shell.

## Port forwarding

- `ssh/ports.rs` has one watcher per connected server, from its first connection to the end of its last, whatever is on screen. Every 5 s it reads `/proc/net/tcp` and `tcp6` (`ssh/proc_net.rs`), opens new ports from 1024 up and closes the ones that are gone. A failed read closes nothing.
- It listens on `127.0.0.1` only. A number counts as free when nobody answers on `127.0.0.1` or `::1` **and** it binds: macOS would let us bind next to a program on `0.0.0.0` and take its connections.
- The page gets the whole list as `ssh://ports`. The setting works at once, in every window.

## Files and transfers

- `domain/ssh` owns the SFTP side: `FileLinks` hands out `Remote`s, and `RemotePath` holds a path as raw bytes, because a server's file names need not be UTF-8. `domain/files` holds everything else: local folders, names, copying, the queue.
- A command only queues. `Queue` runs at most four files at once per server, asks its questions through the transfer list, and reports the whole list at most every 200 ms as `files://transfers`. It hands a transfer to the history just before it counts as over, so a quit doesn't lose the ones it stops.
- **Replacing a file never leaves a broken one** (`files/copy.rs`):
  1. Write `.bobty-<id>.part` next to the target, following the target if it is a link.
  2. Give it the old file's permissions, then rename it over the target (`posix-rename`, else move the old file aside and restore it on failure).
  3. Remove the `.part` on cancel and failure.
  4. When the folder isn't writable, or the owner would change, ask before writing into the file directly.
- Names are checked for the side they go to (`files/names.rs`): Windows' reserved names and characters, Unicode forms, names that differ only in case.
- **Dropping files:** Tauri's file drop turns HTML5 drag and drop off on Windows, so drags inside the app use pointer events (`utils/pointerDrag.ts`). A drop position is in points on macOS and in physical pixels on Windows (`useFinderDrop`).

## Sync

- `domain/sync`: `gist.rs` (the only HTTP to GitHub), `envelope.rs` (the encrypted file), `merge.rs` (two vaults into one, a pure function), `engine.rs` (a run and the connection), `commands.rs` (adapters and the loop). The vault comes and goes as one `Document` (`vault/document.rs`).
- A run: read the Gist → open → merge with the vault → save here → upload when the result differs. The vault is read after the download and never locked across the network or the key derivation.
- The loop runs at the start, 5 s after the last change and every 5 min. Offline is tried again; any other error stops it until the user acts (`SyncStatus::Stopped`). A file that doesn't open is never overwritten.
- Merging needs no clock and no memory of the last sync: each item keeps the times of its earlier versions (`vault_versions`, filled by triggers). A version that has seen the other one's time replaces it. When neither has, both devices edited: the later one wins and the other becomes a "conflict copy" with an ID both devices compute alike.
- An import while not connected first restores what was deleted here but is still in the Gist (`merge::restore_deleted`). A normal run passes deletions on.
- Every write to a synced table must raise `updated_at` (`Vault::stamp`), or the change is lost to the next sync. An editor sends the `updatedAt` it started from (`basedOn`), and saving over a version the user hasn't seen fails with `ITEM_CHANGED`.
- A new passphrase means a new Gist: the old one's history opens with the old passphrase. The old Gist is deleted once the new one is there and opens (until then its ID is kept). Token, key and Gist IDs are one keychain entry, so they change together.
- The file is format 2: folders carry their parent (`parent_id`). A format 1 file (v0.1.0) still opens, its folders at the top; it becomes format 2 at the next write that changes something, never only for the number. The format is part of the AAD, so a file is opened with its own number. v0.1.0 stops at a format 2 file with `SYNC_TOO_NEW` and writes nothing.
- Folders are a tree (`vault_groups.parent_id`), and two devices can each make a change the other can't fit: a parent deleted on one while a folder goes into it on the other, or two folders moved into each other. Nothing is repaired in the table; `Vault::groups` tidies the tree on reading (`groups.rs`, `tidy`): a parent that is gone counts as none, and a cycle opens at its smallest id, so every device shows the same tree. Saving checks that the parent exists and is not the folder or inside it. Deleting a folder moves what is directly in it one level up, in one transaction.
- For development, `scripts/fake-gist.mjs` stands in for GitHub: `BOBTY_GIST_API=http://127.0.0.1:4848` (debug builds only).

## Quitting

- Tray Quit, `Cmd+Q` and "Restart to Update" go through `quit::confirm`. With running transfers it shows the main window, emits `app://confirm-quit` and waits for `answer_quit`. After a yes it cancels the transfers and gives them up to 3 s to remove their unfinished files.
- It can't catch Dock → Quit, a logout, a shutdown or a killed process: those stop transfers without a question. A `.bobty-*.part` may stay on the server then. The target file is whole, except on a server without `posix-rename` in the moment between two renames: then the old file is there as `.bobty-*.old`.
- `app/notify.rs` sends one system notification for transfers that ended, or ask something, while the main window is hidden or not focused.
- `app/notify_permission.rs` asks macOS for the notification permission and reads its state (the plugin always says "granted" on a desktop). It needs an app bundle with a real signature outside temporary folders; a dev run shows "unknown".
- `ssh/os.rs` asks the server for its system in an extra channel after each login. The answer is `vault_hosts.os` (local, never synced), and `vault://hosts` tells the page.

## Updater

- Release builds only: checks GitHub Releases `latest.json` at startup and every 6 h while `settings.auto_update` is on.
- Downloads in the background; installs only when the user picks "Restart to Update" (tray or Settings → Updates).
- A ready update is still re-checked (periodically and right before install); a newer release replaces the download, so one restart always lands on the latest version. This comes before the question about running transfers, so they go on during the download.
- Status changes emit `update://status` and rebuild the tray menu.
