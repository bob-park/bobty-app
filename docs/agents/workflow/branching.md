---
title: Branch Naming
scope: "**"
applies_to: starting a branch
related:
  - ./pr.md
  - ./versioning.md
  - ./commit-messages.md
---

# Branch Naming

> `main` is the only long-lived branch; releases are cut from it. Work on `feature/<topic>` or `hotfix/<topic>` (lowercase kebab-case) and merge through a PR.

| Branch | Purpose |
| ------ | ------- |
| `main` | Integration and release branch. Every merge bumps the version ([versioning](versioning.md)); releases are built and tagged from here ([release](release.md)). |
| `feature/<topic>` | Feature work. Branch from `main`, PR back to `main`. |
| `hotfix/<topic>` | Urgent fix to a release. Branch from `main`, PR to `main` (the merge bumps the version), then release. |

Rules:

- `<topic>` is lowercase kebab-case (`feature/note-search`, `hotfix/updater-signature`).
- No direct commits to `main` — always a PR. Base-branch rules: [pr](pr.md#base-branch).
- Release tags are `v<X.Y.Z>` and are created by the release scripts on `main`.
