# Architecture

This document describes the current RepoPulse architecture, including the
Phase 2 intelligence and scoring engine, the Phase 3/4 API and dashboard, the
Phase 5.1–5.4 intelligence/trends extensions, and the Phase 5.6.1
Dependency Intelligence surface.

- **Status:** runtime metadata is `0.6.0` / Phase `5`. Public GitHub
  ingestion, normalization, deterministic health scoring, `POST /api/analyze`,
  `POST /api/score`, `POST /api/compare`, history/trends APIs, the CLI commands,
  and the dashboard are implemented. Dependency Intelligence is implemented as
  a separate `POST /api/dependencies` API, `repopulse dependencies` CLI
  command, and dedicated dashboard evidence section; it never feeds scoring,
  comparison, or history/trends. See
  [docs/dependency-intelligence.md](docs/dependency-intelligence.md) and
  [docs/dashboard.md](docs/dashboard.md).
- **Runtime:** Bun (TypeScript executed directly; no Node.js dependency).
- **Targets:** Android Termux, Linux, and desktop browsers.
- **Product shape:** PWA + CLI + HTTP API over a shared TypeScript core.

---

## 1. Design goals

1. **Separate logic from presentation.** Ingestion and normalization live in
   packages; HTTP and CLI layers only validate, call, and format.
2. **One source of truth.** Web, API, and CLI consume the same DTO contract and
   the same ingestion service.
3. **Security by default.** GitHub credentials remain server-side and are never
   bundled into browser assets. No arbitrary URLs are fetched.
4. **Explainable results.** Scoring exposes the factors behind a score and
   evidence limitations; no opaque rankings.
5. **Minimal dependencies.** The project ships two dev dependencies only
   (TypeScript and `@types/bun`) and no runtime dependencies. Native `fetch` and
   Bun built-ins are preferred.
6. **RTL-ready presentation.** Layout uses logical CSS properties so a future
   Persian/Arabic locale does not require a redesign.

## 2. Monorepo layout

```text
apps/
  web/      PWA shell: HTML, CSS, TypeScript (no business logic)
  server/   HTTP API: routing, validation, error mapping
  cli/      Terminal UX: argument parsing and formatted output
packages/
  core/     Deterministic metric extraction from snapshots
  github/   GitHub REST client, collectors, caching, normalization
  scoring/  Health model, factor scoring, recommendations, report assembly
  shared/   Constants, DTOs, validation and redaction utilities
  comparison/  Multi-repository comparison (pure builder + orchestration)
  history/   Versioned JSON storage for score history
  dependencies/ Bounded dependency manifest discovery, parsing, and collection
tests/      Cross-package tests and fixture data
docs/       Technical docs and ADRs
```

### Dependency rules

```text
apps/web    ──▶ packages/shared            (build/display types only)
apps/server ──▶ packages/github ──▶ shared
            ├─▶ packages/scoring ──▶ core ──▶ shared
            ├─▶ packages/comparison ──▶ github, shared
            ├─▶ packages/history ──▶ shared
            ├─▶ packages/dependencies ──▶ github, shared
            └─▶ packages/shared
apps/cli    ──▶ packages/github ──▶ shared
            ├─▶ packages/scoring ──▶ core ──▶ shared
            ├─▶ packages/comparison ──▶ github, shared
            ├─▶ packages/history ──▶ shared
            └─▶ packages/shared
packages/core         ──▶ shared
packages/scoring      ──▶ core, shared
packages/comparison   ──▶ github, shared
packages/history      ──▶ shared
packages/dependencies ──▶ github, shared (C1: actual package boundaries)
```

`packages/dependencies` uses `@repopulse/github` for its secure Git blob-text
adapter (`createGitHubBlobTextFetcher` → `fetchGitBlobText`) and
`@repopulse/shared` for the Dependency Intelligence DTO/constants. The package
does not import apps, scoring, comparison, or history; this phase documents the
actual dependencies rather than restructuring them. `apps/cli` has no
`@repopulse/dependencies` dependency: its default `dependencies` command calls
`POST /api/dependencies` over HTTP and requires the API server (C3).

- `packages/shared` must not import from any other workspace package.
- `packages/github` must not import `core`, `scoring`, or any app.
- `packages/core` extracts metrics only; it must remain runtime-agnostic (no
  `Bun.serve`, no DOM) and must not import `scoring`.
- `packages/scoring` consumes `core` metrics and `shared` DTOs; it must not
  fetch data or import app code.
- Apps compose packages; packages never import apps.
- The web app must never import server-only code or read `GITHUB_TOKEN`, and it
  contains no scoring logic — only a typed presentation model.

## 3. Runtime data flow (current)

```text
Browser dashboard                    CLI (analyze/score/compare/          CLI dependencies
  │ same-origin /api/*               history/trends direct packages)         │ POST /api/dependencies
  ▼                                       │ direct package/local history    ▼
apps/server ── validation ──▶ packages/github ◀────────────────────── apps/server
  │                              │  GitHub REST client, cache, retries, limits     │
  │                              ├─ collectors: repository, languages,              │
  │                              │  commits, contributors, tree                      │
  │                              ├─ indicators derived from the tree                │
  │                              ├─ fetchGitBlobText (secure bounded blobs)          │
  │                              └─ snapshot orchestration + warnings               │
  │                                          │                                      │
  │        RepositorySnapshotDTO ────────────┘                                      │
  ▼                                                                                 │
packages/core ── extractRepositoryMetrics ──▶ RepositoryMetrics                     │
  │                                                                                 │
  ▼                                                                                 │
packages/scoring ── scoreFactors / overall / recommendations ──▶                   │
RepositoryIntelligenceReportDTO                                                     │
  │                                                                                 │
  └─ POST /api/score, comparison/history/trends, dashboard                          │
                                                                                    ▼
                                      packages/dependencies ──▶ DependencyIntelligenceDTO
                                      (manifest discovery + parsers + collection;
                                       injected blob fetcher; no scoring/history)
```

`POST /api/analyze` returns the snapshot at the `RepositorySnapshotDTO` stage.
`POST /api/score` continues through `core` and `scoring` and returns the health
report. The dashboard consumes API endpoints through its same-origin development
proxy and renders report, risk, code-quality, comparison, history, and trends
views plus a separate Dependency Intelligence section backed by
`POST /api/dependencies`.

The CLI mirrors the analyze/score/compare/history/trends paths directly against
the packages/local history store, so those commands do not require a running API
process. The default `dependencies` command is the exception: it is an HTTP
client of `POST /api/dependencies` and requires the API server (C3).
Dependency Intelligence uses `packages/github`'s repository/tree collection and
secure Git blob-text retrieval through the server-side `GitHubDependencyService`
and the `@repopulse/dependencies` collector. It is a separate DTO and never
flows into snapshots, scoring, comparison, history, or trends; the dashboard
only displays the returned evidence in its own declarative section.

## 4. Application responsibilities

### `apps/web`

- Renders UI; owns no scoring or GitHub logic.
- Consumes API responses through `src/api/client.ts` with runtime validators in
  `src/api/validate.ts` (including strict `isDependencyIntelligenceDTO`
  validation); components cover report factors/recommendations, risks,
  code-quality observations, comparison, history, trends, and Dependency
  Intelligence.
- Contains a typed presentation model (`src/score-view.ts`) and display helpers
  that map DTOs to display strings. It performs no weighting, scoring, or
  evidence selection.
- Integrates Dependency Intelligence only through `ApiClient.dependencies()` in
  a dedicated `DependencySection`: localized Persian/English labels,
  loading/success/empty/error states, accessible controls, and responsive
  theme-token styling. It displays bounded declarative manifest evidence and
  never derives dependency versions, risk scores, or history.
- Development server (`src/dev.ts`) serves static assets, transpiles
  TypeScript in memory with `Bun.build`, and proxies `/api/*` and `/health` to
  the API server.
- PWA manifest exists; service worker and offline caching are deferred.

### `apps/server`

- Owns HTTP routing, request validation, error envelopes, and response headers.
- Reads `GITHUB_TOKEN` from its environment for server-side GitHub requests; the API server and CLI are the only trusted token-reading processes, and browser code never reads, receives, or bundles the token.
- Phase 2 routes:
  - `GET /health` — project name, version, phase, status.
  - `POST /api/analyze` — accepts `{"repository": "owner/name"}` or a GitHub
    URL and returns the normalized snapshot.
  - `POST /api/score` — reuses the same ingestion, then returns the
    deterministic `RepositoryIntelligenceReportDTO`.
- Phase 4 routes:
  - `POST /api/compare` — validates 2–5 repositories, scores each with the same
    model, builds comparison with ranking/warnings, persists history on success.
  - `GET /api/history/:owner/:repo` — reads versioned JSON history with
    `limit`/`from`/`to` query parameters; returns empty when no store configured.
- Phase 5 routes:
  - `GET /api/trends/:owner/:repo` — reads stored history and returns derived
    trends without modifying history.
  - `POST /api/dependencies` — collects bounded declarative Dependency
    Intelligence evidence via `GitHubDependencyService`; returns
    `DependencyIntelligenceDTO` and performs no history persistence.
- Enforces a 16 KiB request body limit and `405` for non-POST JSON API requests
  (analyze, score, compare, dependencies), with `415` for non-JSON content.
- History store is injectable; when omitted and no services are injected, a
  default `data/history/repository-history-v1/` store is used (avoids test
  pollution).
- Analysis, scoring, and dependency services are injectable for offline tests.
- Maps typed GitHub errors to safe status codes; unexpected errors become a
  generic `500` without stack traces.

### `apps/cli`

- Parses arguments and formats terminal output.
- Delegates ingestion to `@repopulse/github`, scoring to `@repopulse/scoring`,
  and local history/trends reads to `@repopulse/history` as applicable.
- Commands: `help`, `version`, `analyze`, `score`, `compare`, `history`,
  `trends`, `dependencies`.
- `analyze`, `score`, `compare`, `history`, `trends`, and `dependencies` support
  human-readable output, `--json`, `--output <path>`, and `--force` (with
  `--limit`/`--from`/`--to` for history); existing files are protected with an
  exclusive write flag.
- `compare` accepts 2–5 repositories; shows ranking, all factors, model version,
  warnings. `history` supports `--limit`, `--from`, `--to`; shows current,
  previous, delta, chronological table. `trends` renders derived trends.
- The default `dependencies` command calls `POST /api/dependencies` using
  `API_BASE_URL` (default `http://localhost:8787`) and requires the API server;
  it does not compose `@repopulse/dependencies` directly (C3). It validates the
  response DTO at runtime and displays inventory/manifests/summary/warnings/
  limitations with bounded console truncation and full JSON via `--json` or
  `--output`.
- Returns exit code `1` for validation, analysis/scoring/comparison/history/
  trends/dependency request, and filesystem failures.

### `packages/shared`

- Project identity, phase marker, configuration parsing helpers.
- Public snapshot DTOs, intelligence report DTOs, Dependency Intelligence DTOs
  and limits/statuses, and schema/model versions.
- `parsePort`, `parseBoundedInt`, and literal secret redaction.
- Must remain free of network, DOM, and app imports.

### `packages/github`

- Typed client for the GitHub REST API with injectable `fetch`.
- Validates repository identifiers and GitHub URLs.
- Collects metadata, languages, recent commits, contributors, and recursive
  trees.
- Normalizes untrusted JSON into DTOs; malformed optional entries are skipped,
  while missing repository identity fields are fatal.
- Computes evidence-only project indicators from tree paths.
- Orchestrates snapshots and records optional-collection failures as
  `collectionWarnings`.
- Provides secure, bounded Git blob text retrieval (`fetchGitBlobText`) used by
  the Dependency Intelligence package adapter: fixed `/git/blobs/{sha}` route,
  no cache, strict base64/UTF-8 validation, size/SHA checks, and no raw content
  in failures or logs.

### `packages/dependencies`

- Bounded discovery, collection, and parsers for four exact manifest basenames:
  `package.json`, `composer.json`, `go.mod`, and `requirements.txt`.
- Exposes `DependencyIntelligenceDTO` collection through
  `collectDependencyManifests`, with injected blob-text retrieval,
  deterministic ordering, parser/collection limits, null/lower-bound/truncation
  semantics, and safe bounded diagnostics.
- Depends only on `@repopulse/github` (blob-text adapter/types) and
  `@repopulse/shared`; performs no network/filesystem/DOM access in parser or
  collection logic and does not import scoring, comparison, history, or apps
  (C1).
- Current collector discovers only supported basenames and does not emit the
  schema-supported `unsupported` status (C2); it is not part of scoring,
  snapshots, or history/trends. The dashboard only renders its DTO through the
  dedicated Dependency Intelligence section.

### `packages/core`

- Extracts deterministic, judgment-free metrics from a `RepositorySnapshotDTO`.
- Detects documentation, test, CI, coverage, lint, and type-check evidence from
  tree paths and indicators.
- Resolves observation windows from options (defaults documented in
  `docs/metrics-reference.md`).
- Uses `snapshot.analyzedAt` as the default reference time so scoring the same
  snapshot twice is deterministic; `now` can be injected.
- Contains no scoring weights or quality judgments.

### `packages/scoring`

- Applies the fixed five-factor health model (`1.0.0`) to `RepositoryMetrics`.
- Owns factor sub-weights, decay curves, availability thresholds, coverage and
  confidence formulas, and score labels.
- Re-normalizes the weighted denominator over available factors and reports
  `overallScore: null` when no factor has evidence.
- Generates deterministic, evidence-backed recommendations.
- Assembles the versioned `RepositoryIntelligenceReportDTO` with strengths,
  weaknesses, limitations, and metadata.
- Reads optional window overrides from `SCORING_*` environment variables
  through `scoringOptionsFromEnv`.

### `packages/comparison`

- Pure builder `buildComparison` + orchestration `compareRepositories`.
- **No new scoring formula** — only composes existing `RepositoryIntelligenceReportDTO` values.
- Validates 2–5 repositories; rejects duplicates case-insensitively.
- Bounded concurrency (default 2) to respect upstream rate limits.
- Ranking:
  - Only among successful, available, non-`insufficient`, numeric scores sharing one model version
  - Competition ranking (1, 2, 2, 4) for ties
  - `comparable: false` with `incompatibilityReason` when mixed model versions
  - Coverage gap warning at ≥ 25 points
- Per-item errors for partial failures; successful items still ranked.
- `onReport` callback for optional history persistence (best-effort).
- Exports `validateComparisonRepositories` shared with CLI/API.

### `packages/history`

- Versioned JSON file storage under `data/history/repository-history-v1/`.
- Envelope schema: `repository-history-v1`; record schema: `1.0`.
- Atomic writes via temp file + `rename`; per-file async queue for concurrent writes.
- Records validated on read; corrupt/unsupported files backed up with timestamp.
- Bounded retention: 500 records per repo (oldest pruned).
- Deduplication: skips when latest record has identical score/label/coverage/confidence/model/factors/report schema (ignores `capturedAt`/`id`).
- `capturedAt` = report's `analyzedAt` (never the write time).
- Query: chronological (oldest first), default limit 50, max 200, `from`/`to` inclusive.
- `overallScore: null` stored and returned as `null` with `scoreLabel: "insufficient"` — never zero.

## 5. GitHub ingestion design

### Client

- Native `fetch`, injectable for offline tests.
- Base URL restricted to `https://api.github.com`; path builders reject
  traversal, query strings, fragments, and cross-origin URLs.
- Headers: `Accept: application/vnd.github+json`,
  `X-GitHub-Api-Version: 2022-11-28`, a `RepoPulse/0.6.0` user agent, and an
  optional `Authorization: Bearer <token>`.
- Responses are capped at 5 MiB and JSON is validated before use.

### Cache and performance

- In-memory only; no Redis or external service.
- Per-URL TTL (default 60 s) plus `ETag`/`If-None-Match`; `304 Not Modified`
  reuses the cached payload and refreshes its timestamp.
- Simultaneous requests for the same URL share one in-flight promise.
- Authorization failures and other errors are never cached.
- Bounded caches (200 HTTP entries, 50 snapshots) evict the oldest entry.
- A snapshot is cached only when it has no warnings and no tree truncation, so
  incomplete data is never served as complete.
- A semaphore limits concurrent GitHub requests (default 4).

### Retries and rate limits

- Transient network errors and `5xx` responses retry with bounded exponential
  backoff (default 2 retries).
- Timeouts are not retried.
- `Retry-After` is honored only when the wait fits the local 2 s cap; otherwise
  a typed rate-limit error is returned. Reset timestamps are surfaced in errors.
- `403` with `x-ratelimit-remaining: 0` and `429` are treated as rate limits.

### Collection policy

- Repository metadata is required; failure aborts the snapshot.
- Languages, commits, contributors, and tree failures become warnings with
  empty fallbacks.
- Commit and contributor truncation and tree truncation are reported as
  warnings.
- Snapshot ingestion does not download file contents or avatars. Separately,
  Dependency Intelligence retrieves only selected supported manifest blobs
  through the bounded Git Blobs endpoint described in
  [docs/dependency-intelligence.md](docs/dependency-intelligence.md); avatars
  are never downloaded.

## 6. Scoring engine design

The scoring engine is deterministic and versioned. It consumes a snapshot and
emits a `RepositoryIntelligenceReportDTO`; it never fetches data or uses
randomness, network access, or wall-clock time by default.

### Pipeline

```text
RepositorySnapshotDTO
  → packages/core: extractRepositoryMetrics(options)
  → packages/scoring: scoreFactors(metrics) → 5 FactorScoreDTO
  → packages/scoring: computeOverall(factors) → score, coverage, confidence
  → packages/scoring: buildRecommendations(metrics, factors, coverage, weight)
  → RepositoryIntelligenceReportDTO
```

### Fixed model (`1.0.0`)

| Factor | Weight | Main signals |
| --- | --- | --- |
| Development Activity | 25% | Commit recency (40), recent frequency (35), consistency (25) |
| Maintenance | 20% | Push recency (40), update recency (20), default branch (20), enabled status (20) |
| Documentation | 20% | README (25), license (20), contribution guide (10), changelog (10), docs dir (10), description (10), security (5), code of conduct (5), homepage (5) |
| Testing and CI Evidence | 20% | Tests (30), GitHub Actions (25), test config (10), other CI (10), coverage (10), lint (8), type-check (7) |
| Developer Community | 15% | Contributor breadth (35), distribution (30), repeated participation (15), popularity (20) |

### Missing data and re-normalization

- A component with no usable source data is unavailable, not zero.
- A factor is available only when at least 40% of its internal component weight
  has evidence (`MIN_FACTOR_AVAILABILITY = 0.4`).
- Unavailable factors are excluded from the denominator; available weights are
  re-normalized.
- `coverage = supportedWeight / 1.0 × 100`.
- Overall confidence is the available-weighted factor confidence multiplied by
  `coverage / 100`.
- If no factor is available, `overallScore` is `null` and the label is
  `insufficient`; the report still explains why.

### Determinism and configuration

- Relative ages default to `snapshot.analyzedAt`; a `now` value can be injected.
- Observation windows default to 30 / 90 / 365 / 84 / 180 days and can be
  overridden through `MetricOptions` or `SCORING_*` environment variables.
- Scores use one rounding rule (`roundTwo`) so repeated scoring of the same
  snapshot yields byte-identical JSON.
- `tests/scoring-golden.test.ts` guards the full default report against
  `tests/fixtures/scoring/golden-report.json`.

Exact formulas, labels, and examples live in
[docs/scoring-model.md](docs/scoring-model.md). Metric definitions live in
[docs/metrics-reference.md](docs/metrics-reference.md). Boundaries live in
[docs/scoring-limitations.md](docs/scoring-limitations.md).

---

## 7. Security model

| Concern | Rule |
| --- | --- |
| GitHub token | Read only in `apps/server` or the CLI process environment; never sent to the browser or bundled. |
| Environment files | `.env*` ignored by Git; `.env.example` contains no secrets. |
| Browser storage | Never persist GitHub tokens. |
| Logging | Tokens and authorization headers are not logged; network error messages redact the token. |
| Input validation | HTTP bodies, CLI arguments, repository identifiers, and GitHub JSON are validated before use. |
| SSRF | Only fixed GitHub API paths on `https://api.github.com` are requested. No user-supplied URL is fetched. |
| Errors | API returns structured JSON errors without stack traces, internal messages, or secrets. |
| Filesystem | CLI output paths are resolved and written with `wx` unless `--force`; NUL bytes are rejected. |
| Dependency blobs | Selected manifest blobs are fetched only through fixed Git Blobs routes, never cached as raw content, validated as bounded UTF-8/base64 with size/SHA checks, and never returned or logged raw. Credential-bearing URI-like values are omitted with diagnostics; control characters are sanitized. |
| Git | No secrets in commits; no automatic commits or pushes. |

## 8. Error handling and validation

- **Server:** returns `{ "error": "<code>", "message": "<safe message>",
  "details"?: ... }` with an appropriate status code.
- **CLI:** validation and analysis failures print safe messages to stderr and
  return `1`.
- **Packages:** throw typed errors (`GitHubNotFoundError`,
  `GitHubRateLimitError`, `GitHubTimeoutError`, `GitHubInvalidDataError`, etc.);
  callers decide presentation.
- **Configuration:** `parsePort` and `parseBoundedInt` fall back to safe
  defaults rather than crashing on malformed values.
- **Response bodies:** the server limits request bodies to 16 KiB; the client
  limits GitHub responses to 5 MiB.

## 9. Testing strategy

- `bun test` with files in `tests/`; all suites run offline.
- GitHub behavior is tested with injected fetch implementations, fixtures, and
  controlled clocks.
- Coverage includes input parsing, HTTP status mapping, rate limits, retries,
  timeouts, ETag/304, pagination, response-size limits, normalization, tree
  truncation, snapshot warnings, server validation, CLI JSON/output behavior,
  and secret redaction.
- Phase 2 adds deterministic scoring tests: metric extraction and evidence
  detectors, factor weights, maximum/minimum scores, missing factors,
  re-normalization, zero available factors, sparse/recent/old commits, archived
  repositories, missing README/license, test/CI detection, contributor
  truncation, popularity vs quality, coverage/confidence formulas,
  recommendation shape and priorities, repeated-run determinism, a golden report,
  API `POST /api/score`, CLI `score`, and the web presentation model.
- Phase 2 brings the suite to 213 tests across 16 files.

## 10. RTL and internationalization

- Use logical CSS properties (`margin-inline`, `padding-block`,
  `border-inline-start`) rather than left/right where layout direction matters.
- Centralized Persian (`fa`, RTL default) and English (`en`, LTR) dictionaries
  live in `apps/web/src/i18n/translations.ts`; components contain no hardcoded
  localized strings or colors.
- Persisted locale/theme preferences update `<html>` `lang`, `dir`, and
  `data-theme` without recreating dashboard components or clearing inputs/results.
- Dynamic identifiers, paths, constraints, and other mixed-direction text use
  `dir="auto"`/`dir="ltr"` with bidi isolation so English tokens remain readable
  inside Persian RTL layouts while long values wrap safely.

## 11. Compatibility and constraints

Validated on Android 11 / Termux / aarch64 (see `docs/environment.md`):

- Node.js and npm are absent; all tooling must work with Bun.
- Free storage is tight (~1.4 GB at Phase 2); avoid heavy dependencies and
  caches.
- Bun 1.4 defaults to an isolated linker; `bunfig.toml` pins `hoisted` so
  workspace packages resolve from the repository root.
- Bun's built-in SQLite and HTTP server work on this platform.
- No Docker, systemd, or desktop browser automation is assumed.

## 12. Decision records

- [ADR 0001: Bun workspace monorepo](docs/adr/0001-bun-workspace-monorepo.md)
