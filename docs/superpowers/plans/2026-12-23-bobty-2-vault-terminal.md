# Bobty Stage 2: Vault and Terminal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Register servers, SSH keys and snippets, and open them as SSH terminals in tabs and split panes, with `⌘K` search and changeable shortcuts.

**Architecture:** A `vault` domain stores items in SQLite and encrypts secret fields with a random key held in the OS keychain. An `ssh` domain owns all `russh` code: it shares one connection per server between panes and streams output through one ordered Tauri `Channel` per pane. The frontend keeps tabs and split layouts in Zustand and renders every pane in one flat layer, so an xterm instance survives moves between splits and tabs.

**Tech Stack:** Tauri 2, Rust 2024, `russh` 0.67.1, `tokio`, `keyring`, `chacha20poly1305`, React 19, React Query, Zustand, `@xterm/xterm` 6, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-23-bobty-design.md` (sections 3, 4, 5, 8, 12 and stage 2 of 11)

## Global Constraints

- **Dependencies, exactly these.** Rust: `russh = "=0.67.1"`, `tokio = "1"` (features `sync`, `time`, `net`, `rt`, `macros`), `chacha20poly1305 = "0.11"`, `getrandom = "0.4"`, `zeroize = "1"`, `keyring = "4"`, `uuid = "1"` (feature `v4`), `tauri-plugin-dialog = "2"`, `tauri-plugin-clipboard-manager = "2"`. JS: `@xterm/xterm@^6`, `@xterm/addon-fit@^0.11`. `tauri-plugin-clipboard-manager` is new to the spec and is approved together with this plan. Dialog and clipboard are called from Rust only, so they need no npm package and no capability.
- Not in this stage, and no disabled placeholders for them: SFTP tab and card button, sidebar and its shortcut, CPU/memory/network in the status line, sync icon, "Import from Gist". They arrive with their own stages.
- Secrets (password, private key, passphrase) never go to the webview or the logs. The webview sees `hasPassword`-style booleans.
- Only `src-tauri/src/domain/ssh/` may use `russh`. Domain core files must not import `tauri`.
- Weak algorithms are refused: no SHA-1 signatures, no old Diffie-Hellman groups, no CBC.
- No jump hosts, no `~/.ssh/config`, no agent, no auto-reconnect, no "skip host key check" option.
- Colors only as tokens in `src/app/globals.css`, defined for light and dark. Strings only in `src/shared/i18n/{en,ko}.ts`. Every new error code gets a `t.errors` entry in both.
- **Button icons:** a button whose action has a clear picture shows an icon before its label (`plus` add, `trash` delete, `edit` edit, `copy` duplicate/copy, `import` import, `redo` reconnect, `terminal` connect). Cancel and Save are text only. The same action always uses the same icon. Icon-only buttons need `aria-label` and `title`.
- Voltius is AGPL: match its layout from the mockup, never copy its code.
- Never edit `0001_init.sql` or version numbers. Run `node`/`yarn` through `mise exec --`. Do not push.
- Each task ends with the five checks in `docs/agents/testing.md` passing, then a commit.
- Mockups (git-ignored): `.superpowers/brainstorm/39794-1798001855/content/vault-list.html` (list, folders, editor panel) and `main-window-v3.html` (tabs, splits, palette).

## Review Focus

1. The keychain key is missing while encrypted values exist: the app must say so and must not silently create a new key, which would make every saved password unreadable for good. (Task 1)
2. A server's host key changed: connecting must stop before any password is sent, even when the server offers a different key type than the stored one. (Task 4)
3. Two panes of one server open at the same moment, or the server refuses more channels: the person is asked once, and the extra pane still opens. (Task 5)
4. One pane prints without end (`yes`): its memory stays bounded and other panes on the same connection stay responsive. (Task 5)
5. A split or a tab move while a program such as `vim` runs: the pane keeps its session and scrollback. (Tasks 6 and 9)

---

### Task 1: Encryption and the local key

**Files:**
- Create: `src-tauri/src/shared/crypto.rs`, `src-tauri/src/shared/local_key.rs`
- Modify: `src-tauri/Cargo.toml`, `src-tauri/src/shared/{mod,error}.rs`, `src/shared/i18n/{en,ko}.ts`

**Interfaces (produces):**
```rust
// crypto.rs. Sealed layout: 24-byte random nonce || ciphertext.
pub struct SecretKey(Zeroizing<[u8; 32]>);
impl SecretKey { pub fn generate() -> AppResult<Self>; pub fn from_slice(b: &[u8]) -> AppResult<Self>; }
pub fn seal(key: &SecretKey, aad: &str, plain: &[u8]) -> AppResult<Vec<u8>>;
pub fn open(key: &SecretKey, aad: &str, sealed: &[u8]) -> AppResult<Zeroizing<Vec<u8>>>;
// local_key.rs
pub trait KeyStore: Send + Sync { fn get(&self) -> AppResult<Option<Vec<u8>>>; fn set(&self, key: &[u8]) -> AppResult<()>; }
pub struct OsKeyStore;                 // keyring entry
pub fn load(store: &dyn KeyStore, has_secrets: bool) -> AppResult<SecretKey>;
pub fn replace(store: &dyn KeyStore) -> AppResult<SecretKey>;
```
New `AppError` variants: `Keychain(String)` → `KEYCHAIN`, `SecretUnreadable` → `SECRET_UNREADABLE`.

- [ ] **Step 1: Failing tests**
  - `seal_open_round_trips`; `open_rejects_another_aad` (`"host:1:password"` vs `"host:2:password"`), `open_rejects_a_flipped_byte`, `open_rejects_short_input`: all `SecretUnreadable`. `sealing_twice_differs`.
  - `load_creates_a_key_on_first_use`: empty store, `has_secrets = false`, second `load` opens what the first sealed.
  - `load_refuses_to_replace_a_missing_key`: empty store, `has_secrets = true` → `SecretUnreadable`, and the store is still empty.
  - `load_reports_a_store_failure`: `get` fails → `Keychain`, nothing is written.
- [ ] **Step 2:** `cargo test --manifest-path src-tauri/Cargo.toml --lib shared::` → FAIL (modules missing).
- [ ] **Step 3: Implement.** Keyring service is `com.bobpark.bobty` in release and `com.bobpark.bobty.dev` in debug builds, account `local-key`, so a dev build never touches the real key. Map `keyring::Error::NoEntry` to `Ok(None)`.
- [ ] **Step 4:** Same command → PASS. Five checks pass. Record the Windows build need of `aws-lc-rs` only if `docs/development.md` turns out wrong.
- [ ] **Step 5: Commit** `feat: add field encryption with a keychain-held key`

### Task 2: Hosts, folders and tags in the vault

**Files:**
- Create: `src-tauri/src/shared/migrations/0002_vault.sql`, `src-tauri/src/domain/vault/{mod,model,hosts,groups,commands}.rs`
- Modify: `src-tauri/src/shared/db.rs`, `src-tauri/src/domain/mod.rs`, `src-tauri/src/app/state.rs`, `src-tauri/src/lib.rs`

**Schema** (`updated_at`, `created_at`, `deleted_at` are milliseconds; ids are UUID v4 text):
- `vault_groups(id, name, created_at, updated_at, deleted_at)`
- `vault_hosts(id, name, address, port, username, auth_kind, password BLOB, key_id, group_id, tags, created_at, updated_at, deleted_at)`; `tags` is a JSON string array
- `vault_keys(id, name, algorithm, public_key, private_key BLOB, passphrase BLOB, created_at, updated_at, deleted_at)`
- `vault_snippets(id, name, command, created_at, updated_at, deleted_at)`
- `vault_known_hosts(id, address, port, algorithm, public_key, created_at, updated_at, deleted_at)` with a unique index on `(address, port)` where `deleted_at IS NULL`

**Interfaces (produces):**
```rust
#[serde(tag = "action", content = "value", rename_all = "lowercase")]
pub enum SecretInput { Keep, Clear, Set(String) }
pub enum AuthKind { Password, Key }                       // serde lowercase
pub struct Host { id, name, address, port: u16, username, auth_kind, has_password: bool,
                  key_id: Option<String>, group_id: Option<String>, tags: Vec<String>, created_at: i64 }  // serde camelCase
pub struct HostInput { id: Option<String>, name, address, port: u16, username, auth_kind,
                       password: SecretInput, key_id, group_id, tags }
pub struct Group { id, name }
// mod.rs
pub struct Vault<'a> { pub conn: &'a Connection, pub store: &'a dyn KeyStore }
impl Vault<'_> {
  pub fn hosts(&self) -> AppResult<Vec<Host>>;            pub fn save_host(&self, i: HostInput) -> AppResult<Host>;
  pub fn duplicate_host(&self, id: &str, name: &str) -> AppResult<Host>;
  pub fn delete_host(&self, id: &str) -> AppResult<()>;   pub fn groups(&self) -> AppResult<Vec<Group>>;
  pub fn save_group(&self, id: Option<&str>, name: &str) -> AppResult<Group>;  pub fn delete_group(&self, id: &str) -> AppResult<()>;
  pub fn has_secrets(&self) -> AppResult<bool>;           pub fn reset_secrets(&self) -> AppResult<()>;
}
```
`AppState` gains `key_store: Box<dyn KeyStore>`. Commands: `get_hosts`, `save_host`, `duplicate_host`, `delete_host`, `get_groups`, `save_group`, `delete_group`, `reset_secrets`.

- [ ] **Step 1: Failing tests** (in-memory DB, in-memory `KeyStore`)
  - `migration_0002_keeps_existing_settings`: open a DB at version 1 with a stored theme, migrate, theme is unchanged.
  - `host_round_trips_without_exposing_the_password`: serialized `Host` contains `hasPassword: true` and not the password text; the raw column does not contain it either.
  - `keep_clear_and_set_password`; `duplicate_keeps_a_working_password` (opens under the new id's AAD).
  - `save_host_trims_and_validates`: blank name uses the address; blank address or username, port 0, or whitespace or control characters in the address → `InvalidInput`, nothing saved.
  - `tags_are_normalized`: `[" prod ", "Prod", "", "web"]` → `["prod", "web"]`; a tag over 32 characters or more than 20 tags → `InvalidInput`.
  - `deleting_a_group_keeps_its_hosts` with `group_id = None`. `a_host_in_an_unknown_group_reads_as_ungrouped`.
  - `delete_leaves_a_tombstone_without_content`: the row keeps `id` and `deleted_at`; name, address, username, tags and secrets are blank.
  - `updated_at_always_increases`: with a stored `updated_at` in the future, a save writes a value one greater.
  - `reset_secrets_clears_blobs_and_makes_a_new_key` while names and addresses stay.
- [ ] **Step 2:** `cargo test … domain::vault` → FAIL.
- [ ] **Step 3: Implement.** AAD strings: `host:<id>:password`, `key:<id>:private`, `key:<id>:passphrase`. Load the local key only when a secret is read or written, so opening the app never triggers a keychain prompt.
- [ ] **Step 4:** PASS, five checks. **Step 5: Commit** `feat: store hosts, folders and tags`

### Task 3: Keys, snippets and known hosts in the vault

**Files:**
- Create: `src-tauri/src/domain/ssh/{mod,key}.rs`, `src-tauri/src/domain/vault/{keys,snippets,known_hosts}.rs`
- Modify: `src-tauri/src/domain/{mod,vault/mod,vault/model,vault/commands}.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/shared/error.rs`, i18n files

**Interfaces (produces):**
```rust
// ssh/key.rs
pub struct KeyInfo { pub algorithm: String, pub public_key: String, pub fingerprint: String }
pub fn inspect(pem: &str, passphrase: Option<&str>) -> AppResult<KeyInfo>;
pub fn generate_ed25519(comment: &str) -> AppResult<(Zeroizing<String>, KeyInfo)>;
// vault
pub struct Key { id, name, algorithm, public_key, fingerprint, has_private_key: bool }
pub struct Snippet { id, name, command }
pub struct KnownHost { id, address, port, algorithm, public_key, fingerprint }
pub enum HostKeyCheck { Known, Unknown, Changed { expected_fingerprint: String } }
impl Vault<'_> {
  keys / import_key(name, pem, passphrase) / generate_key(name) / rename_key(id, name) / delete_key(id)
  snippets / save_snippet(id, name, command) / delete_snippet(id)
  known_hosts / delete_known_host(id)
  known_host(address, port) -> AppResult<Option<KnownHost>>
  check_host_key(address, port, public_key) -> AppResult<HostKeyCheck>
  trust_host_key(address, port, public_key) -> AppResult<()>     // refuses to overwrite a different stored key
  credentials(host_id) -> AppResult<(Host, Credentials)>
}
pub enum Credentials { Password(Zeroizing<String>), Key { pem: Zeroizing<String>, passphrase: Option<Zeroizing<String>> }, Ask }
```
Error codes: `KEY_INVALID`, `KEY_PASSPHRASE_REQUIRED`, `KEY_PASSPHRASE_WRONG`, `HOST_KEY_CHANGED`. Commands mirror the vault functions except `known_host`, `check_host_key`, `trust_host_key` and `credentials`; `import_key_file(name, passphrase)` opens the file dialog in Rust and returns `null` on cancel, so key files never pass through the webview.

- [ ] **Step 1: Failing tests.** Fixtures come from `ssh-keygen` output saved in `src-tauri/src/domain/ssh/fixtures/` (throwaway keys, passphrase `secret`): OpenSSH Ed25519 encrypted, PEM RSA plain and encrypted, ECDSA.
  - `inspects_every_fixture`; no passphrase → `KEY_PASSPHRASE_REQUIRED`; wrong one → `KEY_PASSPHRASE_WRONG`; `"nope"` and a `.pub` file → `KEY_INVALID`. (Checked in a spike: `KeyIsEncrypted`; `SshKey(Crypto)` or `Unpad`; `CouldNotReadKey`.)
  - `generated_key_can_be_read_back`; `failed_import_saves_nothing`.
  - `credentials_for_a_deleted_key_ask`: also for a host with no saved password.
  - `host_key_is_unknown_then_known_then_changed`; `trust_refuses_to_replace_a_different_key`; `deleting_a_known_host_makes_it_unknown`; `port_is_part_of_the_identity`; address comparison ignores case.
- [ ] **Step 2:** FAIL. **Step 3: Implement.** Keep the imported text as given and store the passphrase beside it, both sealed. **Step 4:** PASS, five checks.
- [ ] **Step 5: Commit** `feat: store ssh keys, snippets and known hosts`

### Task 4: Connect and authenticate

**Files:**
- Create: `src-tauri/src/domain/ssh/{connect,model}.rs`, `src-tauri/src/domain/ssh/test_server.rs` (`#[cfg(test)]`, a `russh` server on `127.0.0.1:0`)
- Modify: `src-tauri/src/domain/ssh/mod.rs`, `src-tauri/src/shared/error.rs`, i18n files

**Interfaces:**
- Consumes: `Credentials`, `HostKeyCheck` (Task 3).
- Produces:
```rust
#[derive(Clone, PartialEq, Eq, Hash)]
pub struct Target { pub host_id: String, pub address: String, pub port: u16, pub username: String }
pub enum Prompt {                                        // serde tag = "kind", camelCase
  HostKey { address, port, algorithm, fingerprint },
  Password { username, address, retry: bool },
  Questions { name, instructions, prompts: Vec<Question /* text, echo */> },
}
pub enum Answer { Accept, Text(Vec<Zeroizing<String>>), Cancel }
/// Implemented by the Tauri adapter and by tests.
pub trait Delegate: Send + Sync + 'static {
  fn ask(&self, p: Prompt) -> BoxFuture<'_, Answer>;     // Pin<Box<dyn Future + Send>>, no new crate
  fn known_host(&self, address: &str, port: u16) -> AppResult<Option<KnownHost>>;
  fn check_host_key(&self, address: &str, port: u16, key: &str) -> AppResult<HostKeyCheck>;
  fn trust_host_key(&self, address: &str, port: u16, key: &str) -> AppResult<()>;
}
pub async fn connect(t: &Target, c: &Credentials, d: Arc<dyn Delegate>) -> AppResult<(client::Handle<Client>, Credentials)>;
```
The returned `Credentials` holds a typed password, so an extra connection can reuse it from memory. Error codes: `CONNECT_FAILED`, `CONNECT_TIMEOUT`, `AUTH_FAILED`, `UNSUPPORTED_SERVER`, `DISCONNECTED`, `CANCELLED`.

- [ ] **Step 1: Failing tests** against the test server, which records every credential it receives
  - `password_login`, `key_login` (Ed25519 and RSA), `keyboard_interactive_uses_the_saved_password_once` then asks for the OTP, `key_then_otp` (partial success).
  - `wrong_saved_password_asks_again` with `retry: true`; three wrong answers → `AUTH_FAILED`.
  - `unknown_host_key_asks_before_any_credential`: `Cancel` → `CANCELLED`, server saw no credential, nothing trusted.
  - `changed_host_key_stops_before_any_credential` → `HOST_KEY_CHANGED`; `changed_key_of_another_type_is_also_refused` (stored Ed25519, server has only ECDSA).
  - `prefers_the_stored_key_type`: stored ECDSA, server has both → no prompt.
  - `refuses_sha1_only_host_keys` → `UNSUPPORTED_SERVER`. `silent_server_times_out`: a listener that never answers, with the timeout passed in as 200 ms → `CONNECT_TIMEOUT`. `closed_port` → `CONNECT_FAILED`.
- [ ] **Step 2:** `cargo test … domain::ssh` → FAIL.
- [ ] **Step 3: Implement.**
  - `client::Config`: `preferred.key` is russh's default minus `Algorithm::Rsa { hash: None }`, with the stored key's type first; `keepalive_interval` 15 s; `keepalive_max` 3; `nodelay` true.
  - RSA user keys: use `best_supported_rsa_hash()`. `Some(None)` (SHA-1 only) → `UNSUPPORTED_SERVER`; no answer → SHA-512.
  - The 15 s limit covers TCP and key exchange, and pauses while a prompt is open. `Error::NoCommonAlgo` → `UNSUPPORTED_SERVER`.
  - Errors and logs name the address, never a credential.
- [ ] **Step 4:** PASS, five checks. **Step 5: Commit** `feat: connect and authenticate over ssh`

### Task 5: Terminal sessions on shared connections

**Files:**
- Create: `src-tauri/src/domain/ssh/{sessions,commands}.rs`
- Modify: `src-tauri/src/domain/ssh/{mod,test_server}.rs`, `src-tauri/src/lib.rs`, `docs/agents/{architecture,conventions/tauri-commands,conventions/error-handling}.md`

**Interfaces:**
- Consumes: `connect`, `Delegate`, `Vault::credentials`.
- Produces:
```rust
pub trait Output: Send + Sync + 'static { fn data(&self, bytes: Vec<u8>) -> bool; fn event(&self, e: SessionEvent) -> bool; } // false = page is gone
pub enum SessionEvent { Connecting, Prompt { prompt_id: u64, prompt: Prompt }, Connected, Closed { code: Option<String> } }    // serde tag = "type", camelCase; None = shell exited
pub struct ConnectionInfo { pub host_id: String, pub latency_ms: Option<u32> }
impl Sessions {                                            // managed state, cloneable (Arc inside)
  pub fn open(&self, t: Target, c: Credentials, size: (u32, u32), d: Arc<dyn Delegate>, o: Arc<dyn Output>) -> u64;
  pub async fn write(&self, id: u64, data: Vec<u8>) -> AppResult<()>;
  pub async fn resize(&self, id: u64, cols: u32, rows: u32) -> AppResult<()>;
  pub fn ack(&self, id: u64, bytes: usize);   pub fn close(&self, id: u64);   pub fn close_all(&self);
  pub fn connections(&self) -> Vec<ConnectionInfo>;
}
```
Commands: `open_terminal(host_id, cols, rows, on_output: Channel<InvokeResponseBody>) -> u64` (returns at once), `answer_prompt(prompt_id, answer)`, `write_terminal`, `resize_terminal`, `ack_terminal`, `close_terminal`, `close_all_terminals`, `get_connections`. Event `ssh://connections` carries `ConnectionInfo[]`.

- [ ] **Step 1: Failing tests**
  - `echo_round_trip`, `resize_reaches_the_server`, `requests_xterm_256color`.
  - `panes_of_one_target_share_a_connection`: two `open` calls at the same moment → one login, one host key prompt. `an_edited_host_gets_its_own_connection`.
  - `opens_another_connection_when_channels_run_out`: server limit 1 → second pane works on a second login with the typed password, no second password prompt.
  - `closing_the_last_pane_disconnects`; closing one of two does not. `closing_during_a_prompt_cancels_the_connect`.
  - `unacked_output_is_bounded`: a flooding pane that never acks delivers at most 256 KiB plus one packet, and a second pane on that connection still echoes within 2 s. After an ack the flood continues.
  - `shell_exit_reports_no_code`; `lost_connection_reports_disconnected` to every pane.
  - `latency_is_listed_only_while_connected`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement.**
  - One `tokio` mutex per target serializes connecting.
  - Flow control: count sent minus acked bytes and stop calling `ChannelReadHalf::wait()` above 256 KiB. russh returns the receive window only as data is read, so a stalled pane stalls no other pane.
  - Data and events go through the same `Channel`, raw and JSON, so order is kept.
  - Latency: time `send_ping()` every 5 s per connection and emit the list when it changes.
- [ ] **Step 4:** PASS, five checks. Add the event, the managed state and the new codes to the three docs. **Step 5: Commit** `feat: run terminal sessions on shared connections`

### Task 6: Main window frame, tabs and split layout

**Files:**
- Create: `src/utils/splitTree.ts`, `src/utils/splitTree.test.ts`, `src/domain/ssh/store/{slice,ssh.state}.ts`, `src/app/_components/TopBar.tsx`, `src/shared/components/icons/Icon.tsx`
- Modify: `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`, `src-tauri/src/app/{menu,window}.rs`, `src-tauri/src/lib.rs`, `src/app/App.tsx`, `src/shared/store/rootStore.ts`, `src/shared/components/settings/Button.tsx`, i18n files

**Interfaces (produces):**
```ts
type Layout = { type: 'pane'; id: string } | { type: 'split'; id: string; dir: 'row' | 'column'; ratio: number; a: Layout; b: Layout };
type Edge = 'left' | 'right' | 'top' | 'bottom';
interface Rect { left: number; top: number; width: number; height: number } // fractions 0..1
insertAt(tree: Layout, paneId: string, edge: Edge, added: Layout, splitId: string): Layout
removePane(tree: Layout, paneId: string): Layout | null
setRatio(tree: Layout, splitId: string, ratio: number): Layout      // clamped to 0.1..0.9
paneIds(tree: Layout): string[]                                      // reading order
paneRects(tree: Layout): Record<string, Rect>
dividers(tree: Layout): { id: string; dir: 'row' | 'column'; rect: Rect; ratio: number }[]
dropEdge(x: number, y: number): Edge | null                          // position in the pane as fractions; outer 30%, nearest edge wins

interface Pane { id: string; hostId: string; sessionId?: number; status: 'connecting' | 'connected' | 'closed'; code?: string }
interface Tab { id: string; layout: Layout; activePaneId: string }
// slice: activeTab ('vault' | tab id), tabs, panes; openTab(hostId), splitPane(paneId, edge), closePane(paneId),
// moveTab(tabId, paneId, edge), detachPane(paneId), focusPane(paneId), focusStep(1 | -1), tabStep(1 | -1), setSplitRatio(...)
```
`<Icon name=… />` holds inline 24×24 SVG paths copied from our own mockups. `Button` gains `icon?: IconName` and a `primary` variant.

- [ ] **Step 1: Failing tests:** insert on all four edges; removing a pane collapses its parent; removing the last returns `null`; inserting a multi-pane subtree keeps its inner ratios; `paneRects` of a nested tree sums to the full area; ratio clamps; `dropEdge(0.5, 0.5)` is `null`; corners pick the nearest edge. Slice tests: moving a tab empties and removes the source tab; `detachPane` of a tab's only pane changes nothing; closing the last tab activates `vault`.
- [ ] **Step 2:** `mise exec -- yarn test` → FAIL. **Step 3:** Implement the pure functions and slice → PASS.
- [ ] **Step 4: Window config.** Main window 1200×760, minimum 900×600, `titleBarStyle: "Overlay"`, `hiddenTitle: true`. The top bar uses `data-tauri-drag-region` (needs `core:window:allow-start-dragging`) and leaves room for the traffic lights on macOS only. Windows keeps its own title bar.
- [ ] **Step 5: CSP.** `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src ipc: http://ipc.localhost`. xterm adds inline styles, and Tauri's added nonces would cancel `'unsafe-inline'`, so set `dangerousDisableAssetCspModification: ["style-src"]`. `devCsp` also allows Vite's `ws://localhost:1420` and inline scripts.
- [ ] **Step 6: Menu.** Start from `Menu::default`, remove the File submenu and Window → Close Window, so `⌘W` reaches the page. Add the Rust command `hide_window`.
- [ ] **Step 7:** Five checks, then run the app: drag the window by the bar, reload without CSP errors in the console, `⌘C`/`⌘V` still work in a text field. **Step 8: Commit** `feat: add the main window frame with tabs`

### Task 7: Server list and editor

**Files:**
- Create: `src/domain/vault/{apis,queries}/{hosts,groups}.*`, `src/domain/vault/components/{VaultScreen,HostList,HostCard,HostRow,FolderCard,HostEditor,EditorPanel,TagInput,SecretResetBanner}.tsx`, `src/domain/ssh/{apis,queries}/connections.*`, `src/shared/components/form/{TextField,Select}.tsx`, `src/shared/components/ConfirmDialog.tsx`, `src/utils/hostList.ts`, `src/utils/hostList.test.ts`
- Modify: `src/app/App.tsx`, `src/domain/vault/store/*`, i18n files

**Interfaces (produces):**
```ts
interface HostFilter { query: string; tags: string[]; folderId: string | null; sort: 'name' | 'added' }
visibleHosts(hosts: Host[], filter: HostFilter): { flat: boolean; hosts: Host[] } // flat = searching across folders
allTags(hosts: Host[]): string[]
```
`EditorPanel` (title, children, footer, `onClose`) and `ConfirmDialog` (native `<dialog>`) are reused by Task 8.

- [ ] **Step 1: Failing tests** for `visibleHosts`: first screen shows only hosts outside folders; a folder shows only its own; a query matches name, address, username and tag, ignores case, and searches every folder even inside one; two tags need both; name sort uses natural order (`web-2` before `web-10`); `added` is newest first; an unknown `groupId` counts as no folder.
- [ ] **Step 2:** FAIL. **Step 3:** Implement → PASS.
- [ ] **Step 4: Build the screen** to match `vault-list.html`.
  - Left menu, toolbar (search, card/list switch, sort, tag menu, `+ Add server`), folder cards with counts and `+ New folder`, host cards or rows. Remember card/list and sort in `localStorage`.
  - The card is a real button for connecting (`openTab(hostId)`); edit and delete are separate buttons beside it, not nested inside it. All are reachable by keyboard.
  - Latency and a green dot appear only for hosts in `get_connections` / `ssh://connections`.
  - Editor on the right: name, address, port, username, auth segmented control, password (shows "Saved" with replace and remove) or key select, folder, tags, then Delete, Duplicate, Cancel, Save. Selecting another host with unsaved edits asks first. Field errors show beside the field.
  - Deleting a host or a folder asks first; the folder dialog says its servers stay.
  - Empty vault: one line of guidance and `+ Add server`. No search results: say so and offer to clear the filters.
  - `SECRET_UNREADABLE` shows a banner that explains it and offers "Clear saved secrets", behind a confirm dialog, calling `reset_secrets`.
- [ ] **Step 5:** Five checks. Check in the running app: light/dark × ko/en, 900×600 with the editor open, a 60-character host name, 200 hosts. **Step 6: Commit** `feat: add the server list and editor`

### Task 8: Keys, snippets and known hosts screens

**Files:**
- Create: `src/domain/vault/{apis,queries}/{keys,snippets,knownHosts}.*`, `src/domain/vault/components/{KeyList,KeyEditor,SnippetList,SnippetEditor,KnownHostList}.tsx`
- Modify: `src/domain/vault/components/VaultScreen.tsx`, `src-tauri/src/domain/vault/commands.rs` (`copy_text`, clipboard plugin), i18n files

**Interfaces:** Consumes Task 3 commands, `EditorPanel`, `ConfirmDialog`. Produces the command `copy_text(text)`.

- [ ] **Step 1: Keys.** Import from file, import by pasting, generate Ed25519, copy public key, rename, delete. On `KEY_PASSPHRASE_REQUIRED` or `KEY_PASSPHRASE_WRONG` keep the form and focus the passphrase field. Clear pasted key text from React state as soon as the import succeeds or the panel closes. The delete dialog lists the servers that use the key.
- [ ] **Step 2: Snippets.** Name and multi-line command in the monospace font; add, edit, delete. Running them comes in stage 4.
- [ ] **Step 3: Known hosts.** Address, port, algorithm, fingerprint, delete with confirmation.
- [ ] **Step 4:** Five checks, then the running app in light/dark × ko/en: import each fixture type, generate a key and compare its fingerprint with `ssh-keygen -lf`. **Step 5: Commit** `feat: add key, snippet and known host screens`

### Task 9: Terminal panes

**Files:**
- Create: `src/domain/ssh/apis/{terminal.ts,terminal.dto.ts}`, `src/domain/ssh/components/{TerminalLayer,TerminalPane,PaneHeader,PromptDialog,PaneClosed,StatusBar}.tsx`, `src/domain/ssh/hooks/{useTerminal,usePaneDrag}.tsx`, `src/utils/ackBatch.ts`, `src/utils/ackBatch.test.ts`
- Modify: `package.json`, `src/app/{App.tsx,globals.css}`, `src/app/_components/TopBar.tsx`, `src/app/main.tsx`, i18n files

**Interfaces:** Consumes Tasks 5 and 6. Produces `useTerminal(paneId)` returning `{ containerRef, clear, copySelection, paste, focus }`, registered per pane for Task 10, and `createAckBatcher(send: (bytes: number) => void, threshold = 65536): (bytes: number) => void`.

- [ ] **Step 1: Failing test** `ackBatch`: sends only when the threshold is reached, and sends the whole sum.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3: Terminal.** `scrollback: 10000`. Output is `ArrayBuffer`: `term.write(bytes, () => ack(bytes.length))`; anything else is a `SessionEvent`. Fit on resize only while visible, and send a resize only when cols or rows change. Add 16 ANSI colors, foreground, background, cursor and selection as `--term-*` tokens for both themes, and update open terminals when the theme changes. Font: `ui-monospace, "SF Mono", Menlo, "Cascadia Mono", Consolas, monospace`.
- [ ] **Step 4: Flat layer.** `TerminalLayer` renders all panes of all tabs keyed by pane id and positions them from `paneRects`; hidden tabs use `visibility: hidden`. A pane component must never unmount because of a split, a move or a tab switch.
- [ ] **Step 5: States.** Prompts appear inside their pane: host key (fingerprint, Trust and connect / Cancel), password, questions. `HOST_KEY_CHANGED` explains the risk and points to Known hosts. A closed pane keeps its output, states the reason and offers `Reconnect`. Status line: latency and `user@address` of the active pane.
- [ ] **Step 6: Splits and dragging.** Divider drag and arrow keys change the ratio. Use pointer events, not HTML5 drag and drop: a tab dropped on a pane edge calls `moveTab`, a pane header dropped on the top bar calls `detachPane`, Escape cancels, and the target half is highlighted. The top bar has split right and split down buttons.
- [ ] **Step 7:** `main.tsx` calls `close_all_terminals` once at startup for the main window, so a page reload leaves no orphan sessions.
- [ ] **Step 8:** Five checks. Against a Docker OpenSSH server bound to `127.0.0.1`: password and key login, Korean input, `vim` and `top`, `yes` in one pane while typing in another, split and move a tab while `vim` runs, `docker stop` during a session. **Step 9: Commit** `feat: add terminal panes with splits`

### Task 10: Shortcuts and server search

**Files:**
- Create: `src/utils/shortcuts.ts`, `src/utils/shortcuts.test.ts`, `src/shared/hooks/useShortcuts.tsx`, `src/app/_components/CommandPalette.tsx`, `src/app/settings/_components/{ShortcutSection,ShortcutRecorder}.tsx`
- Modify: `src-tauri/src/domain/settings/{mod,commands}.rs`, `src-tauri/src/lib.rs`, `src/domain/settings/{apis,queries}/settings.*`, `src/app/settings/{SettingsApp,_components/Tabs}.tsx`, `src/app/App.tsx`, `src/domain/ssh/hooks/useTerminal.tsx`, i18n files

**Interfaces (produces):**
```ts
type ActionId = 'search' | 'clear' | 'copy' | 'paste' | 'duplicateTab' | 'nextTab' | 'prevTab' | 'splitRight' | 'splitDown' | 'nextPane' | 'prevPane' | 'closePane';
type Combo = string;                                  // modifiers in fixed order + KeyboardEvent.code, e.g. 'Shift+Meta+KeyK'
type Overrides = Partial<Record<ActionId, Combo | null>>;  // null = no shortcut
comboFromEvent(e): Combo | null
resolveShortcuts(platform: 'mac' | 'windows', o: Overrides): Record<ActionId, Combo | null>
findConflict(map, action, combo): ActionId | null
checkCombo(platform, action, combo): 'ok' | 'noModifier' | 'reserved' | 'warnCtrlLetter'
formatCombo(platform, combo): string                  // '⇧⌘K', 'Ctrl+Shift+L'
```
Rust: `settings::shortcuts(&conn) -> AppResult<BTreeMap<String, Option<String>>>`, `set_shortcuts`; commands `get_shortcuts`, `set_shortcuts`; event `settings://shortcuts-changed`; command `read_clipboard`.

- [ ] **Step 1: Failing tests**
  - Defaults equal the spec's table for both platforms, minus the sidebar row. No two defaults collide.
  - `comboFromEvent` uses `code`, so `{ code: 'KeyK', key: 'ㅏ', metaKey: true }` is `Meta+KeyK`; a lone modifier is `null`.
  - `checkCombo`: `KeyK` and `Shift+KeyK` → `noModifier`; mac `Meta+KeyQ/KeyH/KeyM/Comma` → `reserved`; `Ctrl+KeyD` → `warnCtrlLetter`. On mac the Edit menu always takes `⌘C ⌘V ⌘X ⌘A ⌘Z`, so these are `reserved`, except `⌘C` for `copy` and `⌘V` for `paste`.
  - Unknown action names in stored overrides are ignored. Rust: `shortcuts_fall_back_on_bad_json`, `set_shortcuts_round_trips`.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3: Handling.** One `keydown` listener per window in the capture phase; it calls `preventDefault` and `stopPropagation` only for a match, so every other key reaches the shell. Clear calls xterm `clear()` and sends nothing to the server. Paste goes through `term.paste` to keep bracketed paste. Without a selection, copy does nothing. While a dialog or text field has focus (xterm's own hidden textarea does not count) only `search` and `closePane` apply. `closePane` in the vault or the settings window hides the window.
- [ ] **Step 4: Settings tab "Shortcuts".** Rows with the current keys; click to record, Escape cancels; per-row reset and no-shortcut, and reset all. A conflict names the other action and offers to move the key. `warnCtrlLetter` saves after showing that the terminal loses that key. Changes reach the open main window through the event.
- [ ] **Step 5: Palette.** `⌘K` and the `+` button open it. It searches hosts with the same matching as Task 7, moves with arrows, Enter opens a tab, Escape closes, and shows the folder name and a connected dot.
- [ ] **Step 6:** Five checks. In the running app: every default, with the Korean input source active; rebind `clear`, use it, reset it. **Step 7: Commit** `feat: add changeable shortcuts and server search`

### Task 11: Docs and whole-stage check

**Files:**
- Create: `docs/ui-scenarios/{08-vault,09-terminal,10-shortcuts}.md`
- Modify: `docs/agents/{overview,architecture,structure,tech-stack,configuration,design}.md`, `docs/agents/conventions/tauri-commands.md`, `docs/ui-scenarios/{01-launch-quit,03-keyboard}.md`, `docs/development.md`, `README.md`

- [ ] **Step 1:** Update the docs: domains `vault` and `ssh`, managed state, events, local key and its dev/release entries, CSP, the button icon rule, main window size, starting the test OpenSSH container.
- [ ] **Step 2:** Write the scenarios from the manual checks in Tasks 7 to 10 in the format of `04-settings-persist.md`, then run them. Remove the test container and restore settings afterwards.
- [ ] **Step 3:** Secret check: with a host password `bobty-secret-check` saved and used, search the app data and log folders for that text → no matches.
- [ ] **Step 4:** Five checks. **Step 5: Commit** `docs: cover the vault and terminal`

After the last task: whole-branch review, then the `better-interface` review from `AGENTS.md` for the changed screens. Do not open a PR or finish the branch; stages 3 to 5 continue here.

Not verified in this stage: Windows. Code paths for it are covered by unit tests only, until the app runs on a Windows machine.
