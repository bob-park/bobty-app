# Server and Folder Menu Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One menu for servers and folders, opened by right-click or `...`, with a server duplicate that only needs the changed IP digits.

**Architecture:** A new shared `Menu` on top of the existing `Popover` draws the menu. `HostList` owns which item's menu is open; one `contextmenu` listener per list finds the item by its existing `data-move-*` attribute. A server copy is a prefilled "Add server" form whose untouched password is copied in Rust on save. A folder copy is one Rust transaction.

**Tech Stack:** Rust (rusqlite, serde), React 19, React Query, Tailwind 4, `node:test`. Nothing new.

**Spec:** `docs/superpowers/specs/2026-12-29-context-menu-design.md`. Mockup C: `.superpowers/brainstorm/89111-1798522942/content/context-menu.html` (local, git-ignored).

## Global Constraints

- Branch `feature/context-menu`. No new dependency, no migration, no change to `src-tauri/tauri.conf.json`.
- **The installed Bobty on this Mac holds real data.** Start the app only with: `mise exec -- yarn dotenv -e .env.development.local -- yarn tauri dev --config '{"identifier":"com.bobpark.bobty.dev","productName":"Bobty Dev"}'`. Never open, copy or change `~/Library/Application Support/com.bobpark.bobty/`.
- A stored password reaches the page only when the user asks to see it.
- Every visible string is in both `src/shared/i18n/en.ts` and `ko.ts`; colors only through the semantic classes; read `docs/design/` and `docs/agents/design.md` before UI work.
- Run `yarn`/`node` through `mise exec --`. Commit messages follow `docs/agents/workflow/commit-messages.md` and end with the session's attribution lines.
- Components are not unit-tested in this repo (`docs/agents/testing.md`): decisions go into tested functions in `src/utils/`, the rest is checked in the running app (Task 5).

## Review Focus

1. The password disappears or the source is deleted while its copy is being edited: saving fails with an error, no server without a password appears. (Task 1 tests)
2. The address is a host name, IPv6, or only looks like IPv4: no odd part is selected, the cursor is at the end. (Task 1 test)
3. A folder is deleted from the tree while another folder is open: the open folder stays open. (Task 4, checked in Task 5)
4. The menu is opened near the right or bottom edge, or in a 900×600 window: all of it is on screen. (Task 3 test, checked in Task 5)
5. Duplicate is picked while another form has unsaved edits: it asks before losing them. (Checked in Task 5)

---

### Task 1: A server copy is a prefilled form

Reachable at the end of this task through the existing copy button in the edit panel.

**Files:**
- Modify: `src-tauri/src/domain/vault/{model,hosts,commands}.rs`, `src-tauri/src/lib.rs:173`
- Modify: `src/domain/vault/apis/{hosts.ts,hosts.dto.ts}`, `src/domain/vault/queries/hosts.tsx`
- Modify: `src/domain/vault/components/{HostEditor,HostList}.tsx`, `src/utils/passwordInput.ts`
- Create: `src/utils/hostCopy.ts`
- Test: `src-tauri/src/domain/vault/tests.rs`, `src/utils/hostCopy.test.ts`, `src/utils/passwordInput.test.ts`

**Interfaces produced:**
- Rust: `SecretInput::Copy(String)`: the id of the host whose password to take. JSON `{ "action": "copy", "value": "<id>" }`.
- TS: `SecretInput` gains `{ action: 'copy'; value: string }`.
- `lastOctet(address: string): [start: number, end: number] | undefined`
- `nameForCopy(host: Pick<Host, 'name' | 'address'>, copyName: (name: string) => string): string`
- `passwordToSave(hadPassword: boolean, input: SecretInput, copyOf?: string): SecretInput`
- In `HostList.tsx`: `type HostForm = { kind: 'edit'; host: Host } | { kind: 'copy'; host: Host } | { kind: 'new'; folderId?: string }`, used as `useEditor<HostForm>()`.

- [ ] **Step 1: Rust tests.** Replace `duplicate_keeps_a_working_password` with:

```rust
#[test]
fn a_copied_password_works_for_the_new_host() {
    let f = Fixture::new();
    let v = f.vault();
    let host = v.save_host(with_password("hunter2")).unwrap();
    let copy = v
        .save_host(HostInput {
            address: "192.168.0.12".into(),
            password: SecretInput::Copy(host.id.clone()),
            ..input()
        })
        .unwrap();
    assert_ne!(copy.id, host.id);
    assert_eq!(v.host_password(&copy.id).unwrap().unwrap().as_str(), "hunter2");
    assert_eq!(v.host_password(&host.id).unwrap().unwrap().as_str(), "hunter2");
}

#[test]
fn a_password_that_cannot_be_copied_saves_nothing() {
    let f = Fixture::new();
    let v = f.vault();
    let copy_of = |id: &str| HostInput {
        password: SecretInput::Copy(id.into()),
        ..input()
    };
    let gone = v.save_host(with_password("one")).unwrap();
    v.delete_host(&gone.id).unwrap();
    invalid(v.save_host(copy_of(&gone.id)));

    let without = v.save_host(input()).unwrap();
    let r = v.save_host(copy_of(&without.id));
    assert!(matches!(r, Err(AppError::SecretUnreadable)), "{r:?}");
    assert_eq!(v.hosts().unwrap().len(), 1);
}
```

- [ ] **Step 2:** `cargo test --manifest-path src-tauri/Cargo.toml --lib vault` → fails to compile, no variant `Copy`.
- [ ] **Step 3: Implement.** Add the variant. In `save_host`, resolve it before the insert: `self.host(source)?` (a missing host is `InvalidInput`), then its `host_password`, where `None` is `AppError::SecretUnreadable`; seal the result for the new id. Leave `duplicate_host` for Step 8.
- [ ] **Step 4:** Run the command of Step 2 → passes.
- [ ] **Step 5: TS tests.**

```ts
// hostCopy.test.ts
test('finds the last part of an IPv4 address', () => {
  assert.deepEqual(lastOctet('192.168.0.11'), [10, 12]);
  assert.deepEqual(lastOctet('10.0.0.5'), [7, 8]);
});
test('finds nothing in other addresses', () => {
  for (const address of ['web.example.com', 'fe80::1', '::ffff:10.0.0.5', '10.0.0', '1.2.3.4.5', '1.2.3.999', '10.0.0.5.nip.io', '']) {
    assert.equal(lastOctet(address), undefined, address);
  }
});
test('names a copy, but not after the old address', () => {
  const copyName = (name: string) => `${name} copy`;
  assert.equal(nameForCopy({ name: 'web', address: '10.0.0.5' }, copyName), 'web copy');
  assert.equal(nameForCopy({ name: '10.0.0.5', address: '10.0.0.5' }, copyName), '');
});
// passwordInput.test.ts
test('a copy takes an untouched password from its source', () => {
  assert.deepEqual(passwordToSave(true, { action: 'keep' }, 'a'), { action: 'copy', value: 'a' });
  assert.deepEqual(passwordToSave(true, { action: 'set', value: 'x' }, 'a'), { action: 'set', value: 'x' });
  assert.deepEqual(passwordToSave(true, { action: 'set', value: '' }, 'a'), { action: 'clear' });
  assert.deepEqual(passwordToSave(false, { action: 'keep' }, 'a'), { action: 'keep' });
});
```

- [ ] **Step 6:** `mise exec -- yarn test` → the new tests fail. Implement the three functions → all pass. `hostCopy.ts` uses `@/` only in `import type`.
- [ ] **Step 7: The form.**
  - `HostEditor` gets `copyOf?: Host` and `onDuplicate: () => void`. Its initial values come from `host ?? copyOf`; with `copyOf` the name is `nameForCopy(copyOf, t.vault.copyName)`, and the folder is `copyOf.groupId`.
  - With `copyOf` it stays an add: title `t.vault.addServer`, no delete or copy button, no `id`/`basedOn` in the input, and `passwordToSave(…, copyOf.id)`. The password field has `hasSaved` and `load` from `host ?? copyOf`.
  - With `copyOf` the name has no `autoFocus`; on mount the address is focused and `lastOctet` selected, or the cursor put at its end. This must not call `onDirty`.
  - The copy button calls `onDuplicate` alone (no `onLeave` around it: `open` already asks).
  - `HostList` uses `HostForm`. "Add server" opens `{ kind: 'new' }`, which follows the open folder as today; a given `folderId` stays fixed. Only `kind: 'edit'` counts for `selected`, `editedId` and closing the panel on delete.
- [ ] **Step 8:** Delete `duplicate_host` (vault method, command, `lib.rs` entry) and `duplicateHost`/`useHostDuplicate`. `grep -rn "duplicate_host\|duplicateHost\|useHostDuplicate" src src-tauri/src` → nothing.
- [ ] **Step 9:** Run the five checks (Task 5, Step 1) → pass. Commit: `feat: open a prefilled form to duplicate a server`.

---

### Task 2: Copy a folder with everything in it

**Files:**
- Modify: `src-tauri/src/domain/vault/{groups,commands}.rs`, `src-tauri/src/lib.rs`
- Modify: `src/domain/vault/apis/groups.ts`, `src/domain/vault/queries/groups.tsx`, `src/domain/vault/components/FolderDialogs.tsx`, `src/utils/folderTree.ts`, `src/shared/i18n/{en,ko}.ts`
- Test: `src-tauri/src/domain/vault/tests.rs`, `src/utils/folderTree.test.ts`

**Interfaces:**
- Consumes: `SecretInput::Copy` (Task 1).
- Produces:
  - `Vault::duplicate_group(&self, id: &str, name: &str) -> AppResult<Group>`; command `duplicate_group(id, name)`, `#[tauri::command(async)]` because it may open the keychain.
  - `duplicateGroup({ id, name }: { id: string; name: string }): Promise<Group>`; `useGroupDuplicate(handle) => { duplicateGroup, isLoading }`
  - `folderContent(groups: Group[], hosts: Host[], id: string): { folders: number; servers: number }`: everything below, without the folder itself.
  - `FolderDuplicateDialog({ folder, groups, hosts, onConfirm, onClose })`

- [ ] **Step 1: Rust tests.**

```rust
#[test]
fn duplicating_a_folder_copies_everything_in_it() {
    let f = Fixture::new();
    let v = f.vault();
    let top = v.save_group(None, "top", None).unwrap();
    let ops = v.save_group(None, "ops", Some(&top.id)).unwrap();
    let web = v.save_group(None, "web", Some(&ops.id)).unwrap();
    v.save_host(HostInput { group_id: Some(web.id.clone()), ..with_password("hunter2") }).unwrap();
    v.save_host(HostInput { name: "db".into(), group_id: Some(ops.id.clone()), ..input() }).unwrap();
    v.save_host(HostInput { name: "outside".into(), group_id: Some(top.id.clone()), ..input() }).unwrap();

    let copy = v.duplicate_group(&ops.id, "ops copy").unwrap();

    assert_eq!((copy.name.as_str(), copy.parent_id.as_deref()), ("ops copy", Some(top.id.as_str())));
    let groups = v.groups().unwrap();
    assert_eq!(groups.len(), 5);
    let inner = groups.iter().find(|g| g.parent_id.as_ref() == Some(&copy.id)).unwrap();
    assert_eq!(inner.name, "web");
    let hosts = v.hosts().unwrap();
    assert_eq!(hosts.len(), 5);
    let copied = hosts.iter().find(|h| h.group_id.as_ref() == Some(&inner.id)).unwrap();
    assert_eq!(v.host_password(&copied.id).unwrap().unwrap().as_str(), "hunter2");
    let db = hosts.iter().find(|h| h.group_id.as_ref() == Some(&copy.id)).unwrap();
    assert_eq!((db.name.as_str(), db.has_password), ("db", false));
}

#[test]
fn a_folder_that_cannot_be_copied_whole_is_not_copied() {
    let f = Fixture::new();
    let v = f.vault();
    let ops = v.save_group(None, "ops", None).unwrap();
    for name in ["a", "b"] {
        v.save_host(HostInput { name: name.into(), group_id: Some(ops.id.clone()), ..with_password("x") }).unwrap();
    }
    // The second one can't be read.
    f.conn.execute("UPDATE vault_hosts SET password = x'00' WHERE name = 'b'", []).unwrap();
    assert!(v.duplicate_group(&ops.id, "ops copy").is_err());
    assert_eq!((v.groups().unwrap().len(), v.hosts().unwrap().len()), (1, 2));
    invalid(v.duplicate_group("missing", "copy"));
}
```

- [ ] **Step 2:** `cargo test --manifest-path src-tauri/Cargo.toml --lib vault` → no method `duplicate_group`.
- [ ] **Step 3: Implement** in one `unchecked_transaction`, like `delete_group`. Read `groups()` and `hosts()` once before writing. Copy folders from the top down with `save_group`, keeping a map from old to new id, then each host in the map with `save_host`: every field kept, `password` is `Copy(host.id)` when `has_password`, otherwise `Keep`. Add and register the command. Run Step 2 again → passes.
- [ ] **Step 4: TS test**, using `GROUPS` and `HOSTS` of `folderTree.test.ts`; see it fail, then implement with `subtreeIds`:

```ts
test('counts everything below a folder', () => {
  assert.deepEqual(folderContent(GROUPS, HOSTS, 'prod'), { folders: 3, servers: 3 });
  assert.deepEqual(folderContent(GROUPS, HOSTS, 'dev'), { folders: 0, servers: 0 });
});
```

- [ ] **Step 5:** Add the api, hook and dialog. The dialog is a `ConfirmDialog` with icon `copy`, label `t.vault.duplicate`, title `duplicateFolderTitle(name)` and body `duplicateFolderBody(folders, servers)`; like `deleteFolderBody`, a count of 0 is left out:

| Key | ko | en |
|---|---|---|
| `duplicateFolderTitle` | `“${name}” 폴더를 복제할까요?` | `Duplicate “${name}”?` |
| `duplicateFolderBody` | `안에 있는 폴더 2개와 서버 8개도 함께 복제해요.` | `The 2 folders and 8 servers inside are duplicated too.` (singular: `The 1 server inside is duplicated too.`) |

- [ ] **Step 6:** Run the five checks → pass. Commit: `feat: duplicate a folder with everything in it`.

---

### Task 3: The menu component

**Files:**
- Create: `src/shared/components/Menu.tsx`
- Modify: `src/shared/components/Popover.tsx`, `src/shared/components/icons/Icon.tsx`, `src/utils/listbox.ts`
- Test: `src/utils/listbox.test.ts`

**Interfaces produced:**

```ts
// listbox.ts: at the point, moved left and up as far as needed to stay 8px inside the window
placeAt(point: { x: number; y: number }, size: Size, view: Size): { left: number; top: number; maxHeight: number }

// Popover.tsx: new optional prop; with it `placeAt` is used instead of `placeBelow`
at?: { x: number; y: number }

// Menu.tsx
export interface MenuItem { icon: IconName; label: string; danger?: boolean; onPick: () => void }
interface MenuProps {
  title: string;
  subtitle: string;
  /** The large ones at the top. */
  quick: MenuItem[];
  /** A line is drawn between groups. */
  groups: MenuItem[][];
  /** The `...` button: a press on it doesn't count as outside. */
  anchor: HTMLElement;
  at: { x: number; y: number };
  onClose: () => void;
}
```

- [ ] **Step 1: Test**, see it fail, implement `placeAt`:

```ts
test('a menu opens at the pointer and stays in the window', () => {
  const size = { width: 236, height: 300 };
  const view = { width: 900, height: 600 };
  assert.deepEqual(placeAt({ x: 100, y: 100 }, size, view), { left: 100, top: 100, maxHeight: 584 });
  assert.deepEqual(placeAt({ x: 880, y: 590 }, size, view), { left: 656, top: 292, maxHeight: 584 });
  assert.deepEqual(placeAt({ x: 100, y: 50 }, { width: 236, height: 700 }, view), { left: 100, top: 8, maxHeight: 584 });
});
```

- [ ] **Step 2:** Add the icon `more`: `<path strokeWidth="3" d="M5 12h.01M12 12h.01M19 12h.01" />`.
- [ ] **Step 3: Build `Menu`** on `Popover`, looking like mockup C:
  - 236px wide, `p-1.5`; header with the title in semibold and the subtitle muted, 11px (mono for an address), both truncated; `quick` in a 3-column grid of `bg-subtle` tiles, icon above an 11px label that may wrap to two lines; then rows as in `Listbox`; `danger` in `text-error`.
  - `role="menu"` named by the title, `<button role="menuitem">` items, separators `role="separator"`. The marked item gets `bg-accent-subtle` on hover and focus.
  - The first item is focused on mount. `stepOption` moves over all items in reading order; Left and Right act as Up and Down in the tiles. `Tab` and `Escape` close it; both, and picking, first return the focus to `anchor.closest('[role="treeitem"]') ?? anchor`. `Escape` must not reach the document.
  - Picking runs in this order: `flushSync(onClose)`, focus back, `onPick()`. `useVaultMove` refuses to start while a popover is open, and `useEditor` remembers the focused element as the one to return to.
  - A right-click on the menu itself does nothing (`preventDefault`).
- [ ] **Step 4:** Run the five checks → pass. Commit: `feat: add a menu component`.

---

### Task 4: Menus on servers and folders

**Files:**
- Create: `src/domain/vault/components/VaultMenus.tsx` (`HostMenu`, `FolderMenu`: labels and order only, actions come in as props)
- Modify: `src/domain/vault/components/{HostList,HostItem,FolderTree}.tsx`, `src/domain/vault/hooks/useVaultMove.tsx` (export `Item` and `itemAt`), `src/shared/i18n/{en,ko}.ts`

**Interfaces:**
- Consumes: `HostForm` (Task 1); `useGroupDuplicate`, `folderContent`, `FolderDuplicateDialog` (Task 2); `Menu` (Task 3).
- Produces: every `...` is an `IconButton` with `icon="more"`, `data-more`, `data-no-drag`, `aria-haspopup="menu"`, `aria-expanded`, label `t.vault.menuOf(name)`. `HostItem` and `FolderTree` get `onMenu: (item: Item, anchor: HTMLElement) => void` and the id whose menu is open.

- [ ] **Step 1: Strings.**

| Key | ko | en |
|---|---|---|
| `menuOf(name)` | `${name} 메뉴` | `Menu for ${name}` |
| `connect` | 접속 | Connect |
| `sftp` | SFTP | SFTP |
| `openFolder` | 열기 | Open |
| `edit` | 편집 | Edit |
| `rename` | 이름 변경 | Rename |
| `move` | 옮기기 | Move |
| `copyAddress` | 주소 복사 | Copy address |

- [ ] **Step 2: The menus.** `edit`, `trash` etc. are icons; `|` is a separator.
  - Server: title name, subtitle `username@address`. Tiles: `connect` (terminal), `sftp` (folder), `duplicate` (copy). Rows: `edit` (edit), `move` (right), `copyAddress` (globe) | `delete` (trash, danger).
  - Folder: title name, subtitle `t.vault.folder`. Tiles: `openFolder` (folder), `addServer` (plus), `duplicate` (copy). Rows: `newFolder` (newFolder) | `rename` (edit), `move` (right) | `delete` (trash, danger).
- [ ] **Step 3: Opening.** `HostList` holds `{ item: Item; anchor: HTMLElement; at: { x; y } }`, and renders the menu once, outside the lists, with a new `key` per opening; it closes when the item no longer exists.
  - `...`: `at` is the button's left edge and 4px below it; pressing it again closes the menu.
  - Right-click: `onContextMenu` on the two elements that have `onPointerDown={handlePointerDown}`. With an `itemAt(target)`, `preventDefault` and open at the pointer, `anchor` being the `[data-more]` in that source. Elsewhere, nothing changes.
  - `Shift+F10` on the same two elements opens it for the focused item like `...` does.
- [ ] **Step 4: Places.**
  - `HostItem`: actions are trash, edit, `...`; `onMove` and `onOpenFiles` go. The address strip's reserve becomes `calc(100% - 6.625rem)`; fix its comment.
  - Folder card: a button can't hold a button, so follow `HostItem`: `data-move-folder`, `data-drop`, `data-hover` and the look move to the wrapper, an `absolute inset-0` button (named by the folder, count as `aria-description`) opens it, and `...` lies on top.
  - `FolderTree` row: `...` after the count, 24px, `tabIndex={-1}`, its click stopped from selecting; none on "All". The row's `onKeyDown` ignores keys from its inner button.
  - Open folder's header: edit, trash, `...` with the menu of that folder.
- [ ] **Step 5: Actions.**
  - Server duplicate: `open({ kind: 'copy', host })`. Copy address: `copyText(host.address)`. Add server: `open({ kind: 'new', folderId: id })`. New folder: `setNamingFolder({ name: '', parentId: id })`. The rest use the existing handlers.
  - Folder duplicate: name `t.vault.copyName(name)`; ask with `FolderDuplicateDialog` unless `folderContent` is all 0; ignore a second confirm while saving. On success close the dialog and `handleReveal(copy)`; the open folder stays.
  - Deleting a folder calls `handleOpenFolder(parentId)` only when it was the open one.
- [ ] **Step 6:** Remove `moveItem` and `openFiles` from the dictionaries if nothing uses them. Run the five checks → pass. Commit: `feat: add a menu to servers and folders`.

---

### Task 5: Check in the app and update the docs

**Files:** Modify `docs/ui-scenarios/08-vault.md`, `docs/agents/design.md`

- [ ] **Step 1: The five checks**, all exit 0:

```bash
cargo test --manifest-path src-tauri/Cargo.toml --lib
cargo fmt --manifest-path src-tauri/Cargo.toml --check
mise exec -- yarn test
mise exec -- yarn typecheck
mise exec -- yarn lint
```

- [ ] **Step 2: Start the app** with the command in Global Constraints. `lsof -p <pid> | grep app.db` of the development process shows only `…/com.bobpark.bobty.dev/app.db`; anything else: stop it at once and tell the user. Don't quit the installed app.
- [ ] **Step 3: Check** (see `docs/agents/ui-testing.md`), using servers made for the test and removed afterwards:
  - Right-click and `...` show the same items on a server card, a list row, a folder card and a tree row; the header's `...` too. Neither connects, opens or drags. Ctrl-click on macOS as well.
  - Duplicate a server with a password: type `12`, Enter; the copy has the new address, and its eye button shows the password. Cancel leaves nothing. A server named by its address gets the new address as its name.
  - Review Focus 3, 4 and 5. For 5: edit a server's name, then Duplicate from another one's menu; `discardTitle` is asked.
  - Every other menu action, including Move, starts what it names. Folder duplicate asks, and shows the copy in the tree.
  - Keyboard: `Shift+F10`, arrows, `Home`, `End`, `Enter`; after `Escape` the focus is back. Tab still passes the tree in one stop.
  - Light and dark, 한국어 and English, cards and list, 900×600: nothing is cut off or overlaps.
- [ ] **Step 4: Docs.**
  - `08-vault.md`: steps 6, 7 and 14 use the menu instead of the removed buttons; new steps with expected results for both duplicates.
  - `design.md`: in "Rules", an entry that actions on an item go in `Menu`, opened by both right-click and `...`.
- [ ] **Step 5:** Commit: `docs: describe the server and folder menu`. Then the whole-branch review, and the `better-interface` step of `AGENTS.md` ("Before finishing a branch").
