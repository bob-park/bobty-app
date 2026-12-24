# Bobty Stage 4: Fixes, Tool Sidebar and Port Forwarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix what the user reported after stage 3 (dropdowns, tooltips, SFTP server choice, visible passwords, update notice), then give every server tab a tool sidebar with six panels, a fuller status line, and automatic port forwarding.

**Architecture:** `domain/ssh` gains `exec` (one command on a live connection, never a new login) and `Ports` (one watcher per connected server, local listeners, `direct-tcpip` channels). A new `domain/tools` turns command output into typed data with pure parsers. The page polls only the visible panel through React Query and follows the active pane's session.

**Tech Stack:** Tauri 2, Rust 2024, `russh` 0.67.1, `tokio`, React 19, React Query, Zustand, native Popover API, inline SVG, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-23-bobty-design.md` (sections 4 "SFTP 탭", "서버 탭", "설정 창", 5, 7, 8, 12 and stage 4 of 11)

## Global Constraints

- **No new dependency**, Rust or JS. Charts are inline SVG.
- Not in this stage: Gist sync, its cloud icon, remote or SOCKS forwarding, saved port rules, ending a process.
- Only `src-tauri/src/domain/ssh/` may use `russh`; its types stay out of the public API. Domain core files must not import `tauri`.
- Nothing is installed on the server and `sudo` is never used. Every command runs as `sh -c '<script>'`, because the login shell may be fish or csh. A script contains no `'` and no `!`.
- A value from the server or the page goes into a command only after a check: container, image and network ids `^[0-9a-f]{12,64}$` (an image id may start with `sha256:`), volume names `^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,254}$`.
- Background work never opens a login prompt.
- Local listeners bind `127.0.0.1` only.
- A saved password reaches the page only through `reveal_password`, on a click. It is never logged, never in a React Query cache or the store. Saved private keys and passphrases never reach the page.
- Colors only as tokens in `src/app/globals.css`, light and dark. Strings only in `src/shared/i18n/{en,ko}.ts`. Every new error code gets a `t.errors` entry in both. Status is never shown by color alone.
- Icon-only buttons are `IconButton`s. New icons: `eyeOff`, `ports`, `pulse`, `box`, `cpu`, `play`, `stop`, `pause`, `log`, `terminal`, `globe`, `tools` (mirrored `sidebar`), `disconnect`; paths as in the mockup.
- Never edit shipped migrations or version numbers. Run `node`/`yarn` through `mise exec --`. Do not push.
- Each task ends with the five checks in `docs/agents/testing.md` passing, then a commit.
- Mockups (git-ignored): `.superpowers/brainstorm/39794-1798001855/content/main-window-v3.html` (sidebar, approved in stage 1) and `.superpowers/brainstorm/81631-1798072047/content/stage4-v2.html` (picker A, update A, dropdown).

## Review Focus

1. Something on this computer already serves the port, on `0.0.0.0`, `127.0.0.1` or only `::1`: the forward takes the next free number and never hides the user's own server. (Task 8)
2. The connection drops, or the last pane closes, while ports are forwarded and a browser holds one open: listeners close, nothing hangs, and a reconnect gets the same numbers back. (Task 8)
3. The user switches between panes of different servers while a slow command runs: no panel shows one server's data, or applies a click, under another server's name. (Tasks 5, 6, 7)
4. Odd output: a process name with spaces, `)` or non-UTF-8 bytes; a shell profile that prints a greeting; BusyBox; an empty answer. The rest still shows. (Tasks 4, 5, 6)
5. A dropdown or its `Escape` inside the editor panel: only the list closes; the form and its unsaved text stay. (Task 1)

---

### Task 1: Dropdowns and tooltips

**Files:**
- Create: `src/shared/components/Popover.tsx`, `src/shared/components/TooltipLayer.tsx`, `src/utils/listbox.ts` + test
- Modify: `src/shared/components/form/Select.tsx`, `src/shared/components/icons/IconButton.tsx`, `src/domain/vault/components/TagInput.tsx`, `src/app/App.tsx`, `src/app/settings/SettingsApp.tsx`, `src/app/globals.css`, `docs/agents/design.md`

**Interfaces (produces):**
```ts
// listbox.ts
stepOption(count: number, current: number, key: string): number | undefined   // ArrowDown/Up (wrap), Home, End
findByText(labels: string[], typed: string, from: number): number             // typeahead, -1 when none
placeBelow(anchor: Rect, size: { width: number; height: number }, view: { width: number; height: number }): { left: number; top: number; maxHeight: number } // above when there is more room there, 8 px from the edges
// Popover.tsx: popover="auto", placed with placeBelow, `matchWidth` for lists
<Popover anchor={RefObject<HTMLElement>} isOpen onClose matchWidth? className?>…</Popover>
```
- `Select` keeps its props. A button (`aria-haspopup="listbox"`) opens a `role="listbox"` in a `Popover`: `rounded-2xl`, `border-base-300`, `shadow-xl`, `p-1.5`, options `rounded-lg`, the chosen one bold with `check`. This is daisyUI's dropdown look; its class isn't used, because the editor panel would clip it. `Enter`/`Space` picks, `Tab` closes, `Escape` closes only the list (`stopPropagation`).
- `TagInput` replaces its `<datalist>` with the same list, filtered while typing. `Enter` with no option marked still adds the typed text.
- `TooltipLayer` is mounted once per window: one `popover="manual"` element with `role="tooltip"`, shown 400 ms after the pointer enters a `[data-tip]`, at once on keyboard focus, hidden on leave, click, scroll and `Escape`. No tooltip on a touch.
- `IconButton` sends `label` as `data-tip` instead of `title`. A disabled one uses `aria-disabled` and drops `onClick`, so its tooltip works too ("업로드", "내려받기" are disabled most of the time). Its styles change from `enabled:`/`disabled:` to `aria-disabled`. An optional `tip` prop overrides the text; SFTP upload and download say "업로드할 파일을 왼쪽에서 고르세요" and "내려받을 파일을 오른쪽에서 고르세요" while disabled.

- [ ] **Step 1: Failing tests** in `listbox.test.ts`: `stepOption` wraps at both ends and returns `undefined` for other keys and an empty list; `findByText(['회사', '고객사'], '고', 0)` → 1, ignores case, starts after `from`, no match → -1; `placeBelow` below, above near the bottom edge, and inside the right edge.
- [ ] **Step 2:** `mise exec -- yarn test` → FAIL. **Step 3: Implement.** **Step 4:** → PASS, five checks.
- [ ] **Step 5:** In the running app: folder, key and tag lists in the server editor by mouse and by keyboard alone; `Escape` keeps the form; a list of 40 folders scrolls; a tooltip on every SFTP button, also disabled ones, not cut off at 900×600; light/en and dark/ko.
- [ ] **Step 6: Commit** `feat: add app-styled dropdowns and tooltips`

### Task 2: Choose the SFTP server in its pane

**Files:**
- Create: `src/domain/files/components/HostChooser.tsx`
- Delete: `src/domain/files/components/HostPicker.tsx`
- Modify: `src/domain/files/components/SftpScreen.tsx`, `src/domain/files/components/FilePane.tsx`, `src/utils/hostList.ts` + test, `src/shared/i18n/{en,ko}.ts`

- Without a server the right pane is the chooser: search field (focused when the tab is shown), folders with their count, then servers with `HostIcon`, name, `user@address` and the connected dot with its label. A folder opens in place with "← 전체". A search looks in every folder and shows the folder's name.
- The search field is a combobox: arrows move, `Enter` picks, `Escape` clears the search, then goes back.
- With a server, its name in the title is a button that opens the chooser. The connection stays until another server is picked; "← 파일로 돌아가기" or `Escape` returns to the files. Picking the same server returns too.
- The server pane's header gets `disconnect` ("연결 끊기"), which the old empty option did.
- No servers at all: the text of today and a button that opens the Vault.

**Interfaces (produces):** `folderCounts(hosts: Host[], groups: Group[]): { group: Group; count: number }[]` in `hostList.ts`, by name, empty folders left out.

- [ ] **Step 1: Failing test** `folder_counts`: counts, natural order, no empty folder, a host with a deleted `groupId` isn't counted.
- [ ] **Step 2:** → FAIL. **Step 3: Implement.** **Step 4:** → PASS, five checks.
- [ ] **Step 5:** In the running app: choose through a folder, through search, by keyboard; change the server and go back without changing; a running transfer goes on after a change; "SFTP로 열기" on a server card skips the chooser.
- [ ] **Step 6: Commit** `feat: choose the SFTP server from a list in its pane`

### Task 3: Show passwords, and an update notice in the main window

**Files:**
- Create: `src/domain/updater/components/UpdateButton.tsx`
- Modify: `src-tauri/src/domain/vault/{commands,tests}.rs`, `src-tauri/src/lib.rs`, `src/domain/vault/apis/hosts.ts`, `src/domain/vault/components/{HostEditor,KeyEditor}.tsx`, `src/shared/components/form/{TextField,TextArea}.tsx`, `src/app/_components/TopBar.tsx`, `src/app/globals.css`, `src/shared/i18n/{en,ko}.ts`, `docs/superpowers/specs/2026-12-23-bobty-design.md`

**Interfaces (produces):** command `reveal_password(host_id) -> Option<String>` over the existing `Vault::host_password`; `secret?: boolean` on `TextField` and `TextArea`.

- `secret` hides the text and adds an `eye`/`eyeOff` `IconButton` inside the control, `aria-pressed`, one fixed name ("비밀번호 표시"). `TextArea` hides with a `-webkit-text-security: disc` utility.
- Used by: the password in the server editor, the passphrase and the pasted private key in the key editor. All start hidden.
- A saved password ("저장됨") gets the same button. The click calls `reveal_password` straight from the handler (no React Query), shows the value read-only and selectable with `copy`, and the second click drops it. Closing the panel, "바꾸기" and "제거" drop it too. `SECRET_UNREADABLE` shows the existing banner.
- `UpdateButton` sits before the split buttons in `TopBar` on every tab, only while the status is `ready`: primary, `download` icon, "업데이트". It opens a `Popover`: "Bobty {version}가 준비됐어요", the running version, that open terminals close, "나중에" and "재시작하여 업데이트" (`useUpdateInstall`). A failed install shows its error in the popover.
- It follows what the updater already does: checked at the start and every 6 hours, downloaded in the background, shown when ready. With automatic updates off it appears after a manual check only.
- Spec, section 8: "비밀 값은 화면으로 보내지 않는다" becomes: only a server's saved password, only when the user presses show; private keys and passphrases never.

- [ ] **Step 1: Failing tests** in `vault/tests.rs`: `reveals_only_the_asked_password`, `a_deleted_host_reveals_nothing` (`host_password` must also check `deleted_at IS NULL`).
- [ ] **Step 2:** → FAIL. **Step 3: Implement.** **Step 4:** → PASS, five checks.
- [ ] **Step 5:** In the running app: show, hide and copy a saved password; close and reopen the panel → hidden; the app log holds no password. For the notice, emit `update://status` with `{ status: 'ready', version: '9.9.9' }` from the dev tools; check it on all three kinds of tabs at 900×600 with ten tabs open. Don't press install.
- [ ] **Step 6: Commit** `feat: show passwords on demand and updates in the main window`

### Task 4: Run commands on a live connection

**Files:**
- Create: `src-tauri/src/domain/ssh/exec.rs`
- Modify: `src-tauri/src/domain/ssh/{mod,sessions,os,test_server}.rs`, `src-tauri/src/shared/error.rs`, `src/domain/ssh/hooks/useTerminal.tsx`, `src/shared/i18n/{en,ko}.ts`

**Interfaces (produces):**
```rust
pub struct ExecOutput { pub stdout: Vec<u8>, pub stderr: String, pub status: Option<u32> }
impl Sessions {
    /// On any live connection of the session's server. Never logs in.
    pub async fn exec(&self, session_id: u64, script: &str) -> AppResult<ExecOutput>;
    pub fn target(&self, session_id: u64) -> Option<Target>;   // None until connected
}
```
- Limits: 10 s, 4 MiB of stdout. Over either → the channel closes and `ConnectTimeout` or `Remote("too much output")`.
- `script` with `'` or `!` is a `debug_assert`; the command sent is `sh -c '<script>'`. `os.rs` uses the same code (its question stays, it must also work on Windows).
- `Session` remembers its `Weak<Link>` and `Target` once connected. All live links of the target are tried in order; all refused → new `AppError::ChannelRefused` → `CHANNEL_REFUSED` ("서버가 연결을 더 받지 않아요. 터미널 칸을 하나 닫아 보세요.").
- `useTerminal` stores `sessionId` in its pane and clears it on reconnect.
- `TestServer` gets `Options::commands: Vec<(&'static str, Reply)>` (substring → stdout, stderr, status, delay).

- [ ] **Step 1: Failing tests**: `returns_both_streams_and_the_status`, `a_refused_channel_tries_the_next_connection`, `never_logs_in` (all refused → `ChannelRefused`, one login in the log), `gives_up_after_the_limit` (100 ms in tests) and the channel is closed, `stops_at_the_size_limit`, `a_closed_session_is_disconnected`.
- [ ] **Step 2:** `cargo test --manifest-path src-tauri/Cargo.toml --lib ssh::exec` → FAIL. **Step 3: Implement.** **Step 4:** → PASS, five checks.
- [ ] **Step 5: Commit** `feat: run commands over an open connection`

### Task 5: Sidebar frame, monitoring and the status line

**Files:**
- Create: `src-tauri/src/domain/tools/{mod,stats,commands}.rs`, `src/domain/tools/{apis/stats.ts,apis/stats.dto.ts,queries/stats.tsx,store/slice.ts,store/tools.state.ts,components/{ToolSidebar,ToolPanel,StatsPanel,Sparkline}.tsx}`, `src/utils/stats.ts` + test
- Move: `src/domain/vault/components/SidebarDivider.tsx` → `src/shared/components/SidebarDivider.tsx`
- Modify: `src-tauri/src/domain/mod.rs`, `src-tauri/src/lib.rs`, `src/domain/vault/{store/slice.ts,components/VaultScreen.tsx}`, `src/domain/ssh/components/{TerminalLayer,StatusBar}.tsx`, `src/app/{App.tsx,_components/TopBar.tsx}`, `src/shared/store/rootStore.ts`, `src/shared/components/icons/Icon.tsx`, `src/shared/i18n/{en,ko}.ts`

**Interfaces (produces):**
```rust
// command get_stats(session_id) -> Stats; counters are raw, the page makes rates from two samples
pub struct Stats { pub uptime_ms: u64, pub cpu_busy: u64, pub cpu_total: u64, pub mem_used: u64, pub mem_total: u64,
    pub net_in: u64, pub net_out: u64, pub disks: Vec<Disk /* mount, used, total */>, pub os: String, pub kernel: String }
```
```ts
// stats.ts
rates(prev: Stats, next: Stats): { cpu: number /* 0..1 */; netIn: number; netOut: number /* bytes/s */ } | undefined
type Tool = 'files' | 'ports' | 'stats' | 'docker' | 'processes' | 'snippets';
// store
isToolsOpen, toolsWidth, tool, toggleTools(), setToolsWidth(px), showTool(tool)
// SidebarDivider
<SidebarDivider edge="left" | "right" width limits={{ min, initial, max }} label onChange />
```
- One script reads `/proc/stat`, `/proc/meminfo`, `/proc/net/dev`, `/proc/uptime`, `df -kP`, `uname -r`, `/etc/os-release`, with `LC_ALL=C` and `@@name` lines between the parts. Text before the first `@@` (a greeting) is ignored. Without `/proc/stat` → `AppError::NotLinux` → `NOT_LINUX`.
- Memory used = `MemTotal - MemAvailable`. Network leaves out `lo`, `veth*`, `br-*`, `docker*`. Disks leave out `tmpfs`, `devtmpfs`, `overlay`, `squashfs`, `efivarfs`, and a device listed twice.
- `rates` uses the server's uptime for the time between samples, and returns `undefined` after a reboot or a counter that went back.
- `useStats(sessionId, enabled)`: key `['tools', 'stats', sessionId]`, every 3 s, keeps the last 100 samples (5 min) in its data. The panel and the status line share it. It runs only while a connected server tab is shown and the window is visible.
- Sidebar: right of the panes, a 44 px rail with the six icons (tooltips, `aria-current`, arrow keys), then the panel with its title. Width min 300, start 380, max 560, drag, arrow keys, double-click resets. Button in the top bar and `⌘B`, in server tabs only; the Vault keeps its own. Open state, width and last panel stay in localStorage. The first panel is monitoring, since files would open a second login.
- `ToolPanel` shows, for every panel in the same place: not connected ("연결되면 보여요"), loading, `NOT_LINUX`, other errors with "다시 시도". It is keyed by session, so a switch never shows the previous server's data.
- Status line: latency, `user@address`, CPU, memory, network, number of ports (Task 8). `NOT_LINUX`: latency and address only.

- [ ] **Step 1: Failing Rust tests** in `stats.rs` with recorded output of Ubuntu 24.04 and Alpine: every field, a greeting before the first part, a mount path with a space, missing `MemAvailable` (free + buffers + cached), `NOT_LINUX`, a cut-off answer is an error and no panic.
- [ ] **Step 2: Failing TS tests** for `rates`: 50 % CPU, 1 MiB in 2 s, reboot → `undefined`, equal samples → `undefined`.
- [ ] **Step 3:** → FAIL. **Step 4: Implement.** **Step 5:** → PASS, five checks.
- [ ] **Step 6:** In the running app against the test container: numbers beside `top` and `free`; switch between two servers and between split panes; hide and resize, restart the app → kept; the terminal refits; 900×600 with the widest sidebar; light/en and dark/ko.
- [ ] **Step 7: Commit** `feat: add the tool sidebar with monitoring`

### Task 6: Processes and Docker

**Files:**
- Create: `src-tauri/src/domain/tools/{processes,docker}.rs`, `src/domain/tools/{apis,queries}/{processes,docker}.ts(x)` + dto, `src/domain/tools/components/{ProcessPanel,DockerPanel}.tsx`, `src/utils/processes.ts` + test
- Modify: `src-tauri/src/domain/ssh/{model,sessions,commands}.rs`, `src-tauri/src/shared/error.rs`, `src/domain/ssh/{apis/terminal.ts,hooks/useTerminal.tsx,store/{slice,ssh.state}.ts}`, `src/utils/workspace.ts` + test, `src/shared/i18n/{en,ko}.ts`

**Interfaces (produces):** commands
`get_processes(session_id) -> { uptime_ms, list: [{ pid, name, user, ticks, memory }] }`, `get_docker(session_id, kind: containers | images | volumes | networks)`, `run_docker(session_id, action)` with `Action::{Start, Stop, Restart, Pause, Unpause, Remove{kind}}` and an id.
```ts
// processes.ts
usage(prev: Processes, next: Processes): Row[]   // CPU: 1 = one full core; a pid whose ticks went back counts as new
visibleRows(rows, { query, sort: 'name' | 'user' | 'cpu' | 'memory', desc }): Row[]
// workspace.ts
type PaneTask = { kind: 'dockerLogs' | 'dockerShell'; id: string; name: string };
splitPane(w, paneId, edge, task?)                 // `open_terminal` gets the task; Rust builds the command
```
- Processes: `cat /proc/[0-9]*/stat` and `stat -c "%n %U" /proc/[0-9]*` (GNU and BusyBox). The name is everything between the first `(` and the last `)`. 100 ticks per second; page size from `getconf PAGESIZE`, 4096 without it. Read only; every 3 s; the scroll position and the sort survive an update.
- Docker: `docker … --no-trunc --format "{{json .}}"` with `/usr/local/bin:/snap/bin` added to `PATH`; every 5 s and after an action. Works on servers other than Linux too.
- Errors from exit status and stderr: 127 → `DOCKER_MISSING`, "permission denied" → `DOCKER_DENIED`, "Cannot connect" → `DOCKER_STOPPED`, else `DOCKER_FAILED` with stderr's first line shown as text. An action that fails keeps the list.
- Actions wait up to 30 s (stop takes 10). The row shows a spinner and its buttons are off meanwhile. Every removal asks with `ConfirmDialog` and names the server; a running container can't be removed until it is stopped.
- Logs (`docker logs --tail 500 -f <id>`) and shell (`docker exec -it <id> sh -c "command -v bash >/dev/null && exec bash || exec sh"`) open a new pane below, titled with the container's name. "Reconnect" runs the task again; splitting such a pane opens a normal shell.

- [ ] **Step 1: Failing Rust tests:** `reads_odd_process_names` (`(a b) c)`, `tmux: server`, bytes that aren't UTF-8), `a_vanished_process_is_left_out`, `parses_each_docker_list`, `one_broken_line_keeps_the_rest`, `names_docker_problems` (four codes), `rejects_ids_that_arent_ids` (`$(x)`, `a;b`, `-f`, `../a`, empty), `a_task_runs_its_command_with_a_terminal`.
- [ ] **Step 2: Failing TS tests:** `usage`, `visibleRows`, `splitPane` with a task, and that a split of that pane has none.
- [ ] **Step 3:** → FAIL. **Step 4: Implement.** **Step 5:** → PASS, five checks.
- [ ] **Step 6:** In the running app: a server with Docker (a test container with a mounted socket; only containers created for this test are stopped or removed), one without; logs and shell; stop, start, remove; search and sort processes.
- [ ] **Step 7: Commit** `feat: add process and Docker panels`

### Task 7: Files and snippets panels

**Files:**
- Create: `src/domain/tools/components/{FilesPanel,SnippetsPanel}.tsx`
- Modify: `src-tauri/src/domain/files/commands.rs`, `src-tauri/src/lib.rs`, `src/domain/files/{apis/files.ts,queries/files.tsx,components/{FilePane,FileDialogs}.tsx,hooks/{useFilePane,useFinderDrop}.tsx,store/files.state.ts}`, `src/domain/ssh/hooks/{terminals.ts,useTerminal.tsx}`, `src/domain/vault/{store,components/VaultScreen.tsx}`, `src/utils/terminalInput.ts` + test, `src/shared/i18n/{en,ko}.ts`

**Interfaces (produces):** commands `create_remote_file(host_id, folder, name)` (`create_new`, mode `0644`, an existing name → `ALREADY_EXISTS`), `pick_upload_files() -> Option<Vec<String>>`, `get_downloads_folder() -> String`; `useFilePane(side: string, hostId, enabled)`; `useFinderDrop(side, enabled, onDrop)`; `TerminalHandle.run(text)`; `runInput(command: string, bracketed: boolean): string`; `showVault(section)` in the store.

- Files: `FilePane` with a `compact` prop (name and size only, no column for the date) on the file connection of stage 3, opened when the panel is first shown and closed with it. `PromptDialog`, "Reconnect" and the errors as in the SFTP tab. Its folder is remembered separately from the SFTP tab's.
- Buttons: upload (picks files; folders come by drop), download (into the system's Downloads folder; the transfer card has "Finder에서 보기"), new file, new folder, refresh. Rename, delete, search, hidden files as in the SFTP tab.
- A drop from Finder works on the panel. A disabled `useFinderDrop` must do nothing at all, or the hidden SFTP screen would clear the panel's highlight.
- Snippets: list with search; "실행" sends the command and Enter, "붙여넣기" only the text; both give the focus back to the terminal. They act on the pane that is active at the click, and are off while it isn't connected. `+` opens the Vault's snippets.
- `runInput`: line ends become `\r`; with bracketed paste on, the text is wrapped and one `\r` follows; an end-of-paste marker inside the text is removed.

- [ ] **Step 1: Failing tests:** `runInput` (one line, two lines, bracketed, a command that already ends in a newline sends one Enter, a marker inside); Rust `create_file_refuses_an_existing_name`.
- [ ] **Step 2:** → FAIL. **Step 3: Implement.** **Step 4:** → PASS, five checks.
- [ ] **Step 5:** In the running app: every button of both panels; a transfer started in the panel goes on after the tab closes; two servers in one split tab, switching while a folder loads; the SFTP tab unchanged. The real drop from Finder is checked by hand or listed as not verified.
- [ ] **Step 6: Commit** `feat: add file and snippet panels`

### Task 8: Port forwarding

**Files:**
- Create: `src-tauri/src/domain/ssh/{ports,proc_net}.rs`, `src/domain/ssh/{apis,queries}/ports.ts(x)` + dto, `src/domain/tools/components/PortsPanel.tsx`, `src/utils/ports.ts` + test
- Modify: `src-tauri/src/domain/ssh/{mod,sessions,commands,test_server}.rs`, `src-tauri/src/domain/settings/{mod,commands}.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/shared/error.rs`, `src/domain/settings/{apis,queries}/settings.ts(x)`, `src/app/settings/SettingsApp.tsx`, `src/domain/tools/components/ToolSidebar.tsx`, `src/domain/ssh/components/StatusBar.tsx`, `src/app/App.tsx`, `src/shared/i18n/{en,ko}.ts`

**Interfaces (produces):**
```rust
pub struct Ports; // Clone, owned by Sessions
impl Ports { pub fn new(enabled: bool, every: Duration /* 5 s */, on_change: impl Fn(Vec<PortInfo>)) -> Self;
    pub fn set_enabled(&self, on: bool); pub fn list(&self) -> Vec<PortInfo>;
    pub async fn add(&self, session_id: u64, local: u16, remote: u16) -> AppResult<()>; pub fn remove(&self, id: u64); }
#[derive(Serialize)] pub struct PortInfo { id: u64, host_id: String, local: u16, remote: u16, is_auto: bool, error: Option<&'static str> }
// proc_net.rs
pub fn listening(tcp: &str) -> Vec<Listener /* address: IpAddr, port: u16 */>;
```
Commands `get_ports`, `add_port`, `remove_port`, `open_port(id)` (browser), `get_port_forwarding`, `set_port_forwarding`; events `ssh://ports` (`PortInfo[]`, the whole list) and `settings://port-forwarding-changed`. TS: `parsePort('3000:8080') → { local: 3000, remote: 8080 } | undefined`, `isWebPort(port)` (80, 443, 3000-3999, 4200, 5000, 5173, 8000-8999, 9000).

Rules:
- One watcher per connected server, from its first connection to the end of its last, whatever is on screen. It reads `/proc/net/tcp` and `tcp6` (state `0A`). Not Linux, or an error: no automatic ports, adding by hand still works.
- Automatic: ports from 1024 up, without the server's SSH port. Gone on the server → closed here; a failed read closes nothing. A port the user closed stays closed for this connection, until added by hand.
- The channel goes to `localhost` on the server, or to the address itself when it listens on one address only.
- The number here: the same one, then the next free up to 65535. Free means: a connect to `127.0.0.1` **and** `::1` is refused, then `127.0.0.1` binds. The connect check is needed because `tokio` sets `SO_REUSEADDR`, and macOS then lets us bind over another app's `0.0.0.0`. By hand with a taken number: `PORT_IN_USE`, no silent change. For `3000` alone the next free number is fine.
- A lost connection closes its ports. A reconnect finds them again and prefers the numbers used before. Closing a pane while others of the server stay keeps them.
- The server forbids forwarding (`AdministrativelyProhibited`): the entry stays with `FORWARDING_REFUSED`. `ConnectFailed` closes only that one connection.
- Bytes go through `tokio::io::copy_bidirectional`; one half closing must not cut the other. Each forward's tasks end with its listener.
- Setting (General tab, "포트 포워딩", on by default): off closes everything at once and hides the panel, its rail icon and the count; on looks again at once.
- Panel: remote number, "자동" for automatic ones, `localhost:3001 → 3000`, open in the browser (web ports), copy the address, close; below it the field "포트 연결 (예: 3000 또는 3000:8080)". The rail icon shows the count.

- [ ] **Step 1: Failing tests** for the parser and the numbers
  - `listening`: IPv4 and IPv6 of a little-endian server, only state `0A`, `0.0.0.0` and `::` once, broken lines skipped.
  - `takes_the_next_number_when_taken` for a listener on `127.0.0.1`, on `0.0.0.0` and only on `::1`; `65535` taken → an error, no overflow.
  - TS: `parsePort` for `3000`, `3000:8080`, ` 3000 : 8080 `, `0`, `65536`, `a`, `1:2:3`; `isWebPort`.
- [ ] **Step 2: Failing tests** against `TestServer` (new: a mutable list of listening ports, `direct-tcpip` to an echo handler, `forbids_forwarding`)
  - `forwards_a_found_port` (bytes both ways, 5 MiB, half close), `closes_when_the_server_closes_it`, `a_failed_read_keeps_the_ports`, `leaves_out_low_and_ssh_ports`, `a_closed_port_stays_closed`, `adds_a_low_port_by_hand`, `ends_with_the_last_pane`, `keeps_going_while_one_pane_is_left`, `a_reconnect_keeps_the_number`, `switching_off_closes_everything_and_on_finds_them`, `a_refusal_is_shown`, `binds_only_this_computer`.
- [ ] **Step 3:** → FAIL. **Step 4: Implement.** **Step 5:** → PASS, five checks.
- [ ] **Step 6:** In the running app with a web server in the test container: open it in the browser, the same port on two servers, a local server on the number first, close and add again, the switch in Settings with the main window open, stop the container, close the tab → `lsof` shows no listener.
- [ ] **Step 7: Commit** `feat: forward ports of connected servers`

### Task 9: Docs and whole-stage check

**Files:**
- Create: `docs/ui-scenarios/12-tools.md`
- Modify: `docs/agents/{overview,architecture,structure,configuration,design}.md`, `docs/agents/conventions/tauri-commands.md`, `docs/ui-scenarios/{07-update-check,08-vault,11-sftp}.md`, `docs/superpowers/{handoff.md,specs/2026-12-23-bobty-design.md}`, `README.md`

- [ ] **Step 1:** Docs: domain `tools`, `exec` and its script rules, `Ports`, the new events and commands, `Popover` and tooltips, `reveal_password`. Spec section 7: the sidebar's open state and last panel survive a restart (it said only while the app runs, against section 4). Handoff: stage 4 done, stage 5 next.
- [ ] **Step 2:** Write scenario 12 from the manual checks of Tasks 5 to 8 and run it, light/en and dark/ko.
- [ ] **Step 3:** Build with `--no-bundle`: charts, dropdowns, tooltips and a forwarded port under the CSP.
- [ ] **Step 4:** Five checks. **Step 5: Commit** `docs: cover the tool sidebar and port forwarding`

After the last task: whole-branch review, then the `better-interface` review from `AGENTS.md` for the screens this stage changed. No PR; stage 5 continues here.

Not verified in this stage: Windows, and servers other than the test containers.
