---
title: Tech Stack
scope: "**"
applies_to: checking a library or tool version, adding a dependency
related:
  - ./overview.md
  - ./build-run.md
---

# Tech Stack

> Versions are pinned in `../../mise.toml` (Node/Yarn), `package.json` (frontend), and `src-tauri/Cargo.toml` (Rust). Ask the user before adding, removing, or bumping a dependency.

| Area | Choice | Pinned in |
| ---- | ------ | --------- |
| Toolchain | Node 26, Yarn 4.18.1 (`nodeLinker: node-modules`) via mise | `../../mise.toml`, `package.json#packageManager` |
| Rust | stable, edition 2024 | `src-tauri/Cargo.toml` |
| Desktop shell | Tauri 2 (`tray-icon`, `image-png`) | `src-tauri/Cargo.toml` |
| Tauri plugins | single-instance, log, updater, autostart, dialog (key file picker), clipboard-manager (copy and paste with changed shortcuts), notification (ended transfers), opener (show in Finder) | `src-tauri/Cargo.toml` |
| DB | SQLite via `rusqlite` (`bundled`) | `src-tauri/Cargo.toml` |
| SSH, SFTP | `russh` (exact version, `aws-lc-rs`) on `tokio`, `russh-sftp` (exact version, `raw-string` for names that aren't UTF-8) | `src-tauri/Cargo.toml` |
| File names | `icu_normalizer` (Unicode forms: macOS and Linux may spell the same Korean name differently) | `src-tauri/Cargo.toml` |
| Secrets | `keyring` (local key), `chacha20poly1305` + `getrandom` (field encryption), `zeroize` | `src-tauri/Cargo.toml` |
| Sync | `reqwest` (HTTP to GitHub, the system's proxy), `argon2` (key from the passphrase), `base64` | `src-tauri/Cargo.toml` |
| Errors | `thiserror` | `src-tauri/Cargo.toml` |
| OS locale | `sys-locale` (native tray/menu labels) | `src-tauri/Cargo.toml` |
| UI | React 19, TypeScript 6, Vite 8 | `package.json` |
| Styling | Tailwind CSS 4 (`@tailwindcss/vite`) + daisyUI 5, `classnames` | `package.json` |
| Server state | `@tanstack/react-query` 5 (+ devtools in dev) | `package.json` |
| Terminal | `@xterm/xterm` 6 + `@xterm/addon-fit` | `package.json` |
| Client state | `zustand` 5 + `immer` | `package.json` |
| Lint/format | ESLint 9 + `@bob-park/eslint-config-bobpark` 1, Prettier 3 + `@bob-park/prettier-config-bobpark` 1 (GitHub Packages) | `package.json`, `eslint.config.mjs`, `.yarnrc.yml` |
| Dev env | `dotenv-cli` (loads `.env.development.local` for the dev run) | `package.json` |
| Tests | `cargo test`, Node built-in `node:test` | — |

Notes:

- TypeScript stays on 6.x: `typescript-eslint` 8 (pulled in by the bobpark ESLint config) accepts `typescript` `<6.1.0` in its peer range. Check that range before bumping TypeScript.
- `eslint.config.mjs` overrides one rule: `no-void` allows `void` as a statement, because `no-floating-promises` asks for it on fire-and-forget promises.
- `.yarnrc.yml` sets `npmMinimalAgeGate: 0` (no age gate, globally and for the `@bob-park` scope) and `enableScripts: true` (dependency install scripts run).
