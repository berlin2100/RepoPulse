# ADR 0001 — Bun workspace monorepo

- **Status:** Accepted
- **Date:** 2026-12-09
- **Phase:** 0

## Context

RepoPulse targets Android Termux, Linux, and desktop browsers. The validated
environment has Bun 1.4.5 but no Node.js or npm. The product needs shared
TypeScript logic across a web app, an API server, and a CLI without duplicating
domain code.

## Decision

Use a single Bun workspace monorepo:

- `apps/*` for runnable applications (`web`, `server`, `cli`)
- `packages/*` for shared libraries (`core`, `github`, `scoring`, `shared`)
- TypeScript source is consumed directly (no build step in Phase 0).
- `bunfig.toml` pins `[install] linker = "hoisted"`.

## Rationale

- Bun is the only available runtime, so a Bun-native workspace avoids a
  parallel Node toolchain.
- Workspaces give one lockfile, one install, and local package links.
- Direct TypeScript execution removes an initial build pipeline, keeping disk
  and memory use low on a constrained device.
- Hoisted linking ensures root-level tests and tools resolve workspace packages;
  Bun 1.4's default isolated layout did not create the needed root symlinks.

## Consequences

- Contributors must use Bun; npm/yarn workflows are unsupported.
- Packages cannot rely on Node-only APIs. Bun built-ins and standard web APIs
  are preferred; Node compatibility APIs must be verified on Termux.
- A bundling/build step will be needed before publishing or production
  deployment; this is deferred to a later phase.
- Package names use the `@repopulse/*` scope and are `private` while the
  project is pre-release.

## Alternatives considered

1. **Single-package repository** — simpler now, but would mix server, CLI, and
   browser code and encourage boundary violations.
2. **npm/pnpm workspaces** — require Node/npm, which are absent.
3. **Separate repositories** — adds coordination cost and duplication for a
   small early-stage project.
