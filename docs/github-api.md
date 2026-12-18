# GitHub API Integration

This document describes how RepoPulse talks to GitHub, how the local API exposes
the result, and which limits are enforced. It covers the Phase 1 ingestion
engine, the scoring/comparison/history/trends endpoints that reuse it, and the
bounded Git Blobs retrieval used by Dependency Intelligence.

- **Provider:** GitHub REST API
- **API version:** `2022-11-28` (sent as `X-GitHub-Api-Version`)
- **Base URL:** `https://api.github.com`
- **Accept header:** `application/vnd.github+json`
- **User agent:** `RepoPulse/0.6.0 (+https://github.com/berlin2100/RepoPulse)`
  (uses `PROJECT_VERSION`, `0.6.0`)

The version is pinned in `packages/github/src/http.ts` and reported in every
snapshot under `source.apiVersion`.

---

## 1. Endpoints used

| Purpose | Method and path |
| --- | --- |
| Repository metadata | `GET /repos/{owner}/{repo}` |
| Language statistics | `GET /repos/{owner}/{repo}/languages` |
| Recent commits | `GET /repos/{owner}/{repo}/commits?per_page={n}&page={n}` |
| Contributors | `GET /repos/{owner}/{repo}/contributors?per_page={n}&page=1` |
| Recursive file tree | `GET /repos/{owner}/{repo}/git/trees/{default_branch}?recursive=1` |
| Dependency manifest Git blob text | `GET /repos/{owner}/{repo}/git/blobs/{blob_sha}` (Dependency Intelligence only) |

Snapshot ingestion does not download file contents or avatar images. Dependency
Intelligence separately retrieves only selected supported manifest blobs
(`package.json`, `composer.json`, `go.mod`, `requirements.txt`) through the
bounded Git Blobs endpoint; raw blob content is never cached, logged, or
returned in DTOs or error messages. Only fixed API paths are requested;
arbitrary user-supplied URLs are never fetched.

---

## 2. Authentication

`GITHUB_TOKEN` is optional and is read only from the server or CLI process
environment. It is sent as:

```http
Authorization: Bearer <token>
```

The token is server-side only:

- never bundled into `apps/web` or any browser asset,
- never written to snapshots, reports, logs, or error messages,
- redacted from network and CLI error text if a runtime error echoes it.

Without a token, GitHub applies its public unauthenticated rate limit (typically
60 requests per hour per IP). With a token, the limit is typically 5,000 requests
per hour, subject to GitHub's current policy. A single snapshot uses the fixed
repository/languages/commits/contributors/tree endpoints plus extra commit pages
when configured. Dependency Intelligence separately uses repository metadata, tree
retrieval, and up to 20 selected manifest blob requests in one analysis.

---

## 3. Rate limits

The client reads these response headers:

| Header | Use |
| --- | --- |
| `x-ratelimit-remaining` | Detects an exhausted quota on `403` |
| `x-ratelimit-reset` | Becomes `resetAt` in the typed error |
| `retry-after` | Preferred wait time for `403`/`429` |

Behavior:

- `403` with `x-ratelimit-remaining: 0`, any `429`, or a present `Retry-After`
  becomes `GitHubRateLimitError`.
- If `Retry-After` is short enough (at most `2000 ms` by default), the client
  waits and retries once within the retry budget.
- Longer waits are not attempted; the error includes `retryAfterSeconds` and/or
  `resetAt`.
- The local API returns `429 github_rate_limited` and forwards `Retry-After`
  when available.

Retries are bounded by `GITHUB_MAX_RETRIES` (default `2`). There are no
unbounded retry loops.

---

## 4. Retries, timeouts, and concurrency

| Setting | Default | Behavior |
| --- | --- | --- |
| `GITHUB_REQUEST_TIMEOUT_MS` | `10000` | Aborts the request and throws `GitHubTimeoutError`; timeouts are not retried |
| `GITHUB_MAX_RETRIES` | `2` | Retries transient network failures and `5xx` responses |
| `GITHUB_MAX_CONCURRENT_REQUESTS` | `4` | Semaphore around all GitHub requests in a process |

Backoff starts at 250 ms and doubles per attempt. `Retry-After` waits are only
used when they fit the local 2 s cap.

---

## 5. Caching and conditional requests

The cache is in-memory and per process.

- **TTL:** `GITHUB_CACHE_TTL_MS` (default `60000`; `0` disables caching).
- **Conditional requests:** cached responses keep their `ETag`; later requests
  send `If-None-Match`, and `304 Not Modified` reuses the cached payload.
- **Deduplication:** simultaneous requests for the same URL share one promise.
- **Bounds:** at most 200 HTTP entries and 50 snapshots; the oldest entry is
  evicted.
- **No error caching:** authorization failures and other errors are not cached.
- **No blob-content caching:** Dependency Intelligence Git blob requests use
  `cache: false`; raw manifest content is never stored in the generic client
  cache.
- **Complete-only snapshots:** a snapshot is cached only when it has no
  collection warnings and no tree truncation. Partial data is never served as a
  complete cached result.

There is no Redis or external cache service.

---

## 6. Pagination

- Uses `per_page` and `page` query parameters.
- Commit pages are bounded by `GITHUB_MAX_COMMIT_PAGES` (default `2`) and
  `GITHUB_COMMIT_LIMIT` (default `30`).
- Contributors use one page up to `GITHUB_CONTRIBUTOR_LIMIT` (default `30`).
- The GitHub `Link` header is used only to detect that more data exists. Link
  targets are never followed directly, preventing redirection to arbitrary
  hosts.
- Truncation is reported through `collectionWarnings` rather than silently
  dropping data.

---

## 7. Response safety

- Maximum response size: **5 MiB**, enforced from `Content-Length` and actual
  bytes read.
- A `204 No Content` response is treated as an empty payload; it is not parsed
  as JSON.
- Invalid JSON, empty bodies, and unexpected payload shapes produce typed
  `GitHubInvalidResponseError` or `GitHubInvalidDataError`.
- Dependency Git blob retrieval additionally validates a 40-character lowercase
  blob SHA and request byte bounds, requires `encoding: "base64"`, strictly
  decodes base64 with decoded-size enforcement, verifies optional size/SHA
  metadata, rejects NUL bytes, and requires valid UTF-8 text. Failures return
  safe typed results without exposing content; see
  [dependency-intelligence.md](dependency-intelligence.md).
- API paths must start with `/`, must not contain `..`, `?`, or `#`, and must
  remain on the configured origin.
- `GITHUB_API_BASE_URL` must be exactly `https://api.github.com` in Phase 1.

---

## 8. Error mapping

| Upstream condition | Typed error | Local API response |
| --- | --- | --- |
| `401` | `GitHubAuthError` | `502 github_authentication_failed` |
| `403` without rate-limit signals | `GitHubForbiddenError` | `502 github_forbidden` |
| `403`/`429` rate limited | `GitHubRateLimitError` | `429 github_rate_limited` (+ `Retry-After`) |
| `404` | `GitHubNotFoundError` | `404 repository_not_found` |
| `422` | `GitHubUnprocessableError` | `422 github_validation_failed` |
| `5xx` after retries | `GitHubServerError` | `502 github_upstream_error` |
| Network failure | `GitHubNetworkError` | `502 github_unreachable` |
| Timeout | `GitHubTimeoutError` | `504 github_timeout` |
| Oversized/invalid body | `GitHubResponseTooLargeError`, `GitHubInvalidResponseError`, `GitHubInvalidDataError` | `502 github_invalid_response` |
| Unexpected exception | — | `500 internal_error` (no details/stack) |

---

## 9. Local API contract

### `GET /health`

```json
{
  "name": "RepoPulse",
  "version": "0.6.0",
  "phase": 5,
  "status": "ok"
}
```

The runtime metadata is aligned to `0.6.0` / phase `5` for the Phase 5.6.1
release; see
[dependency-intelligence.md](dependency-intelligence.md#version-and-phase-metadata).

### `POST /api/analyze`

Request:

```json
{ "repository": "owner/repository" }
```

`repository` may also be a URL such as
`https://github.com/owner/repository` (one trailing slash allowed). Bodies must
be valid JSON objects and at most 16 KiB.

Success: `200` with the `RepositorySnapshotDTO` documented in
[data-model.md](data-model.md). Responses use `Cache-Control: no-store`.

### `POST /api/score`

Request:

```json
{ "repository": "owner/repository" }
```

Uses the same validation, body limit, and ingestion as `/api/analyze`, then runs
the deterministic scoring model. Success is `200` with a
`RepositoryIntelligenceReportDTO` including `overallScore`, `scoreLabel`,
`coverage`, `confidence`, five factors, strengths, weaknesses,
recommendations, limitations, and versioned metadata. See
[scoring-model.md](scoring-model.md) for the contract and formulas. A report
with insufficient evidence returns `200` with `available: false` and
`overallScore: null`; it is not an error.

### `POST /api/dependencies`

Request:

```json
{ "repository": "owner/repository" }
```

Uses the same validation, 16 KiB body limit, POST-only behavior, and safe error
mapping as `/api/analyze` and `/api/score`. Success is `200` with a
`DependencyIntelligenceDTO` (`schemaVersion: "1.0"`, `generatedAt`,
`repository`, `inventory`, `manifests`, `summary`, `warnings`, `limitations`).
It fetches repository metadata, the recursive tree, and selected supported
manifest Git blobs; repository/tree failures propagate to the standard error
envelope, while per-manifest blob/parse outcomes are recorded in the DTO.
It does not affect snapshots, scoring, comparison, history, or trends, and
performs no history persistence; the dashboard presents it only in its own
declarative Dependency Intelligence section. See
[dependency-intelligence.md](dependency-intelligence.md) for formats, statuses,
limits, null/lower-bound semantics, and security behavior.

Failure envelope:

```json
{
  "error": "invalid_repository",
  "message": "Repository must use the owner/name form.",
  "details": { "reason": "missing_name" }
}
```

Other local status codes:

| Status | Code | Cause |
| --- | --- | --- |
| `400` | `invalid_json` | Body is not valid JSON |
| `400` | `invalid_request` | Missing/non-string `repository` |
| `400` | `invalid_repository` | Repository parser rejected the identifier |
| `405` | `method_not_allowed` | `/api/analyze`, `/api/score`, `/api/compare`, or `/api/dependencies` used with a method other than POST |
| `413` | `payload_too_large` | Body exceeds the 16 KiB limit |
| `415` | `unsupported_media_type` | JSON POST endpoint body does not use `Content-Type: application/json` |
| `404` | `not_found` | Unknown route |

---

## 10. Known limitations

- Public repositories only; no OAuth, private repositories, or GitHub App auth.
- No GraphQL API usage.
- The recursive tree may be truncated by GitHub for very large repositories.
- Commit and contributor lists are intentionally bounded.
- The cache is process-local; multiple processes do not share it.
- No automatic rate-limit queue or persisted quota accounting.
- GitHub's `2022-11-28` version is documented here and pinned; changing it
  requires re-verifying payload assumptions.

---

## 11. Manual verification

```bash
# Unauthenticated rate limit and API reachability
curl -sS https://api.github.com/rate_limit

# Live CLI ingestion
bun run cli -- analyze colinhacks/zod

# Live API ingestion
bun run dev:server
curl -sS -X POST http://localhost:8787/api/analyze \
  -H 'content-type: application/json' \
  -d '{"repository":"colinhacks/zod"}'
```

The automated test suite never uses the network.
