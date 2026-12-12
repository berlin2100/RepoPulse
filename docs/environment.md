# Environment Audit — Phase 0

Audit date: 2026-12-09
Host: Android 11 (Termux), aarch64

This document records the environment RepoPulse was validated in. It is a
snapshot; re-run the commands when the environment changes.

## Toolchain

| Tool | Result | Notes |
| --- | --- | --- |
| Bun | `1.4.5` (`a7733435c`) | Installed via package manager (path varies by platform) |
| TypeScript | `5.9.3` (project dev dependency) | Not installed globally |
| Git | `2.56.1` | `git init` performed; no commits made |
| OpenCode | `v2.2.7` | Agent harness used for this phase |
| Node.js | **not installed** | `node: command not found` |
| npm | **not installed** | `npm: command not found` |
| Python | `3.x` present | Not used by the project |

## Platform

| Property | Result |
| --- | --- |
| Kernel | Linux `4.19.127-g260cf359f-dirty` (Android) |
| Android release | 11 |
| Architecture | `aarch64` (`arm64-v8a`) |
| CPU cores | 8 |
| Memory | 3.9 GB total, ~1.3 GB available at audit time |
| File descriptor limit | 32768 |
| Filesystem | 50 GB total, **~1.5 GB free (97% used)** |
| Storage paths | App/data and shared storage may share the same physical volume on this device |
| Shell prefix | Platform-specific (not assumed) |
| Network | HTTPS to npm registry reachable |

## Capability checks

| Check | Command | Result |
| --- | --- | --- |
| TypeScript execution | `bun run smoke.ts` | ✅ printed `ts-ok 42` |
| Bun test runner | `bun test` on a smoke test | ✅ 1 pass |
| Bun SQLite | `bun:sqlite` in-memory insert/select | ✅ returned `ok` |
| Bun HTTP server | `Bun.serve` on an ephemeral port + `fetch` | ✅ returned `pong` |
| Workspace install | `bun install` with `workspaces` | ✅ 12 packages linked |
| Registry access | `curl -sI https://registry.npmjs.org/typescript` | ✅ HTTP 200 |
| Download writability | write/remove a probe file in the platform Downloads directory | ✅ writable |

## Android / Termux constraints

1. **Bun-only runtime.** Node and npm are absent. All tooling, scripts, and
   tests must run under Bun. Do not add Node-specific tooling without a Bun
   compatible path.
2. **Tight storage.** About 1.5 GB free (97% used). Avoid large dependencies,
   caches, Electron, and bundled browsers. `node_modules` for this phase is
   small (TypeScript + Bun types).
3. **No browser automation guaranteed.** No Playwright/Chromium was installed.
   UI verification is manual or via HTTP checks.
4. **No Docker/systemd.** Long-running processes must be started manually in
   Termux; there is no service manager.
5. **Memory pressure.** ~1.3 GB available; avoid memory-heavy builds and large
   concurrent test workers.
6. **Scoped storage.** A shared Downloads directory may be accessible and writable depending on platform. Keep project code inside the repository working tree (for example `~/RepoPulse`); write only requested reports to the designated Downloads/output location.
7. **inotify limits unreadable.** `/proc/sys/fs/inotify/max_user_watches` is not
   readable in this environment. Watch-mode dev servers work but may fall back
   to polling behavior.
8. **Bun 1.4 linker default.** The default isolated linker did not create
   root-level workspace symlinks. `bunfig.toml` pins `linker = "hoisted"` so
   root tests and tooling resolve workspace packages reliably.

## Reproducing the audit

```bash
bun --version
bun --revision
git --version
opencode --version
uname -a
uname -m
getprop ro.build.version.release
getprop ro.product.cpu.abi
df -h /data
head -3 /proc/meminfo
nproc
```

## Phase 0 verification results

| Check | Result |
| --- | --- |
| `bun run typecheck` | ✅ no errors |
| `bun test` | ✅ 13 pass / 0 fail |
| `GET /health` | ✅ `200` with `{ name, version, phase, status }` |
| Unknown API route | ✅ structured `404` |
| CLI `--version` / `--help` | ✅ exit `0` |
| CLI unknown command | ✅ exit `1` |
| Web shell assets | ✅ HTML/CSS/manifest/icon/TS all `200` |
| Path traversal probe | ✅ no file outside `apps/web` served |

## Phase 1 verification results (2026-12-09)

| Check | Result |
| --- | --- |
| `bun run typecheck` | ✅ no errors |
| `bun test` | ✅ 146 pass / 0 fail across 10 files (offline) |
| CLI `version` | ✅ `RepoPulse 0.2.0` |
| CLI invalid repository | ✅ exit `1`, typed `missing_name` message |
| CLI live analyze (`colinhacks/zod`) | ✅ exit `0`; 30 commits, 30 contributors, 832 tree entries, 2 truncation warnings |
| CLI JSON file output | ✅ 290,016-byte snapshot written |
| CLI overwrite protection | ✅ exit `1` without `--force` |
| API `GET /health` | ✅ `200` with version `0.2.0`, phase `1` |
| API live `POST /api/analyze` | ✅ `200`, 229,437-byte snapshot in ~3.05 s |
| API invalid JSON | ✅ `400 invalid_json` |
| API unknown repository | ✅ `404 repository_not_found` |
| API non-POST analyze | ✅ `405 method_not_allowed` with `Allow: POST` |
| Secret scan | ✅ no tokens, `.env` files, or stale owner references found |
| Free storage after verification | ≈1.4 GB (98% used) |

The live checks used an unauthenticated GitHub token; no `GITHUB_TOKEN` was
configured. The automated suite remained offline.

## Phase 2 verification results (2026-12-09)

| Check | Result |
| --- | --- |
| `bun run check` | ✅ type-check clean; 213 pass / 0 fail across 16 files (offline) |
| CLI `version` | ✅ `RepoPulse 0.3.0` |
| CLI `help` | ✅ lists `score` and the shared output options |
| CLI live `score` (`octocat/Hello-World`) | ✅ exit `0`; score `27.14` (`at-risk`), coverage `100%`, confidence `100%`, 5 factors, 15 recommendations |
| CLI `score --json` | ✅ valid 21,647-byte report, `scoringModelVersion` `1.0.0` |
| CLI `score --output` | ✅ 21,647-byte file written; refused overwrite without `--force` (exit `1`) |
| API `GET /health` | ✅ `200` with version `0.3.0`, phase `2` |
| API live `POST /api/analyze` | ✅ `200`, 3,847-byte snapshot (unchanged contract) |
| API live `POST /api/score` | ✅ `200`, 16,618-byte report with 5 factors |
| API invalid JSON | ✅ `400 invalid_json` |
| API invalid repository | ✅ `400 invalid_repository` with `reason` detail |
| API non-POST score | ✅ `405 method_not_allowed` with `Allow: POST` |
| API unknown route | ✅ structured `404` |
| Secret scan | ✅ no token-like strings, no `.env` besides `.env.example`, no browser import of scoring/github/server |
| Free storage after verification | ≈1.4 GB (98% used) |

The live checks used unauthenticated GitHub access; no `GITHUB_TOKEN` was
configured, so results are subject to the public 60-request-per-hour limit. The
automated suite remained offline and deterministic.
