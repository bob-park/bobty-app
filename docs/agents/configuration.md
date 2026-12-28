---
title: Configuration & Secrets
scope: src-tauri/tauri.conf.json, src-tauri/capabilities/**, .yarnrc.yml, scripts/**
applies_to: changing app config, windows, permissions, or anything touching keys and tokens
related:
  - ./build-run.md
  - ./workflow/release.md
  - ./conventions/tauri-commands.md
---

# Configuration & Secrets

> App config is `src-tauri/tauri.conf.json`. Webview permissions are in `src-tauri/capabilities/default.json`. Secrets (signing keys, Apple credentials, npm token) live **outside the repo**: the login keychain (macOS), Windows Credential Manager, `~/.config/apple/` and the `GITHUB_NPM_AUTH_TOKEN` env var. **Never commit a secret.**

## `tauri.conf.json`

| Field | Notes |
| ----- | ----- |
| `version` | source of truth for the app version — changed only by `bump-version-up.sh` ([versioning](./workflow/versioning.md)) |
| `productName`, `identifier` | `Bobty` / `com.bobpark.bobty`; release scripts depend on `productName` for file names. Debug builds run as `com.bobpark.bobty.dev` (`src-tauri/src/lib.rs`), so they have their own data folder |
| `app.windows` | `main` and `settings`, both `create: false` (built in `setup` after state exists) |
| `app.security.csp` | only the app's own files and Tauri IPC (GitHub is asked from Rust). Inline styles are allowed (xterm sets them), so `dangerousDisableAssetCspModification` keeps Tauri from adding a nonce that would turn `'unsafe-inline'` off. Doesn't apply under `tauri dev`: check a `--no-bundle` build after touching it |
| `bundle.createUpdaterArtifacts` | `true` — full builds need the signing key |
| `plugins.updater.pubkey` | public half of the updater key, the same text as `src-tauri/updater.key.pub` ([release](../release.md)) |
| `plugins.updater.endpoints` | `…/releases/latest/download/latest.json` of this repo |

## Capabilities

- `capabilities/default.json` lists the windows (`main`, `settings`) and `core:default`.
- A plugin API **called from JS** needs its permission here. Rust-only plugin use (notification, opener) does not.
- A new window label must be added here.

## Secrets

| Secret | Where | Used by |
| ------ | ----- | ------- |
| Local key: encrypts saved passwords, keys and passphrases in `app.db` | OS keychain / Credential Manager, account `local-key`, service `com.bobpark.bobty` (release) or `com.bobpark.bobty.dev` (debug builds) | `src-tauri/src/shared/local_key.rs` |
| Sync: GitHub token, the key made from the passphrase, the Gist's ID | same service, account `sync`. The passphrase itself is never stored | `src-tauri/src/domain/sync/engine.rs` |
| `APPLE_SIGNING_IDENTITY` (Developer ID) | `~/.config/apple/.env` (shared by all apps) | `scripts/release-macos.sh` (code signing) |
| App Store Connect API key ID / issuer ID | login keychain, services `tauri-apple-api-key` / `tauri-apple-api-issuer` | `scripts/release-macos.sh` (notarization) |
| App Store Connect API private key | `~/.config/apple/AuthKey_<key id>.p8` | `scripts/release-macos.sh` (`APPLE_API_KEY_PATH`) |
| `TAURI_SIGNING_PRIVATE_KEY` (+ password) | macOS: login keychain, services `tauri-updater-<app>` / `tauri-updater-<app>-pw`, exported by `source scripts/load-updater-key-macos.sh`. Windows: Credential Manager, same two names, set by `. scripts/load-updater-key-windows.ps1` (`-Save` stores them once). `<app>` is `APP_NAME` / `$AppName` in those scripts | `yarn tauri build`, both release scripts |
| `GITHUB_NPM_AUTH_TOKEN` | shell env | `yarn install` (`@bob-park/*` from GitHub Packages) |
| `GITHUB_TOKEN` | Actions-provided | `bump-version.yml` |

- The local key is never replaced while encrypted values exist: without it the app shows `SECRET_UNREADABLE` and offers a reset. A debug build therefore can't read secrets a release build saved.
- `BOBTY_KEYCHAIN_SUFFIX=<name>` (debug builds only) adds `.<name>` to the service, so a test app keeps its keys apart from the development app's. Give each its own `identifier` too: that is the data folder.
- The page may get three stored secrets: a server's password (`reveal_password`), a key's private key and its passphrase (`reveal_key_secret`). It asks for one value at a time, only on a user action: entering the field, the show button or the copy button. Opening a screen or a form loads nothing. The value lives only in the component that shows it, never in React Query or a store.
- `export_key` reads the private key and writes the file in Rust (mode `0600` on macOS and Linux, set before anything is written), so an exported key never passes through the page.
- Don't print secrets in logs, scripts, or commit messages.
- If the stored key is not the key **content** (a path, a truncated value), the build fails late with `Invalid symbol` ([release](../release.md#문제-해결)).
