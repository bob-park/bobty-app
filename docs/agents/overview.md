---
title: Project Overview
scope: "**"
applies_to: onboarding, deciding whether a change fits Bobty
related:
  - ./tech-stack.md
  - ./architecture.md
  - ./structure.md
---

# Project Overview

> Bobty is a Tauri 2 SSH client (Rust + React) in the spirit of Termius: terminal, SFTP, a server sidebar, and encrypted sync through a GitHub Gist. It is built in five stages; the [design spec](../superpowers/specs/2026-12-23-bobty-design.md) says what each stage adds.

## What it is

- A desktop app. Everything runs on the user's machine; nothing is installed on the servers.
- Built on a small app skeleton. Copy its patterns when adding a layer:
  - frontend → command → domain → SQLite: `settings` (theme, language, auto-update)
  - secrets and tombstones for sync: `vault` (servers, folders, keys, snippets, known hosts)
  - long-running work with a stream to the page: `ssh` (connections, terminal sessions)
  - tools of a connected server, read with shell commands: `tools` (monitoring, processes, Docker, and the sidebar itself)
  - background work that outlives its screen: `files` (folders, transfers)
  - an outside service and a background loop: `sync` (encrypted Gist)
  - app shell: window lifecycle, quit check, notifications, app menu, tray, updater, launch at login
  - release: `scripts/release-macos.sh`, `scripts/release-windows.ps1`, `scripts/latest-json.mjs`
  - versioning: `bump-version-up.sh` + `.github/workflows/bump-version.yml`

## What it is not

- No jump hosts, remote or SOCKS port forwarding, or ssh-agent. The full non-goal list is in section 1 of the spec.
- Not a component library. UI pieces exist only where the app needs them (`src/shared/components/settings/*`).
- No HTTP backend of its own. The "backend" is the Rust side of the same app, reached through Tauri commands.
- No CI build. Releases are built, signed and uploaded from personal machines ([release](./workflow/release.md)).

## Platforms

- macOS: Apple Silicon only, Developer ID signed and notarized (App Store Connect API key).
- Windows: x64 (NSIS installer). No code signing; only the updater `.sig`.

## Names

`Bobty` (productName) · `com.bobpark.bobty` (identifier) · `bobty` / `bobty_lib` (crate) · `bob-park/bobty-app` (repo) · `tauri-updater-bobty` (updater key item). `scripts/app-identity.test.mjs` fails when they disagree.
