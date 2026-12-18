# Web / API Integration

This document describes how the RepoPulse dashboard (`apps/web`) talks to the
RepoPulse API (`apps/server`). It reflects the current implementation through
Phase 5.6.1.

## Architecture

```
Browser (http://localhost:3000)
  │
  │  GET  /health
  │  POST /api/analyze
  │  POST /api/score
  │  POST /api/compare
  │  GET  /api/history/:owner/:repo
  │  GET  /api/trends/:owner/:repo
  │  POST /api/dependencies
  ▼
Web dev server — apps/web/src/dev.ts
  │  same-origin proxy for /api/* and /health
  ▼
RepoPulse API — apps/server/src/app.ts
  │
  └─ GitHub ingestion + deterministic scoring + dependency evidence (server-side only)
```

The browser never talks to GitHub directly and never imports scoring, GitHub,
or server packages. The dashboard receives validated DTOs and presents them:
`RepositoryIntelligenceReportDTO` for health scoring and
`DependencyIntelligenceDTO` for the separate declarative dependency section.

## API client responsibilities

The client lives in `apps/web/src/api/client.ts`, with runtime validators in
`apps/web/src/api/validate.ts`.

- Sends JSON requests with `Content-Type: application/json` and
  `Accept: application/json`.
- Applies a per-request timeout (default `30_000 ms`) with `AbortController`.
- Rejects non-JSON successful responses, empty bodies, invalid JSON, and
  payloads that do not match the documented DTO contract.
- Validates nested report structures: repository identity, factors, evidence,
  recommendations, strengths/weaknesses, limitations, and scoring metadata.
- Validates dependency responses with `isDependencyIntelligenceDTO`, enforcing
  schema/bounds, inventory/truncation/null invariants, manifest/declaration
  consistency, ecosystem summaries, and summary counts before rendering.
- Provides `ApiClient.dependencies(repository)` for `POST /api/dependencies`;
  dependency results are rendered only in `DependencySection` and never mutate
  scoring, comparison, or history/trends state.
- Distinguishes transport failures (`network_error`), timeouts (`timeout`),
  HTTP errors (`http_*` or a structured server code), and invalid payloads
  (`invalid_response`, `empty_response`).
- Never trusts a TypeScript assertion on network data and never renders a raw
  HTML error page.

The validators check the contract only. They do not re-implement scoring
weights, thresholds, coverage, confidence, or label derivation, and they do not
derive dependency versions, vulnerabilities, or dependency risk scores.

## Endpoints

### `GET /health`

Returns server metadata used by the dashboard connectivity indicator.

```json
{
  "name": "RepoPulse",
  "version": "0.6.0",
  "phase": 5,
  "status": "ok"
}
```

### `POST /api/analyze`

Collects and normalizes a GitHub repository snapshot.

Request:

```json
{ "repository": "octocat/Hello-World" }
```

Success: `200` with a `RepositorySnapshotDTO` (`schemaVersion`, `analyzedAt`,
`source`, `repository`, `languages`, `commits`, `contributors`, `fileTree`,
`indicators`, `collectionWarnings`).

### `POST /api/score`

Returns the deterministic intelligence report used by the dashboard.

Request:

```json
{ "repository": "octocat/Hello-World" }
```

Success: `200` with a `RepositoryIntelligenceReportDTO`:

- `available`, `overallScore` (`number | null`), `scoreLabel`, `coverage`,
  `confidence`
- `factors[]` with `available`, `score`, `weight`, `confidence`, `evidence[]`,
  `strengths[]`, `weaknesses[]`, `explanation`
- `recommendations[]` with `priority`, `category`, `title`, `description`,
  `reason`, `evidence[]`
- `repository` identity, `limitations[]`, `strengths[]`, `weaknesses[]`,
  `metadata`, `schemaVersion`, `scoringModelVersion`, `analyzedAt`

Request bodies are limited to 16 KiB by the API server. `POST` is required;
other methods return `405`.

### `POST /api/compare`

Compares 2–5 repositories using the same scoring model.

Request:
```json
{ "repositories": ["octocat/Hello-World", "facebook/react", "torvalds/linux"] }
```

Success: `200` with a `RepositoryComparisonDTO`:

- `schemaVersion`, `comparisonAt`, `scoringModelVersions[]`
- `comparable` (boolean), `incompatibilityReason` (string | null)
- `items[]` with `requested`, `status` (`success` | `error`), `repository`,
  `analyzedAt`, `overallScore` (`number | null`), `scoreLabel` (`ScoreLabel | null`),
  `coverage`, `confidence`, `factors[]`, `evidenceAvailable`,
  `scoringModelVersion`, `warnings[]`, `limitations[]`, `error`, `rank`
- `ranking[]` with `fullName`, `overallScore`, `rank` (competition ranking)
- `warnings[]`

Items with `status: "error"` have `repository: null` and a structured `error`
object; successful items include the full factor breakdown. Ranking is produced
only when at least two reliable numeric scores share one model version. Warnings
explain partial failures, model-version mismatches, and large coverage gaps.

### `GET /api/history/:owner/:repo`

Returns stored score history for a repository.

Query parameters:
- `limit` (1–200, default 50) — maximum records to return
- `from` (ISO 8601) — only records captured at or after this time
- `to` (ISO 8601) — only records captured at or before this time

Success: `200` with a `RepositoryHistoryResponseDTO`:

- `schemaVersion`, `repository` (`fullName`, `htmlUrl`)
- `records[]` with `recordSchemaVersion`, `id`, `repository`,
  `capturedAt` (the report's `analyzedAt`), `overallScore` (`number | null`),
  `scoreLabel`, `coverage`, `confidence`, `factors[]`, `scoringModelVersion`,
  `reportSchemaVersion`
- `total` (number of matching records before limit), `limit`, `from`, `to`,
  `warnings[]`

Records are returned chronological (oldest first). `null` scores are never
stored as zero; they are returned as `null` with `scoreLabel: "insufficient"`.

Request bodies are limited to 16 KiB by the API server.

### `POST /api/dependencies`

Returns bounded declarative dependency-manifest evidence for supported manifests
(`package.json`, `composer.json`, `go.mod`, `requirements.txt`). The dashboard
consumes this endpoint in its dedicated `DependencySection` through
`ApiClient.dependencies()` and renders the validated evidence only in that
section. See [dependency-intelligence.md](dependency-intelligence.md) for the
full contract, limits, and security boundaries.

Request:

```json
{ "repository": "octocat/Hello-World" }
```

Uses the same validation, 16 KiB body limit, POST-only behavior, and safe error
mapping as `/api/analyze` and `/api/score`. Success is `200` with a
`DependencyIntelligenceDTO` (`schemaVersion: "1.0"`, `generatedAt`,
`repository`, `inventory`, `manifests`, `summary`, `warnings`, `limitations`).

It fetches repository metadata, the recursive tree, and selected supported
manifest Git blobs; repository/tree failures propagate to the standard error
envelope, while per-manifest blob/parse outcomes are recorded in the DTO.
It does not affect snapshots, scoring, comparison, history, or trends and
performs no history persistence. Missing or unavailable inventory states render
as explicit non-absence empty states with null counts shown as `N/A`, not zero.

## Error handling

The API uses a structured envelope:

```json
{ "error": "invalid_repository", "message": "Repository must use the owner/name form.", "details": { "reason": "missing_name" } }
```

| Condition | HTTP status | Code |
| --- | --- | --- |
| Invalid repository format | `400` | `invalid_repository` |
| Repository missing/private | `404` | `repository_not_found` |
| GitHub rate limit | `429` | `github_rate_limited` (with `Retry-After`) |
| GitHub timeout | `504` | `github_timeout` |
| GitHub upstream/network failure | `502` | `github_upstream_error`, `github_unreachable`, etc. |
| Unexpected server failure | `500` | `internal_error` |
| Invalid JSON / missing field | `400` | `invalid_json`, `invalid_request` |
| Body too large | `413` | `payload_too_large` |
| Unknown route | `404` | `not_found` |
| Wrong method | `405` | `method_not_allowed` |

Client-side transport/validation errors use HTTP-like representations:

| Client code | Status | Meaning |
| --- | --- | --- |
| `network_error` | `503` | Connection refused, DNS failure, offline |
| `timeout` | `504` | Client-side request timeout |
| `invalid_response` | `502` | Non-JSON content type, invalid JSON, or contract mismatch |
| `empty_response` | `502` | Successful status with an empty body |
| `aborted` | `499` | Request cancelled by the dashboard |
| `http_<status>` | upstream | Non-JSON HTTP error without a structured code |

The dashboard maps these to localized Persian states (`network`, `timeout`,
`invalidResponse`, `server`, `rateLimit`, `invalidRepo`, `unknown`) and offers a
retry button for error states. Raw English/HTML error bodies are not rendered.

## Development proxy

`apps/web/src/dev.ts` serves static files and proxies `GET /health`, `GET|POST
/api/*` to `API_BASE_URL`.

- **Timeout:** bounded by `API_PROXY_TIMEOUT_MS` (default `15_000 ms`,
  allowed `100`–`120_000`).
- **Headers:** only `content-type` and `accept` are forwarded upstream.
  Browser cookies and `authorization` headers are intentionally dropped.
- **Bodies:** request bodies are forwarded unchanged for methods other than
  `GET`/`HEAD`.
- **Success:** upstream status, JSON body, `content-type`, and `Retry-After`
  are preserved; `Cache-Control: no-store` is added.
- **Failure:** connection refusal → `502 {"error":"upstream_unavailable"}`;
  timeout → `504 {"error":"upstream_timeout"}`; non-JSON upstream body (for
  example a Bun HTML error page) → `502 {"error":"upstream_invalid_response"}`.
  All failures are JSON, never HTML.
- **Unknown API routes** are forwarded, so the API's JSON `404` is preserved.

## Health indicator

`apps/web/src/state/health.ts` implements the header status indicator.

- States: `checking`, `connected`, `disconnected`.
- Calls `GET /health`; `connected` requires a valid payload with `status: "ok"`.
- Refreshes every `30_000 ms`; overlapping checks are de-duplicated.
- Network errors, timeouts, invalid payloads, and thrown errors become
  `disconnected`.
- The dashboard calls `dispose()` on `pagehide`, which clears the timer and
  aborts outstanding work. The indicator is not hard-coded to `connected`.

## Development startup

Terminal 1 — API:

```bash
cd ~/RepoPulse
PORT=8787 bun run dev:server
```

Terminal 2 — dashboard:

```bash
cd ~/RepoPulse
WEB_PORT=3000 API_BASE_URL=http://localhost:8787 bun run dev:web
```

Open `http://localhost:3000`.

## Environment variables

| Variable | Used by | Default | Description |
| --- | --- | --- | --- |
| `PORT` | API server | `8787` | API listener port |
| `WEB_PORT` | Web dev server | `3000` | Dashboard listener port |
| `API_BASE_URL` | Web dev server | `http://localhost:8787` | Upstream API origin |
| `API_PROXY_TIMEOUT_MS` | Web dev server | `15000` | Proxy upstream timeout (`100`–`120000`) |
| `GITHUB_TOKEN` | API server and CLI | empty | Trusted server-side GitHub token; never sent to or bundled in the browser |

Additional server/scoring variables are documented in `.env.example` and
`docs/scoring-model.md`.

## Current limitations

- The web server is a **development server** using in-memory `Bun.build`
  transpilation. There is no production static build pipeline yet.
- The dashboard has no authentication, service worker, or offline mode
  (deferred to future roadmap phases).
- Only public repositories are supported today.
- Per-factor colors use a client-side visual helper because the report DTO has
  no per-factor label. Overall tones and insufficient/low-coverage messaging use
  the server-provided `scoreLabel`.
- DOM-level browser tests are not part of the offline suite. Layout, RTL,
  keyboard, touch, and viewport claims require a real browser; Termux screen
  capture and UI automation were unavailable during Phase 4 verification.
  Dependency section behavior is covered by offline validator/client/HTML and
  stub-DOM state tests, not real-browser interaction tests.
- Dependency Intelligence in the dashboard is bounded declarative manifest
  evidence only; it is not a dependency vulnerability, license, freshness,
  build-success, or risk assessment and is not persisted in history/trends.
