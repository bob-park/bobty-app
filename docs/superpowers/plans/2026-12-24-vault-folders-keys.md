# Vault Folders, Keys and Connection Steps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nested folders that sync, moving by drag and drop, an SSH key screen where everything can be seen, fixed and exported, a searchable key picker, an editable saved password, and visible connection steps.

**Architecture:** Rust stays the authority: it validates and tidies the folder tree, checks keys, reads and writes key files, and reports each connection step through `Delegate`. Tree, search and step decisions of the page are pure functions in `src/utils/`. Secrets reach the page one at a time, on a user action, and live only in the component that shows them.

**Tech Stack:** Tauri 2, Rust 2024, `rusqlite`, `russh` 0.67, React 19, React Query, Tailwind 4 + daisyUI 5.

**Spec:** `docs/superpowers/specs/2026-12-24-vault-folders-keys-design.md`

## Global Constraints

- **Never touch the installed Bobty's data.** Never run a bare `yarn tauri dev` or the documented dev command: both open the user's real `app.db`. Never read, copy or delete `~/Library/Application Support/com.bobpark.bobty` or the keychain service `com.bobpark.bobty`. The only way to run the app:

  ```bash
  BOBTY_KEYCHAIN_SUFFIX=uitest mise exec -- yarn dotenv -e .env.development.local -- yarn tauri dev --config '{"identifier":"com.bobpark.bobty.uitest"}'
  ```

  If a server you didn't create shows up, quit at once and report it. A second device uses `uitest2` in both places.
- Sync is checked only against `scripts/fake-gist.mjs` with `BOBTY_GIST_API=http://127.0.0.1:4848`. Never the user's Gist or token.
- No new or changed dependency. Shipped migrations 0001–0004 stay untouched.
- Secrets never reach a log, an error message, React Query or the store. Rust types that hold one have no `Debug`.
- Domain core files don't import `tauri`; `commands.rs` stays thin.
- Colors only as tokens from `src/app/globals.css`. Strings only in `src/shared/i18n/{en,ko}.ts`. State is never shown by color alone.
- `src/utils/` holds pure functions: `import type` through `@/`, runtime imports as `./x.ts`.
- Component bodies follow the section order in `docs/agents/conventions/react-sections.md`. Read `docs/design/` and `docs/agents/design.md` before any UI task.
- Mockup (git-ignored): `.superpowers/brainstorm/40667-1798098495/content/vault-mockups.html`: keys C, folders B, connection A, tab "공통 화면". The spec wins where they differ.
- Run `node`/`yarn` through `mise exec --`. Do not push.
- **"Five checks"** below means all of these pass; every task ends with them, then a commit:

  ```bash
  cargo test --manifest-path src-tauri/Cargo.toml --lib
  cargo fmt --manifest-path src-tauri/Cargo.toml --check
  mise exec -- yarn test
  mise exec -- yarn typecheck
  mise exec -- yarn lint
  ```

## Review Focus

1. A folder that is part of a cycle made by two devices is deleted: nothing disappears and no folder ends up inside itself. (Task 1)
2. The Gist was written by v0.1.0, whose folders have no parent field: it opens, and all folders are at the top. (Task 2)
3. The selected folder, or a remembered open one, was deleted by a sync: the screen falls back to "All" instead of an empty or broken one. (Tasks 3, 5)
4. A private key is pasted again with blank lines around it: it counts as the same key, so no warning about servers appears. (Task 7)
5. A key's name holds characters a file can't have (`prod/web`, `CON`, `..`): exporting still offers a usable file name. (Task 7)

## File Map

| File | Responsibility |
|---|---|
| `src-tauri/src/shared/migrations/0005_folder_tree.sql` | `parent_id` |
| `src-tauri/src/domain/vault/groups.rs` | tree rules: tidy, validate, delete one level up |
| `src-tauri/src/domain/vault/key_file.rs` | file name and owner-only writing of an exported key |
| `src/utils/folderTree.ts` | tree, path, subtree, search, visible rows |
| `src/utils/connectSteps.ts` | state of each step on screen |
| `src/shared/components/form/SearchSelect.tsx` | dropdown with a search field |
| `src/domain/vault/components/KeySelect.tsx` | the key picker |
| `src/domain/vault/hooks/useVaultMove.tsx` | moving servers and folders, by pointer and keyboard |
| `src/domain/vault/components/{FolderTree,FolderDialogs}.tsx` | left tree; name and delete dialogs |
| `src/domain/vault/components/SavedSecretField.tsx` | input for a stored secret, loaded on demand |
| `src/domain/vault/components/{KeyDetails,KeyEdit}.tsx` | right panel of the key screen |
| `src/domain/ssh/components/ConnectSteps.tsx` | step screen of a pane |

---

### Task 1: Folder tree in Rust

**Files:**
- Create: `src-tauri/src/shared/migrations/0005_folder_tree.sql`
- Modify: `src-tauri/src/shared/db.rs`, `src-tauri/src/domain/vault/{groups,model,commands,document,tests}.rs`, `src-tauri/src/domain/sync/{merge,engine_tests}.rs` (call sites, one merge test)

**Interfaces (produces):**
```rust
#[serde(rename_all = "camelCase")]
pub struct Group { pub id: String, pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")] pub parent_id: Option<String> }
pub fn save_group(&self, id: Option<&str>, name: &str, parent_id: Option<&str>) -> AppResult<Group>;
pub fn delete_group(&self, id: &str) -> AppResult<()>;           // contents move one level up
pub struct GroupContent { pub name: String, #[serde(default)] pub parent_id: Option<String> }
// command: save_group(id: Option<String>, name: String, parent_id: Option<String>) -> Group
```

- [ ] **Step 1: Migration test** in `db.rs`, `migration_0005_keeps_folders_at_the_top`: apply `MIGRATIONS[..4]` to a temp DB, set `user_version` 4, insert one row each into `vault_groups` (`'g','prod',1,1`), `vault_hosts` (with `group_id = 'g'`) and `vault_keys`; after `open`, all three rows are there, `parent_id` is NULL and `updated_at` of the group is still 1.

- [ ] **Step 2: Tree tests** in `vault/tests.rs`. Add this helper and the tests:

```rust
/// `name` or `parent/name`, sorted.
fn tree(v: &Vault) -> Vec<String> {
    let groups = v.groups().unwrap();
    let name = |id: &str| groups.iter().find(|g| g.id == id).unwrap().name.clone();
    let mut rows: Vec<String> = groups
        .iter()
        .map(|g| match &g.parent_id {
            Some(p) => format!("{}/{}", name(p), g.name),
            None => g.name.clone(),
        })
        .collect();
    rows.sort();
    rows
}
fn set_parent(f: &Fixture, id: &str, parent: &str) {
    f.conn.execute("UPDATE vault_groups SET parent_id = ?2 WHERE id = ?1", [id, parent]).unwrap();
}

#[test]
fn folders_nest_and_move() {
    let f = Fixture::new();
    let v = f.vault();
    let prod = v.save_group(None, "prod", None).unwrap();
    let web = v.save_group(None, "web", Some(&prod.id)).unwrap();
    let eu = v.save_group(None, "eu", Some(&web.id)).unwrap();
    assert_eq!(tree(&v), ["prod", "prod/web", "web/eu"]);
    invalid(v.save_group(Some(&prod.id), "prod", Some(&prod.id)));
    invalid(v.save_group(Some(&prod.id), "prod", Some(&eu.id)));
    invalid(v.save_group(None, "x", Some("gone")));
    assert_eq!(tree(&v), ["prod", "prod/web", "web/eu"]);
    v.save_group(Some(&eu.id), "eu", None).unwrap();
    assert_eq!(tree(&v), ["eu", "prod", "prod/web"]);
}

#[test]
fn deleting_a_folder_moves_its_contents_one_level_up() {
    // prod > web > eu, host in web. Delete web: eu and the host are in prod.
    // Delete prod: both are at the top (host.group_id == None).
    // The moved folder and the moved host have a later updated_at than before.
}

#[test]
fn a_folder_with_a_missing_parent_is_at_the_top() {
    // set_parent(web, "gone") → tree == ["web"]
}

#[test]
fn a_cycle_is_opened_at_the_smallest_id() {
    // a ↔ b through set_parent, c inside b.
    // The one of a/b with the smaller id is at the top, the other inside it, c still in b.
    // Then delete the inner one, and in a second fixture the top one:
    // every remaining folder is listed, and none has its own id as parent_id.
}
```

Write the comment-only tests out with exactly these assertions. Change the existing `save_group` calls to pass `None`, and give `fill()` a second folder inside `prod`, so `export_then_apply_gives_the_same_document` also covers `parent_id`; add `assert_eq!(tree(&v), tree(&a.vault()))` there.

- [ ] **Step 3: Merge test** in `merge.rs`, `a_folder_moved_into_a_deleted_one_survives`: base has folders P and C at time 100; side A deletes P at 200; side B edits C's `parent_id` to P at 200. `both(&a, &b)`: P has no content, C has content.

- [ ] **Step 4: Run** `cargo test --manifest-path src-tauri/Cargo.toml --lib vault` → compile errors for `parent_id`.

- [ ] **Step 5: Implement.** SQL: a comment, then `ALTER TABLE vault_groups ADD COLUMN parent_id TEXT;`. `groups()` returns `tidy(rows)`; every rule below works on that tidy tree, never on raw rows:

```rust
/// What two devices did may not fit together: a parent that is gone counts as none, and a cycle
/// opens at its smallest id, so every device shows the same tree.
fn tidy(mut groups: Vec<Group>) -> Vec<Group> {
    let mut parents: HashMap<String, Option<String>> =
        groups.iter().map(|g| (g.id.clone(), g.parent_id.clone())).collect();
    let ids: HashSet<String> = parents.keys().cloned().collect();
    for parent in parents.values_mut() {
        if parent.as_ref().is_some_and(|p| !ids.contains(p)) {
            *parent = None;
        }
    }
    let mut sorted: Vec<String> = ids.into_iter().collect();
    sorted.sort();
    for id in sorted {
        // The first of a cycle to be looked at is its smallest id; opening it ends the cycle.
        let mut at = parents[&id].clone();
        for _ in 0..parents.len() {
            match at {
                Some(p) if p == id => {
                    parents.insert(id.clone(), None);
                    break;
                }
                Some(p) => at = parents[&p].clone(),
                None => break,
            }
        }
    }
    for group in &mut groups {
        group.parent_id = parents[&group.id].clone();
    }
    groups
}
```

  - `save_group`: the parent must be in `groups()`, and walking up from it must not meet `id`; else `InvalidInput`.
  - `delete_group`, in one transaction: child folders (by the tidy tree) and hosts get the deleted folder's tidy parent, each with the `later_than` rule for `updated_at` (keep the existing SQL expression for hosts); the tombstone also gets `parent_id = NULL`.
  - `document.rs`: export and apply `parent_id`.

- [ ] **Step 6: Five checks**, then commit `feat: nest folders in the vault`.

---

### Task 2: Sync file format 2

**Files:** Modify `src-tauri/src/domain/sync/{envelope,engine_tests}.rs`

**Interfaces:** `seal`, `open`, `salt_of` keep their signatures. `const FORMAT: u32 = 2; const OLDEST: u32 = 1;` and `fn aad(format: u32, salt: &[u8; 16]) -> String`.

- [ ] **Step 1: Tests in `envelope.rs`.** Split the body of `seal` into `fn seal_as(format: u32, plain: &[u8], key: &FileKey) -> AppResult<String>` so tests can write an old file.

```rust
#[test]
fn a_file_of_the_first_version_opens() {
    let old = r#"{"groups":[{"id":"g","created_at":1,"updated_at":2,"seen":[],
        "content":{"name":"prod"}}],"hosts":[],"keys":[],"snippets":[],"known_hosts":[]}"#;
    let file = seal_as(1, old.as_bytes(), &key()).unwrap();
    let doc = open(&file, &key()).unwrap();
    let group = doc.groups[0].content.as_ref().unwrap();
    assert_eq!((group.name.as_str(), group.parent_id.as_ref()), ("prod", None));
}

#[test]
fn writes_format_2_and_binds_it() {
    let file: Value = serde_json::from_str(&seal(&doc(), &key()).unwrap()).unwrap();
    assert_eq!(file["format"], 2);
    assert_eq!(code(changed(|f| f["format"] = json!(1))), "SYNC_PASSPHRASE_WRONG");
}
```

  `a_newer_format_is_not_opened` uses 3; so does the `{"format":2}` case in `engine_tests.rs`.

- [ ] **Step 2: Engine test** `the_folder_tree_travels`: after `two()`, A saves `prod`, `web` inside it and moves its server into `web`; sync A, then B: B's `groups()` has `web.parent_id == Some(prod.id)`, and the host's `group_id` is `web`. B deletes `web`; sync B, then A: A's host is in `prod`.

- [ ] **Step 3: Engine test** `an_unchanged_old_file_is_not_rewritten`: after `two()`, open the file, seal the same document with `seal_as(1, …)` using A's key (`Access::load`), `set_file`, sync A: `Synced`, file unchanged. Then A renames its server and syncs: the file has `"format":2`. (`seal_as` is `pub(super)`.)

- [ ] **Step 4: Run** `cargo test --manifest-path src-tauri/Cargo.toml --lib sync` → the new tests fail.
- [ ] **Step 5: Implement**: `parse` accepts `OLDEST..=FORMAT`, `open` builds the `aad` from the file's own number. Update the `Kdf::current` comment ("formats 1 and 2").
- [ ] **Step 6: Five checks**, then commit `feat: sync the folder tree in format 2`.

---

### Task 3: Tree functions for the page

**Files:** Create `src/utils/folderTree.ts`, `src/utils/folderTree.test.ts`. Modify `src/domain/vault/apis/groups.dto.ts` (`parentId?: string`), `src/domain/vault/apis/groups.ts` (`saveGroup({ id, name, parentId })`), `src/utils/hostList.ts` (export `byName`; `folderCounts` sorts by path), `src/utils/hostList.test.ts`.

**Interfaces (produces):**
```ts
export interface FolderNode { group: Group; depth: number; /** With all folders below. */ count: number; children: FolderNode[] }
export function folderTree(groups: Group[], hosts: Host[]): FolderNode[];          // siblings by name
export function folderPath(groups: Group[], id?: string): Group[];                 // top first; [] when unknown
export function folderPathName(groups: Group[], id?: string): string | undefined;  // 'prod / web'
export function subtreeIds(groups: Group[], id: string): string[];                 // with itself
export function searchTree(nodes: FolderNode[], query: string): FolderNode[];
export function visibleRows(nodes: FolderNode[], open: string[] | 'all'): FolderNode[]; // flat, in screen order
```

- [ ] **Step 1: Tests.** Data: folders `prod`, `web 10` and `web 2` in `prod`, `eu` in `web 2`, `dev`; hosts: one in `prod`, two in `eu`, one without a folder, one in an unknown folder.
  - `folderTree`: top is `dev, prod`; children of `prod` are `web 2, web 10`; counts `prod` 3, `web 2` 2, `web 10` 0; depth of `eu` is 2.
  - `folderPathName(groups, 'eu') === 'prod / web 2 / eu'`; an unknown id and `undefined` give `[]` and `undefined`.
  - `subtreeIds(groups, 'web2')` is `['web2', 'eu']`.
  - `searchTree(tree, ' EU ')` keeps `prod > web 2 > eu` only; a match on `web 2` keeps none of its non-matching children; no match gives `[]`; an empty query returns the tree.
  - `visibleRows(tree, ['prod'])` is `dev, prod, web 2, web 10`; open ids that no longer exist are ignored; `'all'` lists all five.
  - `folderCounts`: `b / a` comes after `a / z`.
- [ ] **Step 2: Run** `mise exec -- yarn test` → fails on the missing module.
- [ ] **Step 3: Implement.** Rust guarantees a tree without cycles, so no guard is needed here.
- [ ] **Step 4: Five checks**, then commit `feat: add folder tree functions`.

---

### Task 4: Searchable key picker

Changed by the user while it ran: no folder picker anywhere. A new server goes into the open folder.

**Files:** Create `src/shared/components/form/SearchSelect.tsx`, `src/domain/vault/components/KeySelect.tsx`. Modify `src/domain/vault/components/HostEditor.tsx`, `src/shared/i18n/{en,ko}.ts`.

**Interfaces (produces):**
```ts
export interface PickOption { value: string; label: string; detail?: string; icon?: IconName; disabled?: boolean }
interface SearchSelectProps { label: string; value: string; /** Text on the closed control. */ display: string;
  options: PickOption[]; query: string; onQuery: (query: string) => void; searchLabel: string; emptyText: string;
  hint?: string; error?: string; onChange: (value: string) => void }
<KeySelect keys value error onChange />
```

- [ ] **Step 1: `SearchSelect`** in a `Popover`: search field with focus on top of the list; arrows skip disabled options, Enter picks and never submits the form, Escape closes only the list, keys are ignored while composing. `combobox`/`listbox`/`option` roles.
- [ ] **Step 2: `KeySelect`**: filter by name, `trim().toLowerCase()` contains; name (or `keyLost(name)`) and algorithm.
- [ ] **Step 3: `HostEditor`**: `KeySelect` instead of the key `Select`; no folder `Select`. A new server gets the open folder, an edited one keeps its own. A server in a folder shows the path as read-only text (`t.vault.folder`, `folderPathName`).
- [ ] **Step 4: Look at it**, **five checks**, commit `feat: search keys when editing a server`.

---

### Task 5: Folder tree on the server screen

**Files:** Create `src/domain/vault/components/{FolderTree,FolderDialogs}.tsx`. Modify `src/domain/vault/components/{HostList,VaultScreen}.tsx`, `src/domain/files/components/HostChooser.tsx`, `src/app/_components/CommandPalette.tsx`, `src/shared/i18n/{en,ko}.ts`.

**Interfaces:**
- Consumes: Task 3 (`folderTree`, `folderPath`, `folderPathName`, `visibleRows`).
- Produces:
```ts
<FolderTree nodes total selected? open onToggle(id) onSelect(id?) onNew() />
<FolderNameDialog folder: { id?: string; name: string; parentId?: string } groups onSaved(group) onClose />
<FolderDeleteDialog folder: Group groups hosts onDeleted onClose />
```

- [ ] **Step 1: `FolderTree`**: a 200 px `bg-card rounded-xl` column left of the list: heading with a new-folder `IconButton`, then "All" (`t.vault.all`, total number of servers), then the rows with folder icon, name and `count`. `role="tree"` with one tab stop: ArrowUp/ArrowDown move, ArrowRight opens, ArrowLeft closes or goes to the parent, Enter selects. The open ids live in `HostList` as JSON in `localStorage['vault.openFolders']`; anything unreadable counts as `[]`. `searchTree` and the `'all'` case of `visibleRows` were for the folder picker that is gone: remove them with their tests.
- [ ] **Step 2: Right side in `HostList`**: replace the back button with a path: "All" and every folder above as buttons, the current one as heading; rename and delete at its end. Below it the folders directly inside (cards as today, with `serverCount` of the whole subtree) and the servers directly inside. "New folder" stays in the folder section, now inside folders too. Selecting a folder opens all folders above it in the tree. An unknown `openFolder` reads as "All". While searching, each server shows its path instead of the folder name.
- [ ] **Step 3: Narrow window**: the parent `div` of a section in `VaultScreen` becomes a `@container`. With an editor open the tree is hidden below 900 px of container width (`hidden @min-[900px]:flex`), otherwise it always shows.
- [ ] **Step 4: `FolderDialogs`**, moved out of `HostList`. Name dialog: only the name; a new folder goes into the open one and the dialog says so (`newFolderIn`); renaming keeps `parentId`. After creating, stay where the user is and show the new folder in the tree. Delete: count what is **directly** inside, and select the parent afterwards. Strings:

| key (`vault.`) | en | ko |
|---|---|---|
| `newFolderIn(path)` | Created in “{path}”. | “{path}” 안에 만들어요. |
| `deleteFolderBody(folders, servers, target?)` | `2 folders and 1 server inside move to “prod”. Nothing in it is deleted.` Without target: `… move out to the top level.` Leave out a part that is 0; handle singular. | `안에 있는 폴더 2개와 서버 1개는 지워지지 않고 “prod” 폴더로 옮겨져요.` Without target: `… 지워지지 않고 맨 위로 옮겨져요.` |
| `deleteEmptyFolderBody` | The folder is empty. | 비어 있는 폴더예요. |

  Remove strings nothing uses any more.
- [ ] **Step 5: Other screens**: `HostChooser` (folder rows, heading and search results) and `CommandPalette` show `folderPathName` instead of the name, with the full path as `data-tip`.
- [ ] **Step 6: Look at it** in the isolated app: three levels deep, each made inside the open folder; add a server inside one; rename; delete a middle folder; search; 900×600 with the editor open; tree by keyboard; restart keeps the open folders; light/dark, ko/en.
- [ ] **Step 7: Five checks**, then commit `feat: show folders as a tree`.

---

### Task 12: Move servers and folders by dragging

Runs right after Task 5. Added by the user together with removing the folder pickers.

**Files:** Create `src/domain/vault/hooks/useVaultMove.tsx`. Modify `src/utils/folderTree.ts` and its test, `src/domain/vault/components/{HostList,HostItem,FolderTree}.tsx`, `src/shared/i18n/{en,ko}.ts`.

**Interfaces:**
- Consumes: `startPointerDrag` (`src/utils/pointerDrag.ts`), `subtreeIds`, `useHostSave`, `useGroupSave`, `useEditor().leave`. No change in Rust: `save_host` with `password: { action: 'keep' }` and `basedOn: host.updatedAt`, `save_group` with the new `parentId`.
- Produces:
```ts
export type Moving = { kind: 'host'; host: Host } | { kind: 'folder'; folder: Group };
/** Where it may go; `undefined` is the top level. Not where it already is, nor inside itself. */
export function canMoveTo(groups: Group[], moving: Moving, target?: string): boolean;   // folderTree.ts
/** The input that saves a host unchanged in another folder. */
export function movedHost(host: Host, groupId?: string): HostInput;                     // folderTree.ts
```

- [ ] **Step 1: Tests** in `folderTree.test.ts` (data of Task 3). `canMoveTo`: `prod` → `prod`, `web 2`, `eu` false, → `dev` true, → top false; `eu` → `web 2` false, → top true; a host in `prod` → `prod` false, → `eu` and top true; a host in an unknown folder → top false; an unknown target false. `movedHost` keeps every field of a key host and a password host, `password` is `{ action: 'keep' }`, `basedOn` is `updatedAt`, only `groupId` differs. Run `mise exec -- yarn test` → fails; implement; passes.
- [ ] **Step 2: Pointer.** Sources: server cards and rows, folder cards, tree rows. Targets: tree rows, "All", folder cards, the buttons of the path. Like `usePaneDrag`/`useFileDrag`: found with `elementFromPoint` and a data attribute. While dragging, the item itself follows the pointer as it looks on screen (server card, server row, folder card or tree row; same size, held where it was grabbed, a little transparent, hidden from screen readers); a target that accepts is outlined and says so by more than color; others show nothing. Holding over a closed tree row for 600 ms opens it. Escape cancels. A drag never counts as a click or double-click: nothing opens or connects afterwards. Buttons on a card (edit, delete, SFTP) don't start a drag, and text isn't selected.
- [ ] **Step 3: Keyboard.** With the focus on a server, folder card or tree row, ⌘X (Ctrl+X elsewhere) marks it; not while a text field has the focus. A bar above the content (`role="status"`) shows `moving(name)`, a button `moveHere` (disabled where `canMoveTo` is false) and Cancel. ⌘V (Ctrl+V) does the same as the button, Escape the same as Cancel, unless a dialog or list is open. The mark goes when the item is gone.
- [ ] **Step 4: Saving.** If the moved server is open in the editor, `leave` first (it asks when there are unsaved edits), close the editor, then move. The list stays where it is; a successful move is announced with `moved(name, target)` in a `role="status"` region. Errors go to `ErrorAlert` as usual, and nothing changes on screen.

| key (`vault.`) | en | ko |
|---|---|---|
| `moving(name)` | Moving “{name}”. Open the folder it should go to. | “{name}” 옮기는 중. 옮길 폴더를 여세요. |
| `moveHere` | Move here | 여기로 옮기기 |
| `moved(name, target?)` | Moved “{name}” to “{target}”. / … to the top level. | “{name}”을(를) “{target}” 폴더로 옮겼어요. / … 맨 위로 옮겼어요. |

- [ ] **Step 5: Look at it** in the isolated app: a server onto a tree row, onto "All", onto a folder card and onto the path; a folder with contents into another and back to the top; a folder over itself and its child (refused); a drop outside; Escape; a double-click still connects, a click on a folder card still opens; with the editor open and changed; grid and list view; 900×600 with the tree hidden; the whole thing by keyboard; light/dark, ko/en.
- [ ] **Step 6: Five checks**, then commit `feat: move servers and folders by dragging`.

---

### Task 13: Resize the folder tree

Runs right after Task 12. Added by the user.

**Files:** Modify `src/domain/vault/store/{slice,vault.state}.ts`, `src/domain/vault/components/{HostList,FolderTree}.tsx`, `src/shared/i18n/{en,ko}.ts`, `docs/design/` or `docs/agents/design.md` only where they describe the resizable sidebar.

**Interfaces:**
- Consumes: `SidebarDivider`, `sidebarWidth()` (`src/utils/sidebar.ts`), the pattern of `sidebarWidth`/`setSidebarWidth` in the vault slice.
- Produces: `export const FOLDER_TREE = { min: 140, initial: 200, max: 360 };`, `treeWidth: number`, `setTreeWidth(width: number)`, stored as `vault.treeWidth`.

- [ ] **Step 1:** The tree column takes `treeWidth` instead of the fixed 200 px, at most half of its container (`max-w-1/2`), with a `SidebarDivider edge="right"` like the sidebar's: drag, arrow keys, same look. Hidden together with the tree. Label `vault.resizeFolders`: en "Resize folders", ko "폴더 영역 크기 조절".
- [ ] **Step 2: Look at it**: drag to both limits, arrow keys, reload keeps the width, long names use the room, nested rows, 900×600 at the largest width (nothing overlaps or gets cut off), dragging a server onto the tree still works and never starts a resize, light/dark, ko/en.
- [ ] **Step 3: Five checks**, then commit `feat: resize the folder tree`.

---

### Task 6: The saved password as an input

**Files:** Create `src/domain/vault/components/SavedSecretField.tsx`. Modify `src/shared/components/form/{TextField,TextArea}.tsx` (optional `onShow?: () => void`, called when the eye button reveals), `src/utils/passwordInput.ts` and its test, `src/domain/vault/components/HostEditor.tsx`, i18n.

**Interfaces (produces):**
```ts
/** What typing means for a stored secret. `loaded` is the stored value. */
export function secretInput(loaded: string | undefined, typed: string): SecretInput;
interface SavedSecretFieldProps { label: string; hint?: string; error?: string; multiline?: boolean;
  /** Something is stored. Without it the field is a plain secret input. */ hasSaved: boolean;
  load: () => Promise<string | null>; value: SecretInput; onChange: (value: SecretInput) => void;
  ref?: React.Ref<HTMLInputElement> }
```

- [ ] **Step 1: Test** `secretInput`: `('pw','pw')` → keep; `('pw','x')` → set `x`; `('pw','')` → set `''`, which `passwordToSave(true, …)` turns into clear; `(undefined,'x')` → set `x`. Run `mise exec -- yarn test` → fails; implement; passes.
- [ ] **Step 2: `SavedSecretField`** on `TextField secret`, or `TextArea secret` with `multiline`.
  - `hasSaved` and `keep` and not loaded: shows eight `•`, `readOnly`. Focus or the eye button calls `load` once; then the real value is shown and editable. `null` counts as `''`.
  - An answer that arrives after unmounting is dropped. A failed load goes to `showError`, the field goes back to hidden dots and stays `keep`; the next focus or press tries again.
  - Loading is not an edit: `onChange` runs only when the user types.
- [ ] **Step 3: `HostEditor`**: remove `SavedPassword` and the replace/remove buttons; one `SavedSecretField` with `load={() => revealPassword(host.id)}`. Its `key` changes when the Vault tab or the "servers" section is hidden, so a loaded value is forgotten, while a typed one (in `HostEditor`'s state) stays and is hidden again. Remove unused strings (`saved`, `replace`, `remove`, `copyPassword`; check each with grep).
- [ ] **Step 4: Look at it** in the isolated app: open and save without touching it → login still works; show, change one letter, save → the new one is stored; empty it → asks at the next login; edit, switch to SFTP and back → text kept and hidden; compare with "add server".
- [ ] **Step 5: Five checks**, then commit `feat: edit the saved password in place`.

---

### Task 7: Change, reveal and export keys in Rust

**Files:** Create `src-tauri/src/domain/vault/key_file.rs`. Modify `src-tauri/src/domain/vault/{keys,model,mod,commands,tests}.rs`, `src-tauri/src/lib.rs`, `src/domain/vault/apis/{keys.dto,keys}.ts`, `src/domain/vault/queries/keys.tsx`, `src/domain/vault/components/KeyEditor.tsx` (rename goes through `updateKey` until Task 8).

**Interfaces (produces):**
```rust
pub struct Key { /* existing */ pub has_passphrase: bool, pub updated_at: i64 }
pub struct KeyUpdate<'a> { pub id: &'a str, pub based_on: Option<i64>, pub name: &'a str,
    /// `None` keeps the stored one.
    pub pem: Option<&'a str>,
    /// Opens the private key. `None` keeps the stored one, "" means there is none.
    pub passphrase: Option<&'a str> }                                             // no Debug
#[derive(Deserialize)] #[serde(rename_all = "camelCase")]
pub enum KeySecret { PrivateKey, Passphrase }
pub fn update_key(&self, update: &KeyUpdate) -> AppResult<Key>;                   // replaces rename_key
pub fn changes_public_key(&self, update: &KeyUpdate) -> AppResult<bool>;          // same checks, saves nothing
pub fn key_secret(&self, id: &str, secret: KeySecret) -> AppResult<Option<Zeroizing<String>>>;
// key_file.rs
pub fn file_name(key_name: &str) -> String;
pub fn write(path: &Path, pem: &str) -> AppResult<()>;
```
```rust
// commands, all #[tauri::command(async)]
#[serde(tag = "action", content = "value", rename_all = "lowercase")]
pub enum KeySource { Keep, Set(String), File(String) }                            // File: a path
#[serde(rename_all = "camelCase")]
pub struct KeyUpdateInput { id: String, based_on: Option<i64>, name: String, private_key: KeySource, passphrase: Option<String> }
update_key(input: KeyUpdateInput) -> Key
check_key_update(input: KeyUpdateInput) -> bool
reveal_key_secret(id: String, secret: KeySecret) -> Option<String>
export_key(id: String) -> bool                                                    // false: cancelled
```
```ts
export type KeySource = { action: 'keep' } | { action: 'set'; value: string } | { action: 'file'; value: string };
export interface KeyUpdate { id: string; basedOn: number; name: string; privateKey: KeySource; /** Missing keeps it. */ passphrase?: string }
updateKey(input), checkKeyUpdate(input), revealKeySecret(id, 'privateKey' | 'passphrase'), exportKey(id)
useKeyUpdate(handle)       // { updateKey, isLoading }, inlineError
useKeyUpdateCheck(handle)  // { checkKeyUpdate, isLoading }, plain useMutation with meta.inlineError
useKeyExport(handle)       // { exportKey, isLoading }, errors go to ErrorAlert
```

- [ ] **Step 1: Tests in `vault/tests.rs`** (fixtures `ED25519` and `rsa_pem_encrypted.pem`, both with passphrase `secret`, and `rsa_pem.pem`, open):
  - `a_key_can_be_renamed_even_without_its_private_key`: after `reset_secrets`, an update with only a name works and `has_private_key` stays false.
  - `a_replaced_private_key_keeps_the_id`: import `ED25519`, a host uses it, update with the open RSA PEM: same id; new `public_key`, `algorithm`, `fingerprint`; `has_passphrase` false; `credentials` of the host give the RSA PEM and no passphrase.
  - `a_wrong_key_or_passphrase_saves_nothing`: garbage PEM → `KEY_INVALID`; encrypted RSA with `Some("")` → `KEY_PASSPHRASE_REQUIRED`, with `Some("nope")` → `KEY_PASSPHRASE_WRONG`; only a passphrase `Some("nope")` for the stored PEM → `KEY_PASSPHRASE_WRONG`; `v.keys()` is unchanged after each. Then encrypted RSA with `None` is saved: the stored `secret` opens it.
  - `only_another_key_changes_the_public_key`: `changes_public_key` is false for a new name and for the same PEM with blank lines around it, true for the RSA PEM; `updated_at` stays the same.
  - `saving_over_a_synced_key_is_refused`: as `saving_over_a_synced_change_is_refused` → `ItemChanged`.
  - `key_secrets_are_given_one_at_a_time`: PEM and `secret` come back; both `None` after `reset_secrets` and for a deleted key; `serde_json` of a `Key` contains neither.
- [ ] **Step 2: Tests in `key_file.rs`**:
  - `file_name`: `"deploy"` → `deploy`; `"prod/web: eu"` → `prod_web_ eu`; `" .. "`, `""` → `key`; `"CON"` → `_CON`; `"운영 키"` stays.
  - `write` (`#[cfg(unix)]` for modes): a new file has mode `0600` and the PEM; a missing final newline is added once; an existing `0644` file with longer content ends as `0600` with exactly the new content.
- [ ] **Step 3: Run** `cargo test --manifest-path src-tauri/Cargo.toml --lib vault` → fails to compile.
- [ ] **Step 4: Implement.**
  - `update_key`: `check_unchanged`, then without a new PEM and passphrase only the name is written and the keychain stays unread. Otherwise inspect the effective PEM with the effective passphrase; store the passphrase only if the PEM needs it (as `import_key` does). A passphrase without any private key is ignored.
  - `file_name`: replace `/ \ : * ? " < > |` and control characters with `_`, trim spaces and dots, prefix Windows device names with `_`, fall back to `key`.
  - `write` on Unix: open with `create(true).write(true).mode(0o600)` and **without** `truncate`, set the permissions on the open file, then `set_len(0)`, then write. The old content must never be readable by others together with the new one.
  - `export_key`: read the secret first (none → `KeyInvalid`), then `blocking_save_file` with `file_name`, then `write`. The PEM never goes to the page.
  - `KeySource::File` shares the size check and reading with `import_key_file`.
  - Update the comments that say private keys never leave Rust (`vault/mod.rs`, `vault/model.rs`, `reveal_password` in `commands.rs`, `hosts.dto.ts`).
- [ ] **Step 5: Five checks**, then commit `feat: change, reveal and export keys`.

---

### Task 8: The key screen

**Files:** Create `src/domain/vault/components/{KeyDetails,KeyEdit}.tsx`. Modify `src/domain/vault/components/{KeyList,KeyEditor,useEditor}.tsx`, `src/domain/vault/queries/keys.tsx` (`useKeys` also returns `isFetching`), `src/shared/i18n/{en,ko}.ts`.

**Interfaces:**
- Consumes: Task 6 `SavedSecretField`, Task 7 APIs.
- Produces: `useEditor` also returns `replace(item)`: shows it without asking, for use after saving. `KeyEditor` keeps only `import` and `generate`.

```ts
type KeyPanel = { kind: 'import' } | { kind: 'generate' } | { kind: 'details'; key: Key } | { kind: 'edit'; key: Key };
```

- [ ] **Step 1: List.** Grid/list switch like the server screen, stored as `keys.view` (`grid` first). A card shows icon, name, algorithm, `serverCount`, and `keyNeedsImport` if it applies; a row the same. The whole item is one button that opens the details (`open`, so unsaved edits ask first), with `aria-pressed` and the `outline-primary` ring for the chosen one. The buttons on items go away: they are in the panel now.
- [ ] **Step 2: `KeyDetails`**, a 340 px panel like `EditorPanel` but not a form. Header: name, edit, close. Body in this order: connected servers with number, names and addresses (hosts with `authKind === 'key'` and this `keyId`), or `noKeyServers`; fingerprint; public key with copy; private key with show and copy; passphrase with show and copy, only if `hasPassphrase`. Footer: delete, export. Without a private key: `keyNeedsImport` instead of the private key, and no export.
  - Show and copy load that one secret with `revealKeySecret`; copy works without showing it. Shown text wraps, scrolls inside at most 160 px and can be selected. A copy confirms with `t.vault.copied` for 2 s (`aria-live`).
  - Loaded values are local state, forgotten on hide, for another key, and when the Vault tab or the "keys" section is hidden (component `key`). A late answer for another key is dropped.
  - Shows the newest version of the key from `keys`; closes when the key is gone and `isFetching` is false.
- [ ] **Step 3: `KeyEdit`** in `EditorPanel`: name; private key as `SavedSecretField multiline` with a "choose file" button below (a chosen path replaces the field, with a button to go back); passphrase as `SavedSecretField`, only when the key has a private key or a new one was given; the hint `keyPassphraseHint`.
  - Submit: an empty name or an emptied private key shows `t.vault.required`. If only the name changed, call `updateKey`. Otherwise `checkKeyUpdate` first; if it says true and servers use the key, ask with `ConfirmDialog`, then `updateKey`.
  - Errors: `KEY_PASSPHRASE_*` at the passphrase (with focus), `KEY_INVALID` and `IO` at the private key, everything else through `showError`. The form keeps its text. Leaving the tab or section hides and forgets loaded values as in Task 6, Step 3.
  - Save and Cancel lead back to the details with `replace`. Import and generate also open the details of the new key.
- [ ] **Step 4: Strings.** The export button uses the existing `upload` icon and shows `exported` for 2 s when `exportKey` gives true.

| key (`vault.`) | en | ko |
|---|---|---|
| `editKey` (replaces `renameKey`) | Edit key | 키 편집 |
| `keyServers` | Servers using it | 연결된 서버 |
| `noKeyServers` | No server uses this key. | 이 키를 쓰는 서버가 없어요. |
| `publicKey` | Public key | 공개키 |
| `copyItem(name)` | Copy {name} | {name} 복사 |
| `exportKey` | Export | 내보내기 |
| `exported` | Saved | 저장했어요 |
| `keyPassphraseHint` | Opens the private key above. Changing it here doesn't change the key file's own passphrase. | 위 개인키를 여는 암호예요. 여기서 바꿔도 개인키 자체의 암호는 바뀌지 않아요. |
| `useStoredKey` | Keep the saved key | 저장된 키 그대로 쓰기 |
| `replaceKeyTitle` | Replace the private key? | 개인키를 바꿀까요? |
| `replaceKeyBody` | These servers accept you again only after you add the new public key to them: | 아래 서버에 새 공개키를 등록해야 다시 접속할 수 있어요. |
| `replaceKey` | Replace | 바꾸기 |

  Fingerprint uses `t.terminal.fingerprint`.
- [ ] **Step 5: Look at it** in the isolated app with keys made for this test only: every row of the spec's section 4; wrong and missing passphrase; replacing a key two servers use, Cancel and confirm; export, then `ls -l` and `ssh-keygen -y -f` on the file; edit, then click another key → asks; 900×600; keyboard only; light/dark, ko/en.
- [ ] **Step 6: Five checks**, then commit `feat: show, edit and export SSH keys`.

---

### Task 9: Real connection steps from Rust

**Files:** Modify `src-tauri/src/domain/ssh/{model,connect,sessions,commands,mod,test_server}.rs`, `src/domain/ssh/apis/terminal.dto.ts`, `src/domain/files/hooks/useFileLink.tsx` (ignores the event).

**Interfaces (produces):**
```rust
#[derive(Clone, Copy, Debug, PartialEq, Serialize)] #[serde(rename_all = "camelCase")]
pub enum ConnectStep { Tcp, Handshake, Auth, Shell }
trait Delegate { fn step(&self, _step: ConnectStep) {} /* … */ }   // PageDelegate sends SessionEvent::Step { step }
```
```ts
export type ConnectStep = 'tcp' | 'handshake' | 'auth' | 'shell';   // SessionEvent gains { type: 'step'; step: ConnectStep }
```

- [ ] **Step 1: Tests.** `TestDelegate` gets `pub steps: Mutex<Vec<ConnectStep>>`. In `connect.rs`:
  - a login gives `[Tcp, Handshake, Auth]`;
  - a closed port gives `[Tcp]` and `CONNECT_FAILED`; the silent listener of `silent_server_times_out` gives `[Tcp, Handshake]` and `CONNECT_TIMEOUT`;
  - a changed host key ends at `Handshake`; a cancelled password at `Auth`.

  In `sessions.rs`:
  - first pane `[Tcp, Handshake, Auth, Shell]`; a second pane on the same server adds only `[Shell]`;
  - when the channels run out (set up as in `opens_another_connection_when_channels_run_out`) the second pane gives `[Shell, Tcp, Handshake, Auth, Shell]`;
  - `a_refused_shell_never_counts_as_connected`: `open_task` with a command the server refuses: no `Connected` among the events, the last one is `Closed { code: Some("CONNECT_FAILED") }`, the last step is `Shell`.
- [ ] **Step 2: Run** `cargo test --manifest-path src-tauri/Cargo.toml --lib ssh` → fails.
- [ ] **Step 3: Implement.**
  - `connect_within`: inside the one `within(limit, …)`, `step(Tcp)`, `TcpStream::connect`, `set_nodelay(true)` (only log a failure), `step(Handshake)`, `client::connect_stream`. Turn the TCP error into `russh::Error::IO` first, so its code stays `CONNECT_FAILED`. After it returns: `step(Auth)`, then `login`.
  - `Inner::channel`: `step(Shell)` before opening a channel on an existing connection, and again after a new login.
  - `Connected` moves from `run` into `read`: sent once, at the first `ChannelMsg::Success` or the first data, whichever comes first, and before that data. Until then each wait is limited by `CHANNEL_LIMIT` → `ConnectTimeout`. `Failure` stays `ConnectFailed("no shell")`.
- [ ] **Step 4: Five checks**, then commit `feat: report each connection step`.

---

### Task 10: The step screen

**Files:** Create `src/utils/connectSteps.ts`, `src/utils/connectSteps.test.ts`, `src/domain/ssh/components/ConnectSteps.tsx`. Modify `src/domain/ssh/hooks/useTerminal.tsx`, `src/domain/ssh/components/TerminalPane.tsx`, `src/shared/i18n/{en,ko}.ts`.

**Interfaces:**
- Consumes: Task 9's event.
- Produces:
```ts
export type StepState = 'done' | 'active' | 'failed' | 'waiting';
export function connectSteps(current: ConnectStep, hasFailed: boolean): { step: ConnectStep; state: StepState }[];
/** The steps cover the terminal; a pane that has old output shows a failure below it instead. */
export function showsSteps(status: PaneStatus, wasConnected: boolean): boolean;
```
`useTerminal` also returns `step: ConnectStep` (starts at `tcp` for every attempt) and `wasConnected: boolean` (stays true for the pane's life).

- [ ] **Step 1: Tests**: `connectSteps('auth', false)` → done, done, active, waiting; `('auth', true)` → done, done, failed, waiting; `('tcp', false)` → active, waiting ×3. `showsSteps`: `connecting` → true either way; `closed` → `!wasConnected`; `connected` → false. Run `mise exec -- yarn test` → fails; implement; passes.
- [ ] **Step 2: `ConnectSteps`**, layout A: centered column over the terminal area with the terminal's background: 64 px tile with `HostIcon`, name, `user@address:port` in mono, the four steps, buttons.
  - Step icon 24 px: `check` on a success tint, `close` on an error tint, `spinner`, or an empty ring with the row at reduced opacity. Each has a text for screen readers from `terminal.stepStates`; the active step is in a `role="status"` region.
  - The failed step shows `errorMessage(code)` instead of its detail, plus `t.terminal.hostKeyChanged` for `HOST_KEY_CHANGED`. Buttons: Cancel (closes the pane) while connecting; Close and Reconnect after a failure.
  - Low panes: the area is a size container (`[container-type:size]`); below 352 px height hide the tile and the details (never a failure's reason); it scrolls if it still doesn't fit.
- [ ] **Step 3: `TerminalPane`**: show it when `showsSteps(…)`, under `PromptDialog`; `PaneClosed` only for a closed pane without the steps. Remove the "connecting" line there; `t.terminal.connecting` stays for SFTP. A failure before the first event (`openTerminal` rejects) shows at `tcp`.
- [ ] **Step 4: Strings** (`terminal.`):

| key | en | ko |
|---|---|---|
| `steps.tcp` | TCP connection | TCP 연결 |
| `steps.handshake` / `handshakeDetail` | SSH handshake / Negotiating encryption | SSH 핸드셰이크 / 암호화 방식 협상 |
| `steps.auth` / `authDetail(user)` | Authentication / Logging in as {user} | 인증 / {user} 계정으로 로그인 |
| `steps.shell` / `shellDetail` | Opening shell / Requesting a terminal | 셸 열기 / 터미널 요청 |
| `stepStates` | done, in progress, failed, waiting | 완료, 진행 중, 실패, 대기 |

- [ ] **Step 5: Look at it** in the isolated app with the Docker test server (`docs/development.md`): new host key, no saved password, wrong password, closed port, an address that doesn't answer with Cancel, `docker restart` then reconnect with old output (steps, then on failure the bar below the old output), second pane, a pane 1/4 of a 900×600 window, Docker shell task, light/dark, ko/en, reduced motion.
- [ ] **Step 6: Five checks**, then commit `feat: show the steps of a connection`.

---

### Task 11: Documents and the whole flow

**Files:** Modify `docs/agents/configuration.md` (secrets paragraph: the three secrets the page may get, one at a time, on a user action; `export_key` writes from Rust), `docs/agents/design.md` (Dropdowns: `SearchSelect`), `docs/agents/architecture.md` (session events: `step`; sync file format 2; the folder tree is tidied on reading), `docs/ui-scenarios/{08-vault,09-terminal,13-sync}.md`, `docs/superpowers/handoff.md`, `docs/superpowers/specs/2026-12-23-bobty-design.md` (one line at "폴더는 한 단계다" and at "저장된 개인 키와 키 암호는 보여주지 않는다" that links to the new spec).

- [ ] **Step 1: Scenarios.** 08: nest, move and delete folders; search in the key picker; move a server and a folder by dragging and by keyboard; edit the password in place (step 3 there describes the old buttons); key details, edit, replace, export. 09: steps while connecting, failure at a step, reconnect with old output. 13: the tree arrives on the second device; a device with v0.1.0 gets `errors.SYNC_TOO_NEW`. Add `BOBTY_KEYCHAIN_SUFFIX` and the identifier to 08's and 09's preconditions.
- [ ] **Step 2: Two devices**: `node scripts/fake-gist.mjs 4848 <scratchpad>/gists.json`, builds `uitest` and `uitest2`. Tree of three levels with servers on A → identical on B. Move a folder on B → A. Delete on A while B adds a folder inside it → visible at the top on both. Replace a key's private key on A → B logs in with it.
- [ ] **Step 3: Update from v0.1.0**: there is no `v0.1.0` tag; its code is commit `ae3e230`. In a separate worktree at that commit, run the app with identifier `com.bobpark.bobty.uitest3` and suffix `uitest3`, add folders, servers and a key, quit, then start this branch with the same identifier and suffix: everything is there, folders at the top, passwords still work.
- [ ] **Step 4: Run scenarios** 08, 09 and 13 with `docs/agents/ui-testing.md`, and write the report.
- [ ] **Step 5: Five checks**, then commit `docs: describe folders, keys and connection steps`.

After this task: whole-branch review, then `better-interface` on the changed screens (AGENTS.md, "Before finishing a branch"), then `superpowers:finishing-a-development-branch`.
