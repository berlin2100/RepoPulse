# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Planned

- PWA installability and offline mode (Phase 6)

## [0.6.0] — 2026-12-17

### Added

- **Phase 5.6.1: Dependency Intelligence**
- `@repopulse/dependencies` package with bounded discovery, collection, and
  parsers for four exact manifest basenames: `package.json` (`package-json`),
  `composer.json` (`composer-json`), `go.mod` (`go-mod`), and
  `requirements.txt` (`requirements-txt`). Declarations are bounded declarative
  constraints, never installed/resolved versions, vulnerabilities, or risk
  scores.
- Deterministic manifest discovery and ordering, parser/collection limits
  (256 KiB input/manifest, 2 MiB combined, 10,000 lines, 2,048-character lines,
  20,000 Go tokens, 1,000 retained manifests, 20 fetched manifests, 2,000
  declarations/manifest, 5,000 total declarations, 50 diagnostics/manifest, 100
  warnings), explicit null/lower-bound/truncation semantics, and safe diagnostics.
- Shared `DependencyIntelligenceDTO` contract (`schemaVersion: "1.0"`), inventory
  statuses (`present`, `missing`, `unavailable`), and manifest analysis statuses
  (`parsed`, `partial`, `unsupported`, `unavailable`, `too_large`, `invalid`,
  `not_analyzed`). The current collector discovers only the four supported
  basenames and does not emit `unsupported` records; the status remains
  schema-supported for contract compatibility.
- Secure Git Blobs text retrieval (`GET /repos/{owner}/{repo}/git/blobs/{sha}`)
  using the existing GitHub client with no blob caching, strict base64/UTF-8
  validation, SHA/size verification, and bounded decoded bytes. Raw manifest
  content is never returned in DTOs or error messages; credential-bearing URI-like
  values are omitted with diagnostics and control characters are sanitized.
- `POST /api/dependencies` API endpoint returning `DependencyIntelligenceDTO`
  with the existing JSON request validation, 16 KiB body limit, safe error
  mapping, and no history persistence.
- `repopulse dependencies <owner/repository>` CLI command with `--json`,
  `--output <path>`, `--force`, and `--help`. The default command calls
  `POST <API_BASE_URL>/api/dependencies` and requires the API server; it does
  not replace this transport with direct package composition.
- Dashboard **Dependency Intelligence** section (`DependencySection.ts`):
  `ApiClient.dependencies()` calls `POST /api/dependencies` with strict runtime
  validation (`isDependencyIntelligenceDTO`), rendered as bounded declarative
  manifest evidence with loading/success/empty/error states, Persian/English
  localized labels, RTL/LTR bidi isolation, responsive theme-token styling,
  accessible controls/status regions, locale-preserving updates, and disposal.
  It remains separate from scoring, comparison, history/trends, and does not
  derive dependency versions, risk scores, or persistence.
- Documentation: `docs/dependency-intelligence.md` and reconciled updates to
  README, ARCHITECTURE, ROADMAP, CHANGELOG, GitHub API, data model, intelligence
  model, web/API integration, dashboard, and historical-intelligence docs.
- Version bump to `0.6.0` and `CURRENT_PHASE = 5`: `PROJECT_VERSION` and all
  workspace package versions are `0.6.0`; `/health` reports `0.6.0` / phase `5`.
- Release preparation: corrected `GITHUB_TOKEN` boundary documentation to state
  that only trusted API server and CLI processes read it (browser code never
  reads, receives, or bundles it), and updated the README previously verified
  test baseline.

## [0.5.0] — 2026-12-10

### Added

- **Phase 4: Multi-repository comparison & historical score tracking**
- `POST /api/compare` — compare 2–5 repositories with the same scoring model; returns ranked comparison with all five factors, per-item errors for partial failures, model-version incompatibility warnings, and coverage-gap warnings.
- `GET /api/history/:owner/:repo` — retrieve stored score history with `limit` (1–200), `from`, `to` query parameters; returns empty response (200) when no history store is configured.
- `repopulse compare` CLI command — human-readable and JSON output, `--output`/`--force`, ranking with competition ties, model version, all factors, exit code 0 on partial success.
- `repopulse history` CLI command — human-readable and JSON output, `--limit`/`--from`/`--to`, `--output`/`--force`, shows current/previous/delta, chronological table, model mismatch warning.
- Dashboard **Comparison** section — dynamic add/remove repository inputs (2–5), validation with inline errors, loading/partial/error states, all factors displayed, competition ranking, warnings.
- Dashboard **History** section — loads records, shows current/previous with delta, SVG line chart (null scores skipped, never plotted as zero), empty state, model version mismatch warning.
- **Versioned JSON history storage** (`@repopulse/history`):
  - Per-repository files under `data/history/repository-history-v1/`
  - Atomic writes (temp file + rename), per-file async queue for concurrent writes
  - Runtime validation on every read; corrupt/unsupported files backed up with timestamp
  - Bounded retention (500 records/repo); oldest pruned on write
  - Content-based deduplication (ignores `capturedAt`/`id`); `null` scores preserved as `null`
  - `capturedAt` = report's `analyzedAt`; queries return oldest-first
- `@repopulse/comparison` package — pure `buildComparison` + `compareRepositories` orchestration; no new scoring formula.
- Shared DTOs with explicit schema versions (`COMPARISON_SCHEMA_VERSION = "1.0"`, `HISTORY_SCHEMA_VERSION = "repository-history-v1"`) and runtime validators in `@repopulse/shared` and browser validators.
- Comprehensive test coverage:
  - `tests/history-store.test.ts` — persistence, bounded queries, pruning, dedup, null scores, corruption, unsupported schema, invalid records, concurrent writes
  - `tests/comparison.test.ts` — validation, ranking, ties, insufficient/null, model mismatch, coverage gap, partial failures, concurrency
  - `tests/server-compare.test.ts` — API compare success, partial failures, history persistence, regression
  - `tests/server-history.test.ts` — API history queries, validation, empty store, `/api/score` history persistence
  - `tests/cli-compare.test.ts` — human/JSON/output, validation, failures, help
  - `tests/cli-history.test.ts` — human/JSON/output, queries, validation, failures, help
  - `tests/web-comparison.test.ts` — input validation, normalization, deltas
  - `tests/web-history.test.ts` — summary, chart null-skip, model mismatch, empty
  - `tests/web-phase4-api.test.ts` — API client compare/history with runtime validation
- Documentation: `docs/comparison.md`, `docs/history-storage.md`, updated `docs/web-api-integration.md`
- Version bump to `0.5.0`, `CURRENT_PHASE = 4`
- `.gitignore` entry for `data/`

### Fixed

- History persistence on `/api/score` and successful `/api/compare` items only when `historyStore` is explicitly injected or when no service/scoreService is injected (avoids test pollution).
- Comparison returns 200 with per-item errors on partial/all failures to preserve structured details; top-level warnings explain failures.
- Dashboard comparison/history components dispose correctly; CSS styles for new sections.

## [0.4.1] — 2026-12-10

### Fixed

- Phase 3.2 dashboard runtime hardening. `ApiClient` now validates the
  `RepositoryIntelligenceReportDTO` (and snapshot/health) contract at runtime;
  malformed objects, invalid JSON, empty bodies and unexpected content types
  return structured API errors instead of being treated as success.
- Network failures map to `network_error` (HTTP-like `503`), timeouts to `504`,
  and proxy upstream failures to `502`/`504` JSON errors. Raw HTML error pages
  are never surfaced to the dashboard.
- The development proxy uses a bounded upstream timeout, forwards only
  `content-type`/`accept`, drops cookies and authorization headers, and returns
  structured JSON when the API is unavailable or returns a non-JSON body.
- The header API indicator now calls `GET /health`, supports
  `checking`/`connected`/`disconnected`, refreshes on an interval, de-duplicates
  overlapping checks, and is cleaned up when the dashboard is disposed.
- `DashboardController` now guards against concurrent `search()` calls, so two
  immediate submissions produce one request.
- The search control is created once and updated in place, preserving the input
  value and last query across loading/error renders. Invalid input now shows a
  localized validation message instead of being ignored.
- RTL/LTR: repository names are explicitly LTR via `dir="ltr"`,
  `unicode-bidi: isolate`, and safe wrapping; long identifiers/evidence strings
  wrap instead of causing horizontal overflow. Removed the ineffective
  `[dir="ltr"] .repo-name` selector.
- Scoring presentation: the overall gauge uses the server-provided
  `scoreLabel`, and low-coverage/insufficient states use `scoreLabel` instead of
  duplicating the coverage threshold in the browser. Per-factor colors remain a
  clearly documented visual-only helper.

### Added

- `docs/web-api-integration.md` documenting the dashboard/API architecture,
  client validation, endpoints, proxy behavior, health indicator, errors,
  startup commands, environment variables, and limitations.
- Runtime/regression tests for API response validation, network/timeout errors,
  proxy availability/failure paths, health states, and controller concurrency.
- `API_PROXY_TIMEOUT_MS` environment variable (`100`–`120000`, default `15000`).

## [0.4.0] — 2026-12-09

### Added

- Phase 3 professional interactive dashboard: Persian RTL interface, five-factor
  SVG bar chart and cards, overall score gauge with coverage/confidence,
  priority-sorted recommendations, limitations, comprehensive UI states, and a
  same-origin development proxy.
- Dashboard components under `apps/web/src/components`, API client, state
  controller, i18n, chart helpers, and `docs/dashboard.md`.
- Dashboard validation tests (223 tests total at release).

## [0.3.0] — 2026-12-09

### Added

- Phase 2 deterministic intelligence and health scoring engine.
- `packages/core`: judgment-free metric extraction from `RepositorySnapshotDTO`,
  including commit activity windows, maintenance ages and staleness,
  documentation and testing/CI evidence detection, and community/popularity
  signals. Default reference time is `snapshot.analyzedAt`, with an injectable
  `now`.
- `packages/scoring`: versioned health model `1.0.0` with five fixed factors —
  Development Activity (25%), Maintenance (20%), Documentation (20%), Testing
  and CI Evidence (20%), and Developer Community (15%).
- Documented factor sub-weights, decay curves, availability threshold (40% of
  component weight), coverage and confidence formulas, and score labels.
- Denominator re-normalization over available factors; unavailable factors are
  excluded instead of scored as zero. `overallScore` is `null` with label
  `insufficient` when no factor has evidence.
- Archived repositories treated as intentionally frozen: recency components are
  skipped and structural status is scored, so archive status is not a defect.
- Popularity capped at 20% of the community factor (3% of the overall model) to
  separate reach from quality.
- Deterministic, evidence-backed recommendations with `critical`, `high`,
  `medium`, `low`, and `informational` priorities and typed categories.
- `POST /api/score` reusing the existing ingestion service, with an injectable
  `ScoreService`, shared safe request parsing, body limits, and error mapping.
  `POST /api/analyze` is unchanged.
- CLI `score` command with human-readable output, `--json`, `--output <path>`,
  and `--force`, including score, coverage, confidence, factor breakdown,
  strengths, weaknesses, recommendations, and limitations. Shared safe
  JSON-output handling with `analyze`.
- Typed web presentation model (`apps/web/src/score-view.ts`) that maps a report
  DTO to display strings with no scoring logic in the browser.
- `SCORING_*` environment variables for observation windows, documented in
  `.env.example` and read through `scoringOptionsFromEnv`.
- Offline tests for metric extraction, model weights, max/min scores, missing
  factors, re-normalization, zero available factors, sparse/recent/old commits,
  archived repositories, missing README/license, test/CI detection, contributor
  truncation, popularity vs quality, coverage/confidence, recommendation shape,
  repeated-run determinism, a golden report, the API, the CLI, and the web
  presentation model (213 tests total).
- Documentation: `docs/scoring-model.md`, `docs/metrics-reference.md`, and
  `docs/scoring-limitations.md`, plus updated README and architecture.

### Changed

- Project version raised to `0.3.0`; current phase is `2`.
- `@repopulse/core` now reports `CORE_STATUS = "implemented"` and exposes
  deterministic metrics; `@repopulse/scoring` reports
  `SCORING_STATUS = "implemented"`.
- `apps/server` and `apps/cli` depend on `@repopulse/scoring`;
  `packages/scoring` depends on `@repopulse/core`.
- Web preview copy now describes the Phase 2 intelligence engine.

### Security

- Scoring runs only on the server and in the CLI; the browser receives no
  credentials and contains no scoring logic.
- Score responses and CLI errors contain no stack traces or secrets; the GitHub
  token is still read only in server/CLI processes.
- No runtime dependencies were added for scoring, and no AI or external ranking
  service is used.

### Known limitations

- Public repositories only; no OAuth or private repository access.
- Scores describe one collected snapshot and are not a verdict on code quality,
  test success, CI success, security, or license compatibility.
- Bounded commit, contributor, and tree collection means some metrics are lower
  bounds; truncation lowers confidence.
- Scores are comparable only under the same model version and similar coverage.
- The dashboard and offline/PWA features are not implemented.

## [0.2.0] — 2026-12-09

### Added

- Phase 1 GitHub ingestion engine.
- Typed GitHub REST client with native `fetch`, injectable fetch, configurable
  timeout, bounded retries, concurrency limiting, response-size limits, and
  typed errors.
- GitHub REST API version `2022-11-28` with the documented accept and user-agent
  headers.
- Strict owner/repository and GitHub URL parsing with typed validation errors.
- Collectors and normalization for repository metadata, languages, recent
  commits, contributors, recursive file trees, and evidence-only project
  indicators.
- Shared snapshot DTOs (`RepositorySnapshotDTO` and related types) with schema
  version `1.0` and ISO 8601 timestamps.
- In-memory cache with TTL, `ETag`/`If-None-Match` and `304` handling,
  in-flight request deduplication, bounded entries, and complete-only snapshot
  caching.
- Optional collection failures and truncation reported as `collectionWarnings`;
  repository metadata remains required.
- API `POST /api/analyze` with request validation, a 16 KiB body limit,
  structured errors, and safe status mapping for 404, 422, 429, 502, 504, and
  unexpected failures.
- CLI `analyze` command for `owner/repository` and GitHub URLs, with
  human-readable summaries, `--json`, `--output <path>`, `--force`, and
  overwrite protection.
- 133 new offline tests covering parsing, normalization, pagination, rate
  limits, retries, timeouts, ETag/304, response limits, tree truncation, server
  validation, CLI JSON/output, and secret redaction (146 tests total).
- Documentation: `docs/github-api.md`, `docs/data-model.md`, and expanded
  README, architecture, roadmap, environment, and contribution docs.

### Changed

- Project version raised to `0.2.0`; current phase is `1`.
- `@repopulse/github` now reports `GITHUB_INTEGRATION_STATUS = "implemented"`.
- `apps/server` and `apps/cli` depend on `@repopulse/github`.
- `runCli` and the API handler are asynchronous and accept injectable services
  for testing.
- Web preview copy now describes the Phase 1 ingestion engine instead of a
  Phase 0 scaffold.

### Fixed

- Corrected the canonical GitHub owner to `berlin2100` in project metadata,
  documentation, the web footer, and the license.
- Restored `parsePort` alongside the new `parseBoundedInt` configuration helper.
- Handled `204 No Content` and empty contributor lists without fabricating data.

### Security

- `GITHUB_TOKEN` is read only in server/CLI processes and is never bundled into
  browser assets.
- Tokens are redacted from network and CLI error messages.
- GitHub base URL is restricted to `https://api.github.com`; API paths reject
  traversal, query strings, fragments, and cross-origin targets.
- API errors and reports contain no stack traces or secrets.
- `.env` remains ignored by Git; no secrets were committed.

### Known limitations

- Public repositories only; no OAuth or private repository access.
- The recursive tree may be truncated by GitHub or by the local entry cap; both
  are reported.
- Commit and contributor collection are bounded and may report truncation.
- The in-memory cache is per process and is lost on restart.
- Scoring and the dashboard are not implemented.

## [0.1.0] — 2026-12-09

### Added

- Phase 0 project foundation for RepoPulse.
- Bun workspace monorepo with `apps/web`, `apps/server`, `apps/cli`, and
  `packages/core`, `packages/github`, `packages/scoring`, `packages/shared`.
- Strict TypeScript configuration with no-emit type-checking.
- Shared project constants and `parsePort` configuration helper with tests.
- API scaffold exposing `GET /health` and a structured JSON 404.
- CLI scaffold supporting `help`, `version`, and safe rejection of unknown
  commands.
- Web placeholder shell (HTML/CSS/TypeScript) with a development-only static
  server, PWA manifest, icon, responsive layout, and RTL-ready CSS.
- Test suite covering shared utilities, workspace packages, API, and CLI
  (13 tests).
- Documentation: README, architecture, roadmap, contributing guide, environment
  audit, and an ADR for the Bun monorepo decision.
- Repository hygiene: MIT license, `.gitignore`, `.env.example`, `.editorconfig`,
  `bunfig.toml`.

### Security

- No GitHub token handling implemented yet; `.env` files are ignored and the
  token is documented as server-side only.
- No secrets committed and no automatic commits or pushes performed.

[Unreleased]: https://github.com/berlin2100/RepoPulse/compare/v0.4.1...HEAD
[0.4.1]: https://github.com/berlin2100/RepoPulse/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/berlin2100/RepoPulse/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/berlin2100/RepoPulse/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/berlin2100/RepoPulse/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/berlin2100/RepoPulse/releases/tag/v0.1.0
