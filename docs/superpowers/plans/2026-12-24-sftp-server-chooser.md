# SFTP Server Chooser Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The SFTP server chooser shows one folder level at a time with a clickable path line, instead of flattened `prod / web` rows.

**Architecture:** `HostChooser` keeps its single flat `items` listbox and its `folder` state. A new pure helper returns the folders directly below the open one; a path line above the list replaces the "back" row. No new component.

**Tech Stack:** React 19, Tailwind 4 + daisyUI 5, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-24-sftp-server-chooser-design.md`

## Global Constraints

- Run every `yarn` command through mise (`mise exec -- yarn …`).
- No dependency changes.
- Colors only from `globals.css` tokens; every user-visible string in `src/shared/i18n/{en,ko}.ts`.
- Component body keeps the section order in `docs/agents/conventions/react-sections.md`.
- Dev run must not touch the installed app's data: `BOBTY_KEYCHAIN_SUFFIX=uitest yarn dotenv -e .env.development.local -- yarn tauri dev --config '{"identifier":"com.bobpark.bobty.uitest"}'`.
- Commits: `<prefix>: <subject>`, ending with the session's attribution lines.

## Review Focus

1. The open folder is deleted (other window, sync) while the chooser is open → the chooser shows the top level, not an empty list. (Task 1 test, Task 2 code)
2. A server whose folder no longer exists → shown at the top level, as `visibleHosts` already does. (existing test; Task 2 must keep passing `groups.map((g) => g.id)`)
3. A folder with servers only in sub-folders → listed, with the sub-folders' servers in its count. (Task 1 test)
4. A folder with no servers anywhere below → hidden. (Task 1 test)
5. Long folder names in the path line → truncate inside the pane, full path in `data-tip`; no horizontal scroll. (Task 2, checked in the running app)

---

### Task 1: `childFolders` helper

**Files:**
- Modify: `src/utils/hostList.ts` (replace `folderCounts`, lines 43–50)
- Test: `src/utils/hostList.test.ts` (replace the two `folderCounts` tests)

**Interfaces:**
- Produces: `childFolders(hosts: Host[], groups: Group[], parentId?: string): { group: Group; count: number }[]` — the folders directly inside `parentId` (top level when `undefined`), by name, `count` including sub-folders, without folders whose count is 0. `[]` for an unknown `parentId`.

- [ ] **Step 1: Replace the two `folderCounts` tests with these**

```ts
const GROUPS = [
  { id: 'prod', name: 'prod' },
  { id: 'web', name: 'web 10', parentId: 'prod' },
  { id: 'db', name: 'web 2', parentId: 'prod' },
  { id: 'deep', name: 'deep', parentId: 'db' },
  { id: 'empty', name: 'empty' },
];
const NESTED = [host('a', { groupId: 'web' }), host('b', { groupId: 'deep' }), host('c')];
const counts = (parentId?: string) => childFolders(NESTED, GROUPS, parentId).map(({ group, count }) => [group.id, count]);

void test('childFolders lists the top folders that hold servers, counting sub-folders', () => {
  assert.deepEqual(counts(), [['prod', 2]]);
});

void test('childFolders lists only the folders directly inside, by name', () => {
  assert.deepEqual(counts('prod'), [
    ['db', 1],
    ['web', 1],
  ]);
});

void test('childFolders is empty for a folder that is gone', () => {
  assert.deepEqual(counts('deleted'), []);
});
```

- [ ] **Step 2: Run `mise exec -- yarn test`** — expect FAIL: `childFolders` is not exported.

- [ ] **Step 3: Implement `childFolders` in `src/utils/hostList.ts`, deleting `folderCounts`**

Walk `folderTree(groups, hosts)` (it already sorts by name and sums `count`); drop the now-unused `visibleRows` import.

- [ ] **Step 4: Run `mise exec -- yarn test`** — expect PASS. (`yarn typecheck` fails until Task 2: `HostChooser` still imports `folderCounts`.)

- [ ] **Step 5: Do not commit yet** — commit together with Task 2 so the branch always type-checks.

### Task 2: One level at a time in `HostChooser`

**Files:**
- Modify: `src/domain/files/components/HostChooser.tsx`
- Modify: `src/shared/i18n/en.ts`, `src/shared/i18n/ko.ts` (`files` section, next to `chooseServer`)

**Interfaces:**
- Consumes: `childFolders` (Task 1); `folderPath(groups, id): Group[]` from `@/utils/folderTree`.

- [ ] **Step 1: Add the string** `files.folderPath`: en `'Folder path'`, ko `'폴더 경로'`.

- [ ] **Step 2: Change the state and the items**

- `folder` state becomes an id: `useState(current?.groupId)` (opens in the current server's folder; top level when choosing for the first time).
- `const path = folderPath(groups, folder)`; `const open = path.at(-1)?.id` — an id that no longer exists gives `[]`, so the chooser falls back to the top. Pass `folderId: open` to `visibleHosts`.
- `folders = flat ? [] : childFolders(hosts, groups, open)`.
- Remove the `back` item kind everywhere (type, `items`, `handlePick`, render).
- `handleFolder(id?: string)` keeps resetting `marked` to 0 and also refocuses the input.
- Escape order: clear the query → `handleFolder(path.at(-2)?.id)` when `open` → `onBack`.

- [ ] **Step 3: Change the rendering**

- Path line, between the search field and the listbox, only when `open && !flat`: `<nav aria-label={t.files.folderPath}>` with `t.vault.all` and each ancestor as a `<button type="button">` (`hover:bg-subtle rounded-lg`, `text-muted`, default focus ring) calling `handleFolder`, separated by an `aria-hidden` `›`; the last name is plain `font-semibold` text with `aria-current="true"`. One line: `flex min-w-0`, each name `truncate`, `data-tip` with the full name.
- Folder row: the folder's own `group.name` (not `folderPathName`), the count, then a chevron: `<Icon name="down" />` in a `-rotate-90` span, as `FolderTree` does (`right` is the upload arrow).
- Headings: keep `t.vault.folders` above the first folder; above the first server show `t.vault.servers` (the path line now names the folder).
- An open folder can no longer be empty of both folders and servers unless it is gone, so no new empty state.
- Search results are unchanged, including the folder path at the right of each server row.

- [ ] **Step 4: Run the five checks**

```bash
mise exec -- yarn test && mise exec -- yarn typecheck && mise exec -- yarn lint
cargo test --manifest-path src-tauri/Cargo.toml --lib && cargo fmt --manifest-path src-tauri/Cargo.toml --check
```

Expected: all pass.

- [ ] **Step 5: Look at it in the running app** (command in Global Constraints)

In the Vault make `prod` → `web`, `db` with servers, one empty folder, one server without a folder. In SFTP check: top level lists `prod` with the summed count and hides the empty folder; Enter and click go in; the path line and Esc go up one level; search is flat; reopening the chooser from a connected server starts in its folder with the check mark; a long folder name truncates. Repeat in light/dark and 한국어/English.

- [ ] **Step 6: Commit**

```bash
git add src/utils/hostList.ts src/utils/hostList.test.ts src/domain/files/components/HostChooser.tsx src/shared/i18n/en.ts src/shared/i18n/ko.ts
git commit -m "feat: browse the SFTP servers one folder at a time"
```
