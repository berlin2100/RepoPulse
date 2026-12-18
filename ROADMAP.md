# Roadmap

RepoPulse is delivered in small, verifiable phases. A phase is complete only
when its acceptance criteria are met and documented. Features are not
advertised before they exist.

Legend: ✅ complete · 🚧 in progress · ⬜ planned

---

## Phase 0 — Foundation ✅

**Goal:** a trustworthy project skeleton and a validated environment.

Deliverables:

- [x] Environment audit (Bun, Git, OpenCode, OS, architecture, storage)
- [x] Bun workspace monorepo with strict TypeScript
- [x] Package boundaries for `web`, `server`, `cli`, `core`, `github`,
      `scoring`, `shared`
- [x] Health-check-only API and help/version CLI
- [x] Shared constants and `parsePort` validation utility
- [x] Test suite (13 tests) and type-check
- [x] README, architecture, roadmap, changelog, contribution guide, MIT license
- [x] `.gitignore`, `.env.example`, environment notes, ADR
- [x] No secrets committed, no automatic commit or push

Acceptance: `bun run check` passes; every entrypoint starts; docs describe only
what exists.

---

## Phase 1 — GitHub ingestion ✅

**Goal:** fetch and normalize public repository data safely.

- [x] Typed GitHub REST client in `packages/github` using native `fetch`
- [x] Token loading in the server/CLI process only; `.env` never bundled
- [x] Input validation for owner/repository names and GitHub URLs
- [x] Rate-limit detection, conditional requests, retries, and pagination
- [x] Normalized repository DTOs in `packages/shared`
- [x] Repository metadata, languages, commits, contributors, and file tree
      collectors
- [x] Evidence-only project indicators derived from the tree
- [x] Fixture-based tests with no live network calls
- [x] `GET /health` and `POST /api/analyze`
- [x] CLI `analyze` with human, `--json`, and `--output` modes
- [x] Documentation: GitHub API contract, data model, configuration, limitations

Acceptance: `bun run check` passes; mocked tests cover parsing, normalization,
pagination, rate limits, retries, ETag/304, timeout, 404, invalid JSON, tree
truncation, server validation, CLI JSON, and secret redaction. Live ingestion of
a real public repository was verified (see the Phase 1 report); tests themselves
remain offline.

---

## Phase 2 — Metrics and scoring ✅

**Goal:** explainable, deterministic repository scoring.

- [x] Metric extraction in `packages/core` (activity, community, maintenance,
      documentation, testing/CI evidence, popularity signals)
- [x] Versioned score model `1.0.0` in `packages/scoring` with five fixed
      factors and documented weights
- [x] Factor breakdown, coverage, confidence, strengths, weaknesses, and
      limitations
- [x] Evidence-backed recommendations with priorities and categories
- [x] Missing data excluded from the denominator and re-normalized; archived
      repositories treated as intentionally frozen
- [x] `POST /api/score` reusing existing ingestion
- [x] CLI `score` with human, `--json`, `--output`, and `--force` modes
- [x] Typed web presentation model (no scoring logic in the browser)
- [x] Golden-file tests, boundary cases, and repeated-run determinism
- [x] Documentation: `docs/scoring-model.md`, `docs/metrics-reference.md`,
      `docs/scoring-limitations.md`

Acceptance: identical inputs produce identical scores; every score explains its
factors; coverage and confidence are reported separately; all tests run offline.
Met with 213 tests across 16 files and `bun run check` clean. Live scoring was
verified against a real public repository (see the Phase 2 report).

---

## Phase 3 — API product surface ✅

- [x] Repository analysis endpoints with validation and structured errors
- [x] Caching layer (in-memory, TTL, ETag/304, deduplication)
- [x] Request limits, timeouts, and safe error envelopes
- [x] API integration tests
- [x] Score endpoint with deterministic health reports
- [x] Server-side GitHub token; never exposed to browser

Acceptance: stable API contract; no secret leakage in errors or logs.

---

## Phase 4 — Multi-repository comparison & historical score tracking ✅

- [x] `POST /api/compare` — 2–5 repos, same model, ranking, all factors, warnings
- [x] `GET /api/history/:owner/:repo` — bounded queries, date range, empty when no store
- [x] `repopulse compare` CLI — human/JSON/output, ranking, partial failures
- [x] `repopulse history` CLI — human/JSON/output, limit/from/to, current/previous/delta
- [x] Dashboard comparison section — add/remove inputs, validation, loading/error/partial results, all factors, ranking
- [x] Dashboard history section — load records, current/previous, SVG chart, empty/model warnings, no zero plotting
- [x] Versioned JSON history storage — `data/history/repository-history-v1/`, atomic writes, concurrent-write protection, corruption handling, bounded retention (500/repo), deduplication
- [x] Shared DTOs with explicit schema versions and runtime validation
- [x] Comprehensive tests: storage, comparison, API, CLI, dashboard helpers
- [x] Documentation: `docs/comparison.md`, `docs/history-storage.md`, updated `docs/web-api-integration.md`
- [x] Persian RTL and LTR repo identifiers preserved

Acceptance: comparison and history work across API, CLI, and dashboard; history never recalculates scores; ranking only when comparable; all tests pass offline.

---

## Phase 5 — CLI enhancement (merged into Phase 4) ✅

- [x] `analyze`, `score`, `compare`, `history` commands with consistent options
- [x] Human-readable and JSON output modes
- [x] Exit codes and validation errors
- [x] Snapshot tests for output

Acceptance: CLI and web produce consistent results from the same core packages.

---

## Phase 5.6.1 — Dependency Intelligence ✅

**Goal:** bounded, declarative dependency-manifest evidence without expanding the
scoring model or persistence layer.

- [x] `@repopulse/dependencies` package with bounded parsers for four exact
      manifest basenames: `package.json`, `composer.json`, `go.mod`, and
      `requirements.txt`
- [x] Deterministic discovery, parser/collection limits, declarations,
      diagnostics, null/lower-bound/truncation semantics, and credential-bearing
      value omission
- [x] Secure Git Blobs retrieval adapter over `@repopulse/github` with bounded
      UTF-8/base64 decoding and no raw content in responses or logs
- [x] `POST /api/dependencies` returning the versioned
      `DependencyIntelligenceDTO` (`schemaVersion: "1.0"`)
- [x] `repopulse dependencies` CLI command using the HTTP API by default
      (`API_BASE_URL`, requires the API server), with `--json`, `--output`,
      `--force`, and `--help`
- [x] Offline tests for parsers, collection, API, and CLI
- [x] Documentation: `docs/dependency-intelligence.md`, plus reconciled
      architecture, API, data-model, security, roadmap, and changelog docs
- [x] Explicitly separate from scoring, snapshots, comparison, history, trends,
      and dependency risk scoring; rendered only in its own declarative
      dashboard section
- [x] Dependency Intelligence dashboard integration — dedicated
      `DependencySection` using `ApiClient.dependencies()` and strict runtime
      validation, with loading/success/empty/error states, Persian/English
      translations, RTL/LTR handling, responsive theme-token styling, accessible
      controls, and offline regression tests
- [x] Runtime version/phase metadata aligned to `0.6.0` / `CURRENT_PHASE = 5`
      (completed in Phase 5.6.1.10 release preparation)

Acceptance: `POST /api/dependencies` and `repopulse dependencies` return bounded
declarative evidence for supported manifests with deterministic ordering,
explicit limitation/null/truncation semantics, and no changes to scoring or
historical storage. Runtime metadata is aligned to `0.6.0` / Phase 5.

## Phase 6 — PWA and offline ⬜

- [ ] Service worker with versioned cache
- [ ] Offline read-only views
- [ ] Installability and icon set
- [ ] Cache invalidation and update flow

Acceptance: installable PWA with predictable offline behavior.

---

## Phase 7 — Hardening and release ⬜

- [ ] Security review (dependency audit, headers, CORS)
- [ ] Performance budgets and profiling
- [ ] Packaging for Termux/Linux
- [ ] Reproducible release checklist
- [ ] Versioned changelog and tagged release

Acceptance: release checklist complete; no known high-severity issues.

---

## Out of scope (for now)

- Private repository access and OAuth flows
- Multi-user accounts, billing, or hosted SaaS
- Machine-learning ranking
- Non-GitHub data sources
