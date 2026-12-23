# Bobty Stage 1: Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the template into an app named Bobty: name, updater public key, icons, and Apache 2.0 license, with the sample greeting removed.

**Architecture:** No new runtime code. One Node test (`scripts/app-identity.test.mjs`) pins the values that must agree across config, scripts and lock files, and fails on any leftover template name. Everything else is renaming, asset generation and docs.

**Tech Stack:** Tauri 2, Rust 2024, React 19, `node:test`, Tauri CLI (`tauri icon`).

**Spec:** `docs/superpowers/specs/2026-12-23-bobty-design.md` (sections 10 and 11, stage 1)

## Global Constraints

- productName and main window title: `Bobty`. Identifier: `com.bobpark.bobty`.
- npm and Rust package: `bobty`. Rust library: `bobty_lib`. Repository: `bob-park/bobty-app`.
- Updater key store items: `tauri-updater-bobty`, `tauri-updater-bobty-pw`, so `APP_NAME` / `$AppName` is `bobty`.
- The updater private key exists only on the release machines. Never generate a key, run a release script, or run a full `yarn tauri build` here.
- Do not edit version numbers or `src-tauri/src/shared/migrations/0001_init.sql`.
- No new dependencies in this stage. The crates approved in the spec arrive with the stages that use them.
- Run `node`/`yarn` through mise (`mise exec -- yarn …`).
- User-visible strings live only in `src/shared/i18n/{en,ko}.ts`.
- Work on `feature/bobty`. Commit messages follow `docs/agents/workflow/commit-messages.md`. Do not push.

## Review Focus

1. `plugins.updater.pubkey` differs from `src-tauri/updater.key.pub`: every update would be rejected. They must match and decode to a minisign public key. (Task 1)
2. `CRATE_NAME` differs from the Cargo package: the version-bump workflow fails on the next merge. They must match, in `Cargo.lock` too. (Task 1)
3. Release scripts look for bundle files under the old product name: the release fails after a long build. File prefixes must equal `productName`. (Task 1)
4. The updater endpoint and the scripts' `REPO` point at different repositories: users never see updates. All must name `bob-park/bobty-app`. (Task 1)
5. The macOS tray image loses transparency: the menu bar shows a solid square. It must be 44×44 RGBA with transparent corners. (Task 2)

---

### Task 1: Rename to Bobty

**Files:**
- Create: `scripts/app-identity.test.mjs`
- Modify (config): `package.json`, `src-tauri/Cargo.toml`, `src-tauri/src/main.rs`, `src-tauri/tauri.conf.json`, `index.html`, `src/shared/store/rootStore.ts` (devtools `name: 'bobty'`)
- Modify (scripts): `bump-version-up.sh`, `scripts/bump-version-up.test.mjs`, `scripts/latest-json.mjs`, `scripts/latest-json.test.mjs`, `scripts/load-updater-key-macos.sh`, `scripts/load-updater-key-windows.ps1`, `scripts/release-macos.sh`, `scripts/release-windows.ps1`
- Modify (names in docs): `README.md`, `AGENTS.md`, `docs/release.md`, `docs/development.md`, `docs/agents/{overview,build-run,configuration,ui-testing}.md`, `docs/agents/workflow/{release,versioning}.md`, `docs/ui-scenarios/01-launch-quit.md`
- Regenerate: `src-tauri/Cargo.lock`, `yarn.lock`
- Add to git: `src-tauri/updater.key.pub` (already on disk, provided by the user; do not change it)

**Interfaces:**
- Produces: `scripts/app-identity.test.mjs`, which Tasks 2 and 4 extend. It defines `const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8")` and `const conf = JSON.parse(read("src-tauri/tauri.conf.json"))`.

- [ ] **Step 1: Write the failing test** `scripts/app-identity.test.mjs`

```js
// Pins the names that must agree across config, scripts and lock files.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
const REPO = "bob-park/bobty-app";

test("app config carries the Bobty names", () => {
  assert.equal(conf.productName, "Bobty");
  assert.equal(conf.identifier, "com.bobpark.bobty");
  assert.equal(conf.app.windows.find((w) => w.label === "main").title, "Bobty");
  assert.equal(JSON.parse(read("package.json")).name, "bobty");
  assert.match(read("index.html"), /<title>Bobty<\/title>/);
});

test("crate name agrees with the version-bump script and Cargo.lock", () => {
  const toml = read("src-tauri/Cargo.toml");
  assert.match(toml, /\[package\]\nname = "bobty"\n/);
  assert.match(toml, /\[lib\]\nname = "bobty_lib"\n/);
  assert.match(read("bump-version-up.sh"), /^CRATE_NAME="bobty"$/m);
  assert.match(read("src-tauri/Cargo.lock"), /^name = "bobty"$/m);
});

test("updater public key matches the committed key file", () => {
  const { pubkey } = conf.plugins.updater;
  assert.equal(pubkey, read("src-tauri/updater.key.pub").trim());
  assert.match(Buffer.from(pubkey, "base64").toString(), /minisign public key/);
});

test("updater endpoint and release scripts use the same repository", () => {
  assert.deepEqual(conf.plugins.updater.endpoints, [`https://github.com/${REPO}/releases/latest/download/latest.json`]);
  for (const f of ["scripts/release-macos.sh", "scripts/release-windows.ps1", "scripts/latest-json.mjs"]) {
    assert.match(read(f), new RegExp(`repo\\s*=\\s*"${REPO}"`, "i"), f);
  }
});

test("release scripts look for bundles named after productName", () => {
  const mac = read("scripts/release-macos.sh");
  assert.ok(mac.includes(`/dmg/${conf.productName}_\${VERSION}_aarch64.dmg`));
  assert.ok(mac.includes(`/macos/${conf.productName}.app.tar.gz"`));
  assert.ok(read("scripts/release-windows.ps1").includes(`/nsis/${conf.productName}_\${version}_x64-setup.exe`));
});

test("no template names are left", () => {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
    .split("\0")
    .filter((f) => f && !f.startsWith("docs/superpowers/") && f !== "scripts/app-identity.test.mjs")
    .filter((f) => !/\.(png|ico|icns)$/.test(f));
  const stale = /template[-_]rust[-_]app|com\.bobpark\.app|\bApp_|\bApp\.app|"App /;
  assert.deepEqual(files.filter((f) => stale.test(read(f))), []);
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `mise exec -- node --test scripts/app-identity.test.mjs`
Expected: all 6 tests FAIL.

- [ ] **Step 3: Rename in config, scripts and script fixtures**

| Old | New |
|---|---|
| `template-rust-app` as package, crate, `APP_NAME`, `$AppName` | `bobty` |
| `template_rust_app_lib` | `bobty_lib` |
| `bob-park/template-rust-app` | `bob-park/bobty-app` |
| `com.bobpark.app` | `com.bobpark.bobty` |
| `"productName": "App"`, main window `title`, HTML `<title>` | `Bobty` |
| `App_…`, `App.app…`, release title and notes `App $TAG` / `App $tag` | `Bobty_…`, `Bobty.app…`, `Bobty $TAG` / `Bobty $tag` |

Replace the repository form first; the bare name is a substring of it. Set `plugins.updater.pubkey` to the trimmed content of `src-tauri/updater.key.pub`.

- [ ] **Step 4: Apply the same table to the listed docs**

Names only; Task 4 rewrites the prose. In `README.md`, delete the whole "새 앱으로 만들 때 바꿀 것" section now, since every item is handled by this plan.

- [ ] **Step 5: Regenerate the lock files**

Run: `cargo check --manifest-path src-tauri/Cargo.toml` and `mise exec -- yarn install`
Expected: both succeed. `git diff --stat src-tauri/Cargo.lock yarn.lock` shows only the renamed package entry, with no dependency version changes.

- [ ] **Step 6: Run the script tests**

Run: `git add src-tauri/updater.key.pub scripts/app-identity.test.mjs && mise exec -- yarn test`
Expected: PASS, including the existing bump and latest-json tests.

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "build: rename the app to bobty"
```

---

### Task 2: Icons

**Files:**
- Modify: `app-icon.svg`, `src-tauri/icons/tray.svg`
- Regenerate: `src-tauri/icons/tray.png` and every other PNG, `icon.icns` and `icon.ico` already in `src-tauri/icons/`
- Test: `scripts/app-identity.test.mjs`

**Interfaces:**
- Consumes: `scripts/app-identity.test.mjs` from Task 1.

- [ ] **Step 1: Add the failing test**

```js
test("icons use the prompt B mark and the tray image is a transparent template", () => {
  const mark = "M344 272V752M344 272H480L640 392L480 512H344M480 512L680 632L480 752H344";
  assert.ok(read("app-icon.svg").includes(mark));
  assert.ok(read("src-tauri/icons/tray.svg").includes(mark));
  assert.ok(!read("src-tauri/icons/tray.svg").includes("<rect"));
  const png = readFileSync(new URL("../src-tauri/icons/tray.png", import.meta.url));
  assert.equal(png.readUInt32BE(16), 44); // width
  assert.equal(png.readUInt32BE(20), 44); // height
  assert.equal(png[25], 6); // colour type RGBA
});
```

Run: `mise exec -- node --test scripts/app-identity.test.mjs`
Expected: the new test FAILS, the others pass.

- [ ] **Step 2: Replace the two SVG sources**

`app-icon.svg`:

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect x="64" y="64" width="896" height="896" rx="200" fill="#1b1b1b"/>
  <path d="M344 272V752M344 272H480L640 392L480 512H344M480 512L680 632L480 752H344" fill="none" stroke="#ffffff" stroke-width="88" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
```

`src-tauri/icons/tray.svg` (no background, cropped so the mark fills the menu bar height):

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="200 200 624 624">
  <path d="M344 272V752M344 272H480L640 392L480 512H344M480 512L680 632L480 752H344" fill="none" stroke="#000000" stroke-width="88" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
```

- [ ] **Step 3: Generate into a temp folder and copy only the files the repo already has**

`tauri icon` can also write iOS and Android folders, which this app does not ship.

```bash
out=$(mktemp -d)
mise exec -- yarn tauri icon app-icon.svg -o "$out/app"
mise exec -- yarn tauri icon src-tauri/icons/tray.svg -o "$out/tray" --png 44
for f in $(git ls-files src-tauri/icons | grep -vE 'tray\.(png|svg)$'); do cp "$out/app/$(basename "$f")" "$f"; done
cp "$out/tray/44x44.png" src-tauri/icons/tray.png
git status --short src-tauri/icons
```

Expected: every tracked icon is modified and nothing is untracked. If a tracked name is missing from the output, stop and report it instead of leaving the old "A" icon behind.

- [ ] **Step 4: Look at the results and run the test**

Open `src-tauri/icons/icon.png`, `32x32.png` and `tray.png`. The mark is centred and unclipped, and the tray image has transparent corners.
Run: `mise exec -- node --test scripts/app-identity.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app-icon.svg src-tauri/icons scripts/app-identity.test.mjs && git commit -m "feat: add bobty app and tray icons"
```

---

### Task 3: Remove the sample greeting

**Files:**
- Delete: `src/domain/settings/components/Greeting.tsx` (add `.gitkeep` so the folder stays, per `docs/agents/structure.md`)
- Modify: `src/app/App.tsx`, `src/domain/settings/{apis/settings.ts,queries/settings.tsx}`, `src/shared/i18n/{en,ko}.ts`, `src-tauri/src/lib.rs`, `src-tauri/src/domain/settings/{mod,commands}.rs`
- Modify (docs): `docs/ui-scenarios/01-launch-quit.md`, `docs/ui-scenarios/02-window-behavior.md`

**Interfaces:**
- Produces: i18n key `t.app.name`, `'Bobty'` in both languages. The main window shows it as its only heading until stage 2 replaces the screen.

- [ ] **Step 1: Remove the greeting end to end**

Remove `getGreeting`, `useGreeting`, the `get_greeting` command and its `generate_handler!` entry, `settings::greeting` and `DEFAULT_GREETING`. In the Rust test `seeds_defaults`, drop only the greeting assertion. The `greeting` row seeded by `0001_init.sql` stays and is ignored. `db.rs` keeps using that key as plain test data.

- [ ] **Step 2: Show the app name**

Add `app: { name: 'Bobty' }` as the first key of `en` and `ko`. In `App.tsx`, replace `<Greeting />` with `<h1 className="text-primary text-2xl font-semibold">{t.app.name}</h1>`, taking `t` from `useI18n()` under the `// hooks` section.

- [ ] **Step 3: Update the two scenarios**

01, step 2 expectation: title `Bobty`, and the window shows the app name heading `app.name` "Bobty". 02: "greeting card" becomes "app name card".

- [ ] **Step 4: Verify**

Run: `git grep -niE 'greeting' -- src src-tauri/src docs/agents docs/ui-scenarios`
Expected: only `0001_init.sql`, the `db.rs` test, and the `overview.md` line that Task 4 rewrites.
Run: `cargo test --manifest-path src-tauri/Cargo.toml --lib`, `mise exec -- yarn typecheck`, `mise exec -- yarn lint`
Expected: PASS, with no unused-code warnings.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "refactor: remove the template greeting"
```

---

### Task 4: License and docs

**Files:**
- Create: `LICENSE`
- Modify: `package.json`, `src-tauri/Cargo.toml`, `README.md`, `AGENTS.md`, `docs/agents/{overview,configuration,ui-testing}.md`, `docs/ui-scenarios/{03-keyboard,05-error-display}.md`, `docs/development.md`
- Test: `scripts/app-identity.test.mjs`

- [ ] **Step 1: Add the failing test**

```js
test("the project is licensed under Apache 2.0", () => {
  assert.match(read("LICENSE"), /Apache License\s+Version 2\.0, January 2004/);
  assert.match(read("LICENSE"), /END OF TERMS AND CONDITIONS/);
  assert.equal(JSON.parse(read("package.json")).license, "Apache-2.0");
  assert.match(read("src-tauri/Cargo.toml"), /^license = "Apache-2\.0"$/m);
});
```

Run: `mise exec -- node --test scripts/app-identity.test.mjs`
Expected: the new test FAILS.

- [ ] **Step 2: Add the license**

Save the unmodified text of `https://www.apache.org/licenses/LICENSE-2.0.txt` as `LICENSE`. Add `"license": "Apache-2.0"` after `version` in `package.json` and `license = "Apache-2.0"` after `edition` in `[package]`.

- [ ] **Step 3: Rewrite `README.md` in Korean**

- Title `Bobty`. One paragraph: SSH 클라이언트, macOS(Apple Silicon)와 Windows(x64) 지원.
- A feature list from spec section 1, headed "만들고 있는 기능" and linking the spec. Nothing may read as already shipped.
- Keep "빠른 시작", the doc links and "GitHub 설정". Replace the template feature list and tech-stack intro.
- "라이선스": Apache License 2.0, `Copyright 2026 Bob Park`, link to `LICENSE`.

- [ ] **Step 4: Remove template wording from the agent docs (English)**

- `AGENTS.md` line 3: `Agent-agnostic guide for Bobty, a Tauri 2 SSH client (Rust + React).` Its overview entry: `what Bobty is and isn't, platforms, names`.
- `overview.md`: TL;DR, "What it is" and "What it is not" describe Bobty, with non-goals from spec section 1. "Placeholder names" becomes "Names" with the Global Constraints values. Drop "greeting" from the settings example. Remove links to the deleted README section.
- `configuration.md`: the `productName`/`identifier` and `pubkey` rows state current values instead of "placeholder" and "empty in the template".
- `ui-testing.md`, `03-keyboard.md`, `05-error-display.md`: "template" becomes "Bobty" or "the app".

- [ ] **Step 5: Record the Windows prerequisite for stage 2 in `docs/development.md`**

Under **Windows**: from stage 2 the SSH library builds `aws-lc-rs`, which needs the C++ Build Tools already listed. NASM is not required when `AWS_LC_SYS_PREBUILT_NASM=1` is set, and CMake and Go are not needed. Link `https://aws.github.io/aws-lc-rs/requirements/windows.html`. State that this has not yet been verified on the Windows machine.

- [ ] **Step 6: Run all five checks**

Run these in parallel: `cargo test --manifest-path src-tauri/Cargo.toml --lib`, `cargo fmt --manifest-path src-tauri/Cargo.toml --check`, `mise exec -- yarn test`, `mise exec -- yarn typecheck`, `mise exec -- yarn lint`
Expected: all PASS.

- [ ] **Step 7: Look at the running app**

Run: `mise exec -- yarn dotenv -e .env.development.local -- yarn tauri dev`
Check the main window title and heading "Bobty", the tray icon in a light and a dark menu bar, and Settings opening with `⌘,`. Repeat in light/dark and 한국어/English. Quit from the tray and stop the dev process. The new identifier starts with an empty database; leave the old `com.bobpark.app` data folder alone.

- [ ] **Step 8: Commit**

```bash
git add -A && git commit -m "docs: add apache 2.0 license and bobty docs"
```

---

## After this plan

Do not open a PR or finish the branch: stages 2 to 5 continue on `feature/bobty`, each with its own plan. Ask the user to confirm that the release machines store the updater key as `tauri-updater-bobty` and `tauri-updater-bobty-pw`.
