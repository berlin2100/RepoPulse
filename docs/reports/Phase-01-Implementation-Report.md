# RepoPulse — Phase 1 Audit Report

**Phase:** 1 — GitHub Ingestion Engine
**Project:** RepoPulse (`~/RepoPulse`)
**Canonical GitHub owner:** `berlin2100`
**Report date:** 2026-12-09
**Runtime:** Bun 1.4.5 · TypeScript 5.9.3 · Android 11 / Termux / aarch64
**Version:** `0.2.0` · Snapshot schema `1.0` · GitHub REST API version `2022-11-28`

---

## 1. Executive summary

Phase 1 is implemented and verified. RepoPulse now ingests public GitHub
repository data through a typed REST client, normalizes it into stable DTOs,
and exposes it through `POST /api/analyze` and the CLI `analyze` command.

The work covers:

- strict owner/repository and GitHub URL validation;
- repository metadata, languages, recent commits, contributors, recursive file
  tree, and evidence-only project indicators;
- in-memory TTL caching with ETag/304 revalidation, in-flight deduplication,
  bounded entries, and complete-only snapshot caching;
- rate-limit detection, bounded retries, request timeouts, response-size limits,
  and typed errors;
- an API with a 16 KiB body limit, safe error envelopes, and no stack traces;
- a CLI with human-readable output, `--json`, `--output <path>`, and `--force`
  overwrite protection;
- 146 offline tests and a clean strict TypeScript check.

Live ingestion was actually tested against `colinhacks/zod` through both the CLI
and the HTTP API. Both returned complete normalized snapshots (with expected
configuration-bound truncation warnings for commits and contributors). No
secrets were used, and no commit or push was performed.

`bun run check` passes:

```text
$ tsc --noEmit
$ bun test
146 pass
0 fail
468 expect() calls
Ran 146 tests across 10 files.
```

---

## 2. Implemented features

### 2.1 GitHub REST client

Location: `packages/github/src/http.ts`

- Native `fetch`, injectable for offline tests.
- API version header `X-GitHub-Api-Version: 2022-11-28`.
- Accept header `application/vnd.github+json`.
- User agent `RepoPulse/0.2.0 (+https://github.com/berlin2100/RepoPulse)`.
- Optional server-side `Authorization: Bearer <token>`.
- Configurable timeout, retry count, retry backoff, maximum response size,
  concurrency, cache TTL, and cache entry limit.
- Typed handling for 401, 403, 404, 422, 429, 5xx, invalid JSON, empty bodies,
  oversized responses, network failures, and timeouts.
- Rate-limit handling using `x-ratelimit-remaining`, `x-ratelimit-reset`, and
  `Retry-After`.
- Bounded retries for network errors and 5xx responses; timeouts are not
  retried.
- Pagination with `per_page`/`page`; the `Link` header is used only to detect
  that more data exists, never followed as an arbitrary URL.
- Conditional requests with `ETag` / `If-None-Match` and `304 Not Modified`.
- In-flight request deduplication and bounded concurrency.
- Response payloads capped at 5 MiB (declared and actual bytes).
- API paths restricted to the configured origin; traversal, query strings, and
  fragments are rejected.
- `GITHUB_API_BASE_URL` restricted to exactly `https://api.github.com` in this
  phase.

### 2.2 Repository input validation

Location: `packages/github/src/ref.ts`

Accepted:

- `owner/repository`
- `https://github.com/owner/repository`
- One trailing slash on either form
- Host casing normalization

Rejected with typed error codes:

- non-strings, empty input, missing names, extra path segments;
- invalid owners (length, characters, leading/trailing/double hyphens);
- invalid repository names (spaces, `.`, `..`, `.git`, over-length);
- `http://`, non-GitHub hosts, credentials, ports, query strings, fragments;
- filesystem paths, backslashes, NUL bytes, encoded path separators.

### 2.3 Collection and normalization

| Module | File | Output |
| --- | --- | --- |
| Repository metadata | `packages/github/src/repository.ts` | `RepositoryDTO` |
| Languages | `packages/github/src/languages.ts` | `LanguageStatsDTO` |
| Recent commits | `packages/github/src/commits.ts` | `CommitDTO[]` |
| Contributors | `packages/github/src/contributors.ts` | `ContributorDTO[]` |
| File tree | `packages/github/src/tree.ts` | `FileTreeDTO` |
| Indicators | `packages/github/src/indicators.ts` | `ProjectIndicatorsDTO` |
| Orchestration | `packages/github/src/snapshot.ts` | `RepositorySnapshotDTO` |
| Environment factory | `packages/github/src/factory.ts` | Configured ingestion service |

Behavior:

- Repository identity fields (`id`, `name`, `full_name`, `html_url`) are
  required; missing identity fails the snapshot.
- Optional collection failures become `collectionWarnings` with empty fallbacks.
- Commit/contributor truncation and tree truncation are reported.
- Malformed optional entries are skipped rather than fabricated.
- Dates are normalized to ISO 8601 or `null`; no invalid dates are invented.
- No file contents or avatar images are downloaded.
- Indicators are evidence only, not quality judgments.

### 2.4 Shared data contract

Location: `packages/shared/src/dto.ts`

- `RepositorySnapshotDTO`
- `RepositoryDTO`, `RepositoryLicenseDTO`
- `LanguageDTO`, `LanguageStatsDTO`
- `CommitActorDTO`, `CommitDTO`
- `ContributorDTO`
- `FileTreeDTO`, `FileTreeEntryDTO`, `FileTreeEntryType`
- `NameEvidenceDTO`, `ProjectIndicatorsDTO`
- `CollectionWarningDTO`, `SnapshotSourceDTO`
- `SNAPSHOT_SCHEMA_VERSION = "1.0"`

Also added:

- `parseBoundedInt` for safe environment configuration.
- `redactSecrets` for literal token removal from logs/errors.
- Existing `parsePort` preserved.

### 2.5 API

Location: `apps/server/src/app.ts`

- `GET /health` — name, version `0.2.0`, phase `1`, status `ok`.
- `POST /api/analyze` — validates `{"repository": "..."}` and returns the
  snapshot.
- 16 KiB request body limit with streaming enforcement.
- `405` for non-POST `/api/analyze` with `Allow: POST`.
- Structured flat error envelope: `{ error, message, details? }`.
- Safe status mapping for 404, 422, 429, 502, 504, and unexpected 500 errors.
- No stack traces or internal messages in responses.
- Injectable service for route tests.
- `Cache-Control: no-store` on responses.

### 2.6 CLI

Location: `apps/cli/src/cli.ts`

- `analyze <owner/repository>`
- `analyze <https://github.com/owner/repository>`
- `--json`
- `--output <path>` / `--output=<path>`
- `--force`
- Human summary with repository, description, URL, stars, forks, open issues,
  main language, commit count, contributor count, tree count, and warnings.
- Exit code `0` on success; `1` for validation, analysis, or filesystem errors.
- Existing output files are refused unless `--force`.
- Writes use `wx` by default and `w` only with `--force`.
- Handles `EEXIST`, `EISDIR`, `ENOENT`, and other write errors safely.
- Rejects NUL bytes in output paths.
- Redacts the token from failure messages.

### 2.7 Documentation

- Updated `README.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `CHANGELOG.md`,
  `CONTRIBUTING.md`, and `docs/environment.md`.
- Created `docs/github-api.md` and `docs/data-model.md`.
- Corrected every `berlin21002` occurrence to `berlin2100`.

---

## 3. Architecture changes

### Before (Phase 0)

- Scaffolding only: health endpoint, help/version CLI, shared constants, web
  placeholder.
- `packages/github` was a status marker.
- No DTO contract, ingestion, caching, or analysis route.

### After (Phase 1)

```text
apps/server ──▶ packages/github ──▶ packages/shared
apps/cli    ──▶ packages/github ──▶ packages/shared
```

- `packages/shared` owns the public DTO contract, configuration helpers, and
  redaction.
- `packages/github` owns the HTTP client, cache, collectors, normalization,
  indicators, orchestration, and environment factory.
- `apps/server` and `apps/cli` compose the ingestion package; presentation
  remains outside the domain package.
- `packages/core` and `packages/scoring` remain Phase 2 placeholders.

Key design decisions:

1. **Warnings instead of silent gaps.** Optional collection failures are
   visible in the snapshot and prevent it from being cached as complete.
2. **No arbitrary fetching.** Only fixed GitHub API paths are constructed; the
   base URL is restricted to `https://api.github.com`.
3. **Two cache layers.** Per-URL HTTP caching plus a snapshot cache that only
   stores complete results.
4. **Testability by injection.** `fetch`, clock, sleep, analyzer, and file
   writer are injectable, keeping the suite offline and deterministic.
5. **No new runtime dependencies.** Native web APIs and Bun built-ins are used.

---

## 4. Files created and modified

### Created

**Shared and ingestion source**

- `packages/shared/src/dto.ts`
- `packages/shared/src/redact.ts`
- `packages/github/src/errors.ts`
- `packages/github/src/ref.ts`
- `packages/github/src/http.ts`
- `packages/github/src/normalize-utils.ts`
- `packages/github/src/repository.ts`
- `packages/github/src/languages.ts`
- `packages/github/src/commits.ts`
- `packages/github/src/contributors.ts`
- `packages/github/src/tree.ts`
- `packages/github/src/indicators.ts`
- `packages/github/src/snapshot.ts`
- `packages/github/src/factory.ts`

**Tests and fixtures**

- `tests/helpers/github.ts`
- `tests/github-ref.test.ts`
- `tests/github-client.test.ts`
- `tests/github-normalize.test.ts`
- `tests/github-ingestion.test.ts`
- `tests/server-analyze.test.ts`
- `tests/cli-analyze.test.ts`
- `tests/fixtures/github/repository.json`
- `tests/fixtures/github/languages.json`
- `tests/fixtures/github/commits.json`
- `tests/fixtures/github/contributors.json`
- `tests/fixtures/github/tree.json`

**Documentation**

- `docs/github-api.md`
- `docs/data-model.md`

### Modified

**Source**

- `packages/shared/src/env.ts`
- `packages/shared/src/index.ts`
- `packages/github/src/index.ts`
- `packages/core/src/index.ts`
- `packages/scoring/src/index.ts`
- `apps/server/src/app.ts`
- `apps/server/src/index.ts`
- `apps/cli/src/cli.ts`
- `apps/cli/src/index.ts`
- `apps/web/src/main.ts`
- `apps/web/src/dev.ts`
- `apps/web/index.html`

**Configuration and metadata**

- `package.json`
- `apps/cli/package.json`
- `apps/server/package.json`
- `apps/web/package.json`
- `packages/core/package.json`
- `packages/github/package.json`
- `packages/scoring/package.json`
- `packages/shared/package.json`
- `.env.example`
- `LICENSE`
- `bun.lock`

**Documentation and tests**

- `README.md`
- `ARCHITECTURE.md`
- `ROADMAP.md`
- `CHANGELOG.md`
- `CONTRIBUTING.md`
- `docs/environment.md`
- `tests/shared.test.ts`
- `tests/packages.test.ts`
- `tests/server.test.ts`
- `tests/cli.test.ts`
- `tests/fixtures/README.md`

No files were deleted.

---

## 5. Dependency changes

- **New runtime dependencies:** none.
- **New production dependencies in workspace packages:** none beyond existing
  workspace links.
- **Dev dependencies (unchanged):** `typescript@5.9.3`, `@types/bun@1.4.5`.
- `apps/server` and `apps/cli` now depend on the existing workspace package
  `@repopulse/github`.
- `bun install` reported no changes beyond refreshing `bun.lock`.
- No browser automation, Redis, HTTP client library, schema library, or other
  heavy dependency was added.

Dependency tree:

```text
RepoPulse (12 installed)
├── @repopulse/cli
├── @repopulse/core
├── @repopulse/github
├── @repopulse/scoring
├── @repopulse/server
├── @repopulse/shared
├── @repopulse/web
├── @types/bun@1.4.5
└── typescript@5.9.3
```

---

## 6. API endpoint examples

### Health

```bash
curl http://localhost:8787/health
```

```json
{"name":"RepoPulse","version":"0.2.0","phase":1,"status":"ok"}
```

### Analyze

```bash
curl -X POST http://localhost:8787/api/analyze \
  -H 'content-type: application/json' \
  -d '{"repository":"colinhacks/zod"}'
```

```bash
curl -X POST http://localhost:8787/api/analyze \
  -H 'content-type: application/json' \
  -d '{"repository":"https://github.com/colinhacks/zod"}'
```

Success: `200` with a `RepositorySnapshotDTO` (see `docs/data-model.md`).

### Validation error

```json
{
  "error": "invalid_repository",
  "message": "Repository must use the owner/name form.",
  "details": { "reason": "missing_name" }
}
```

### Status codes verified

| Status | Case |
| --- | --- |
| `200` | Health and successful analysis |
| `400` | Invalid JSON / invalid repository / missing `repository` |
| `404` | Unknown route or repository not found |
| `405` | `GET /api/analyze` with `Allow: POST` |
| `413` | Body larger than 16 KiB |
| `429` | GitHub rate limit (forwarded `Retry-After` when known) |
| `502` | Auth, network, forbidden, invalid upstream response |
| `504` | GitHub timeout |
| `500` | Unexpected error with safe generic message |

### Runtime smoke result

- `GET /health` → `200`, version `0.2.0`, phase `1`.
- `POST /api/analyze` with invalid JSON → `400 invalid_json`.
- `POST /api/analyze` with an unknown repository → `404 repository_not_found`.
- `GET /api/analyze` → `405 method_not_allowed`, `Allow: POST`.
- Live `POST /api/analyze` for `colinhacks/zod` → `200`, 229,437 bytes in
  ~3.05 s.

---

## 7. CLI command examples

```bash
bun run cli -- version
bun run cli -- analyze colinhacks/zod
bun run cli -- analyze https://github.com/colinhacks/zod
bun run cli -- analyze colinhacks/zod --json
bun run cli -- analyze colinhacks/zod --output report.json
bun run cli -- analyze colinhacks/zod --output report.json --force
```

Live human output excerpt:

```text
Repository: colinhacks/zod
Stars: 44671 | Forks: 2428 | Open issues: 144
Main language: TypeScript
Commits collected: 30
Contributors collected: 30
File tree entries: 832
Warnings (2):
- commits_truncated: Additional commits exist beyond the configured collection limit.
- contributors_truncated: Additional contributors exist beyond the configured collection limit.
Snapshot schema: 1.0
```

Verified behavior:

- `version` → `RepoPulse 0.2.0`, exit `0`.
- Invalid repository → exit `1`, typed `missing_name` message.
- JSON file write → 290,016-byte snapshot, exit `0`.
- Second write without `--force` → exit `1`, refuses to overwrite.
- `--json` emits only valid parseable JSON.
- Secrets are redacted from failure output.

---

## 8. Test results and counts

Command: `bun test`

```text
146 pass
0 fail
468 expect() calls
Ran 146 tests across 10 files.
```

Phase 0 had 13 tests; Phase 1 adds 133 tests.

| Test file | Tests |
| --- | ---: |
| `tests/github-client.test.ts` | 33 |
| `tests/github-normalize.test.ts` | 25 |
| `tests/github-ref.test.ts` | 21 |
| `tests/cli-analyze.test.ts` | 18 |
| `tests/github-ingestion.test.ts` | 16 |
| `tests/server-analyze.test.ts` | 13 |
| `tests/shared.test.ts` | 11 |
| `tests/cli.test.ts` | 4 |
| `tests/packages.test.ts` | 3 |
| `tests/server.test.ts` | 2 |
| **Total** | **146** |

Required coverage present:

- input parsing and URL validation;
- repository metadata normalization, missing/null fields;
- language normalization;
- commit and contributor normalization;
- pagination, rate-limit handling, retries;
- ETag and 304;
- network timeout;
- 404 handling;
- invalid JSON responses;
- tree truncation;
- server request validation and safe error mapping;
- CLI JSON output and file overwrite behavior;
- secret redaction;
- cache behavior and in-flight deduplication;
- response-size limits;
- concurrency limiting;
- unsafe path and base-URL rejection.

All tests are offline and use injected `fetch`, fixtures, or controlled clocks.

---

## 9. Typecheck results

Command: `bun run typecheck` (`tsc --noEmit`)

```text
$ tsc --noEmit
```

Result: **no errors**.

The project keeps strict settings, including `strict`,
`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noUnusedLocals`,
`noUnusedParameters`, `verbatimModuleSyntax`, and `isolatedModules`.

Full acceptance command `bun run check` passes typecheck and tests.

---

## 10. Live GitHub integration verification

Network access was available. A real public repository was analyzed without a
token, using the default unauthenticated API path.

**Repository:** `colinhacks/zod`
**Method:** `bun run cli -- analyze colinhacks/zod` and
`POST http://127.0.0.1:8899/api/analyze`

| Observation | CLI | API |
| --- | --- | --- |
| HTTP/exit result | exit `0` | `200` |
| Full name | `colinhacks/zod` | `colinhacks/zod` |
| Stars | 44,671 | 44,671 |
| Forks | 2,428 | 2,428 |
| Open issues | 144 | 144 |
| Main language | TypeScript | TypeScript |
| Commits collected | 30 | 30 |
| Contributors collected | 30 | 30 |
| File tree entries | 832 | 832 |
| JSON response size | 290,016-byte file | 229,437 bytes |
| Duration | completed successfully | ~3.05 s |
| Warnings | `commits_truncated`, `contributors_truncated` | same |

The two warnings are expected: the configured limits are 30 commits and 30
contributors, while the repository has more. The snapshot still contains 832
tree entries and valid normalized metadata.

Additional live checks:

- `curl https://api.github.com/rate_limit` → `200` in ~0.84 s.
- API health smoke test → `200`.
- API invalid JSON → `400`.
- API unknown repository → `404`.
- API non-POST analyze → `405` with `Allow: POST`.

No live rate-limit exhaustion was triggered, to avoid consuming the
unauthenticated quota; rate-limit and retry behavior is covered by mocked tests.

No live integration failure occurred. The implementation was not protected by
fixtures during the live run; it contacted GitHub directly.

---

## 11. Security audit

| Check | Result |
| --- | --- |
| Token location | Read only in server/CLI process environment |
| Browser exposure | No `GITHUB_TOKEN` usage in `apps/web` |
| Token in reports/snapshots | Not present |
| Token in error messages | Redacted; covered by tests |
| Hardcoded real tokens | None found (`ghp_` / `github_pat_` scan clean) |
| `.env` files | Only `.env.example`; ignored by `.gitignore` |
| Arbitrary URL fetching | Prevented; fixed API paths and base URL only |
| SSRF / cross-origin | Base URL restricted to `https://api.github.com`; path builder rejects traversal and cross-origin |
| Request body limit | 16 KiB |
| Upstream response limit | 5 MiB |
| Stack traces | Not returned by the API |
| Internal error leakage | Unexpected errors map to generic `500 internal_error` |
| Path traversal in CLI output | Path is resolved; NUL bytes rejected; `wx` protects existing files |
| Secret redaction | Tested for network and CLI failures |
| Git safety | No commit, push, or remote configured |
| Stale owner | No `berlin21002` references remain |
| Private credentials | No live token was configured or used |

The live verification used unauthenticated GitHub access, so no credential was
exercised outside mocked tests.

---

## 12. Known limitations

1. **Public repositories only.** No OAuth, GitHub App, or private repository
   access.
2. **Bounded collection.** Commits and contributors are capped by configuration;
   truncation is reported.
3. **Tree truncation.** GitHub may truncate recursive trees for very large
   repositories; the local entry cap may also apply. Both are reported.
4. **Process-local cache.** The in-memory cache is not shared across processes
   and is lost on restart. No Redis/SQLite persistence was added.
5. **No scoring.** Metrics and scores are intentionally not implemented in this
   phase.
6. **No dashboard.** The web shell is still a preview and does not consume the
   API.
7. **No PWA/offline mode.** Service worker and installability remain future
   work.
8. **GitHub REST only.** No GraphQL usage.
9. **Unauthenticated quota.** Without a token, live analysis is subject to
   GitHub's public rate limit.
10. **Fixed API base URL.** `GITHUB_API_BASE_URL` may only be
    `https://api.github.com` in Phase 1.
11. **No arbitrary content download.** File contents and avatars are not fetched,
    by design.
12. **No live rate-limit exhaustion test.** Mocked tests cover it; triggering it
    live would waste quota.

---

## 13. Remaining bugs

No known functional bugs remain in the Phase 1 scope.

Notes that are expected behavior, not defects:

- `commits_truncated` and `contributors_truncated` appear for repositories with
  more than the configured limits.
- `tree_truncated` appears only when GitHub truncates a very large tree.
- Snapshots with warnings are intentionally not cached as complete.
- Arguments beginning with `-` are treated as CLI options, so an invalid
  repository identifier that begins with a hyphen must be rejected as an option;
  valid GitHub owners cannot begin with a hyphen anyway.

No failing test, type error, or live-ingestion failure was observed.

---

## 14. Storage usage

Measured on 2026-12-09 after implementation and verification:

| Metric | Value |
| --- | --- |
| Free space on `/data` | ≈1.4 GB |
| Filesystem usage | 98% used (50 GB total) |
| Project directory | ≈43 MB |
| `node_modules` | ≈42 MB |
| New runtime dependencies | 0 |
| Live JSON snapshots (temp) | ≈0.5 MB total |

The project remains within the Phase 0 storage constraint. No large packages,
browsers, caches, or build artifacts were added.

---

## 15. Phase 2 recommendations

1. **Implement deterministic metrics in `packages/core`.** Start with activity,
   maintenance, community, documentation, and popularity signals derived only
   from the Phase 1 snapshot.
2. **Add a versioned scoring model in `packages/scoring`.** Document weights,
   thresholds, normalization, and confidence notes; require factor breakdowns.
3. **Use golden-file tests.** Verify identical snapshots produce identical
   metrics and scores, including boundary and sparse-data cases.
4. **Extend the API for scores.** Return score plus factors and confidence;
   preserve the existing safe error envelope and request limits.
5. **Connect the web shell to the API.** Build repository search and a
   factor-breakdown view without moving domain logic into the browser.
6. **Consider optional persistence.** If cross-process caching is needed, prefer
   Bun's built-in SQLite over an external service, and keep authorization
   failures uncached.
7. **Harden rate-limit behavior.** Add quota-aware scheduling or backoff queues
   only if real usage shows contention; keep the existing bounded waits.
8. **Add a controlled live-integration test lane.** Keep `bun run check` offline,
   but provide an opt-in script for authenticated live smoke tests.
9. **Review the GitHub API version periodically.** The pinned `2022-11-28`
   contract must be re-verified before changing it.
10. **Plan PWA/offline work after scoring.** Cache snapshots, not credentials,
    and keep the token strictly server-side.

---

## Acceptance criteria summary

| Criterion | Status |
| --- | --- |
| Real public GitHub repository ingestion works | ✅ Verified live |
| All data modules return normalized DTOs | ✅ Implemented and tested |
| API endpoint works | ✅ Health + analyze verified |
| CLI analysis works | ✅ Human + JSON + file output verified |
| JSON export works | ✅ Written and parsed |
| Error handling is tested | ✅ Mocked suites + runtime smoke |
| Mocked tests run offline | ✅ 146 tests, no network |
| Strict TypeScript checking passes | ✅ `tsc --noEmit` clean |
| Existing Phase 0 tests remain successful | ✅ Updated for async/API changes; all pass |
| No secret leaks detected | ✅ Audit clean |
| No unnecessary heavy dependencies added | ✅ No runtime dependencies added |
| `bun run check` passes | ✅ Yes |
| No commit or push performed | ✅ Yes |

---

*End of report.*
