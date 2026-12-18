# Dependency Intelligence (Phase 5.6.1)

This document describes the implemented Dependency Intelligence feature in
RepoPulse. It covers bounded, declarative dependency-manifest evidence exposed
by `POST /api/dependencies` and the `repopulse dependencies` CLI command.

Dependency Intelligence is a separate evidence surface. It does **not** change
the repository snapshot or health scoring model, does not participate in
comparison, risks, recommendations, snapshot persistence, score history, or
historical trends, and is presented separately in the web dashboard as a
declarative manifest-evidence section.

## Current status

- **Implementation state:** implemented as Phase 5.6.1 (release version `0.6.0`);
  covered by offline tests for the parsers, collection pipeline, API, CLI, and
  dashboard section.
- **Schema version:** `1.0` (`DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION` in
  `packages/shared`).
- **Runtime metadata:** `PROJECT_VERSION = "0.6.0"` and `CURRENT_PHASE = 5`;
  `/health` reports version `0.6.0` and phase `5`. See
  [Version and phase metadata](#version-and-phase-metadata).
- **Entry points:** `POST /api/dependencies` and
  `repopulse dependencies <owner/repository>`. The default CLI command is an
  HTTP client of that API endpoint and requires the API server.

## Package boundaries and composition (C1)

`packages/dependencies` is a bounded parser and collection package. Its actual
workspace dependencies are:

- `@repopulse/github`
- `@repopulse/shared`

It uses `fetchGitBlobText` and its result types from `@repopulse/github`
inside the `createGitHubBlobTextFetcher` adapter. Parser and collection logic
itself performs no network, filesystem, environment, or DOM access; the
collection pipeline receives an injected blob-text fetcher.

`apps/server` composes the production service (`GitHubDependencyService`): it
reads repository metadata, fetches the recursive tree using the existing
GitHub client, adapts `fetchGitBlobText` for manifest retrieval, and calls
`collectDependencyManifests`. Repository metadata and tree failures propagate
to the API error envelope rather than being presented as a successful empty
inventory. A repository without a default branch produces an `unavailable`
inventory with no entries.

`apps/cli` does not depend on `@repopulse/dependencies`; its default
`dependencies` command uses the HTTP API (C3 below).

This documents the current package boundaries as an implementation decision; it
does not restructure packages or claim that every original design intention was
fulfilled.

## Supported manifests and formats

The collector discovers only these four exact manifest basenames (case-insensitive
final path segment) and uses these canonical parser format IDs:

| Manifest basename | Format ID | Ecosystem | Supported groups / syntax |
| --- | --- | --- | --- |
| `package.json` | `package-json` | `nodejs` | `dependencies` → `runtime`; `devDependencies` → `development`; `peerDependencies` → `peer`; `optionalDependencies` → `optional`. Only string constraints in those groups. |
| `composer.json` | `composer-json` | `php` | `require` → `runtime`; `require-dev` → `development`. Only string constraints in those groups. |
| `go.mod` | `go-mod` | `go` | Single-line `require module version`, parenthesized `require (...)` blocks, whitespace/comments, and the exact trailing `// indirect` marker (`indirect` group; otherwise `runtime`). Other standard directives are ignored. |
| `requirements.txt` | `requirements-txt` | `python` | Conservative single-line forms: plain `package`, `package[extras]`, and optional simple specifiers using `~=`, `==`, `!=`, `<=`, `>=`, `<`, or `>` with comma-separated combinations. All declarations use `runtime`. |

Files such as `package.json.bak`, `notpackage.json`, or
`requirements-dev.txt` are not manifests. Matching uses the final path segment
only. Paths containing excluded complete directory segments (case-insensitive:
`node_modules`, `.git`, `vendor`, `third_party`, `bower_components`, `.venv`,
`venv`, `__pycache__`, `.tox`, `dist`, `build`, `out`, `target`, `.next`,
`.nuxt`, `.cache`) are ignored.

Discovery also requires a safe repository-relative path (at most 1,024
characters, no backslashes, absolute/drive paths, empty or `.`/`..` segments,
or control characters), tree entry type `blob`, and a 40-character lowercase
hexadecimal Git blob SHA. Duplicate paths are collapsed deterministically with a
diagnostic (`duplicate_manifest_path` or `conflicting_manifest_entry`).

### Parser scope and unsupported syntax

- `package.json` ignores scripts, workspaces, overrides, resolutions, bundled
  dependencies, package-manager metadata, and lockfiles. Lockfile resolution is
  never inferred.
- `composer.json` ignores repositories, scripts, autoload, conflict, replace,
  provide, platform configuration, and non-string constraints.
- `go.mod` ignores directives such as `go`, `toolchain`, `replace`, `exclude`,
  `retract`, and `tool`; their blocks are not followed or resolved. Version
  tokens remain raw declared constraints.
- `requirements.txt` reports unsupported forms as bounded diagnostics and never
  follows or executes them: includes (`-r`, constraints `-c`), editables, VCS
  and direct URLs, local paths, environment markers, hashes, line continuations,
  inline options, and other unsupported syntax.

### Declarative groups and constraints

Groups are limited to the shared fixed vocabulary `runtime`, `development`,
`peer`, `optional`, and `indirect`. They are never inferred from package names.
A declaration's `constraint` is the sanitized raw declared constraint or `null`
when no constraint is specified. It is **never** an installed or resolved
version. Duplicate/conflicting declarations produce diagnostics; declarations
are ordered by group order, then name and manifest path (and constraint as a
tie-breaker).

### Schema-supported statuses versus statuses currently emitted (C2)

Only the four supported basenames are discovered. There are no parsers or
discovery records for other manifest types, including other manifests that the
path-only `structure.packageRoots` observation may recognize.

The DTO contract supports seven manifest analysis statuses, but the current
collector emits only six:

| Manifest status | Contract meaning | Emitted by current collector? |
| --- | --- | --- |
| `parsed` | Supported format interpreted without diagnostics/issues. | Yes |
| `partial` | Some evidence observed, but diagnostics, unsupported syntax, malformed entries, or a limit prevented a complete parse; declarations may still be present. | Yes |
| `unsupported` | Path detected but no parser available; declarations are not guessed. | **No** — retained in the shared schema/validators for contract compatibility, but the current collector only discovers formats for which parsers exist. |
| `unavailable` | Content retrieval could not be completed. | Yes |
| `too_large` | Content or parser input exceeds a configured safety limit. | Yes |
| `invalid` | Fetched content is binary/not UTF-8, structurally invalid, or failed parsing. | Yes |
| `not_analyzed` | Supported manifest intentionally not fetched due to a documented request/collection bound or prior rate-limit stop. | Yes |

Consequently, the current summary field `unsupportedManifests` is `0` when tree
entries are available (and `null` when inventory is unavailable); it is kept in
the contract. Other recognized ecosystem manifests do **not** produce
`unsupported` records. Changing discovery or the DTO contract is intentionally
out of scope for this reconciliation.

## Inventory, null, lower-bound, and truncation semantics

`DependencyIntelligenceDTO` contains:

- `schemaVersion`: `"1.0"`.
- `generatedAt`: ISO 8601 timestamp.
- `repository`: repository record identity (`id`, `name`, `fullName`,
  `htmlUrl`).
- `inventory`: manifest path inventory and tree-completeness metadata.
- `manifests`: discovered manifest records (supported manifests only).
- `summary`: counts by manifest status plus `observedDeclarations`.
- `warnings`: bounded collection/retrieval/parse warnings.
- `limitations`: baseline limitation statements plus contextual limitations.

### Inventory statuses

| Inventory status | Meaning |
| --- | --- |
| `present` | At least one supported manifest was discovered in the available tree. |
| `missing` | A reliable collected tree contained no supported manifests. This does **not** prove the repository has no dependencies. |
| `unavailable` | Tree entries were not reliably available (for example empty entries, including a repository without a default branch); inventory numeric facts are `null`. |

Inventory fields:

- `treeTruncated`: boolean; `treeTruncatedReason` is `"github"`,
  `"entry_limit"`, or `null`.
- `isLowerBound`: `true` when the tree was truncated or the discovered-manifest
  record cap was reached; observed counts are then lower bounds.
- `manifestCount` and `packageRootCount`: counts of discovered supported
  manifest records and distinct package roots (repository root is `""`).
  Multiple manifests in one directory count as one package root.
- `ecosystems[]`: per-ecosystem distinct package-root counts in fixed ecosystem
  order, omitting ecosystems with no supported manifests.

**Null policy:** when inventory is `unavailable`, `packageRootCount`,
`manifestCount`, and all summary count fields are `null`, never fabricated
zeros; `markdown`-level output displays them as `N/A`, and explanations state
that absence/unavailability is not proof of no dependencies. `manifests`,
`warnings`, and `limitations` remain separate evidence surfaces. When inventory
is available, summary count fields are numbers.

`isLowerBound` is also true when tree discovery hits the retained manifest
record cap (`DEPENDENCY_COLLECTION_MAX_DISCOVERED_MANIFESTS = 1,000`) or when
the tree itself is truncated. A truncated tree means some manifests may be
missing; warnings and limitations state that explicit lower-bound condition.

### Truncation and skip behavior

| Condition | DTO behavior |
| --- | --- |
| GitHub tree truncated or local tree entry limit reached | `inventory.treeTruncated = true`, reason `github` or `entry_limit`, `isLowerBound = true`; warning `tree_truncated`; limitation added. |
| More than 1,000 discovered manifest records | First 1,000 in codepoint path order retained; `isLowerBound = true`; no extra manifest records; diagnostic `manifest_dto_limit_reached` and discovery-truncation limitation. |
| More than 20 supported manifests discovered | First 20 by codepoint path order selected for retrieval; remaining discovered manifests are retained as `not_analyzed` with `statusReason = "manifest_limit_reached"`; warning `manifest_limit_reached` and limitation. |
| Manifest tree-reported size exceeds 256 KiB | Manifest recorded as `too_large`, `statusReason = "manifest_too_large"`, warnings `manifest_too_large`; no content request. |
| Combined decoded manifest byte budget (2 MiB) exhausted or insufficient for next manifest | Remaining/affected manifests are `not_analyzed` with `statusReason = "total_byte_budget_exhausted"`; budget warning and limitation. |
| GitHub rate limit stops retrieval | Current manifest is `unavailable` (`rate_limited`); subsequent manifests are `not_analyzed` (`rate_limited`); rate-limit warning and limitation. |
| Total emitted declaration cap (5,000) reached | Excess declarations are trimmed; affected manifest gets diagnostic `total_declaration_limit_reached`, becomes/remains `partial` (with `statusReason` `total_declaration_limit_reached` when it was `parsed`), and a collection warning is added. `observedDeclarations` reflects retained declarations only. |
| Per-manifest parser declaration/diagnostic/name/constraint limits | Parser records bounded declarations/diagnostics and returns `partial` when bounded issues occurred; a truncated constraint is transparently truncated with a `constraint_truncated` diagnostic; names/constraints exceeding bounds are skipped or truncated with diagnostics. |
| Invalid blob content/response/encoding | Status mapped to `invalid`, `unavailable`, or `too_large`, with a safe bounded diagnostic; no raw content is returned. |

`warnings` are sorted deterministically (manifest path with `null` first, then
code and message), deduplicated, and capped at 100
(`DEPENDENCY_MAX_WARNINGS`); exceeding the cap replaces the last retained slot
with `warning_limit_reached`. Manifest diagnostics are similarly sorted and
capped per manifest, with collection adding `total_declaration_limit_reached`
only if needed. `limitations` contains the three fixed baseline statements plus
contextual statements for unavailable/truncated/limited collection and is
capped at 32 (`DEPENDENCY_MAX_LIMITATIONS`).

`observedDeclarations` counts only declarations actually retained in the DTO;
it never represents installed package state.

## Limits

All parser and collection limits are fixed implementation constants; no
environment overrides are defined for them. The existing GitHub tree entry
limit is configured separately by `GITHUB_MAX_TREE_ENTRIES` (default `5,000`,
bounded `100`–`20,000` in the server factory) and affects discovery truncation.

### Parser limits

| Limit | Value | Notes |
| --- | --- | --- |
| Maximum input size | 256 KiB (`262,144` UTF-8 bytes) | Enforced by parsers and collection/blob retrieval. |
| Maximum logical lines | 10,000 | Line-oriented manifests. |
| Maximum line length | 2,048 UTF-16 code units | Line-oriented manifests. |
| Maximum Go tokens | 20,000 | Whitespace-delimited tokens scanned by the Go parser. |
| Maximum declarations per manifest | 2,000 | Per-manifest parser bound. |
| Maximum diagnostics per manifest | 50 | Parser and collection bounds. |
| Maximum name length | 256 characters | Longer/empty names skipped with diagnostic. |
| Maximum constraint length | 512 characters | Longer constraints truncated with diagnostic. |

### Collection and DTO limits

| Limit | Value | Notes |
| --- | --- | --- |
| Discovered manifest records retained | 1,000 (`DEPENDENCY_MAX_MANIFESTS`) | Absolute DTO array bound. |
| Manifests fetched per run | 20 | Deterministic codepoint path selection; rest `not_analyzed`. |
| Per-manifest decoded bytes | 256 KiB | Enforced before/during blob retrieval and parsing. |
| Combined decoded manifest bytes | 2 MiB | Per analysis. |
| Total emitted declarations | 5,000 | Across all manifests in one analysis. |
| Warnings | 100 | Deduplicated/sorted/capped. |
| Limitations | 32 | Baseline plus contextual. |
| Path / package-root length | 1,024 characters | Discovery/validation bounds. |
| Status reason length | 128 characters | Truncated when stored. |
| Diagnostic code / message length | 64 / 512 characters | Truncated when stored. |
| Limitation entry length | 1,000 characters | Truncated when stored. |

## GitHub Git Blobs retrieval

Dependency Intelligence uses GitHub's Git Blobs API through the existing secure
GitHub client path:

```text
GET https://api.github.com/repos/{owner}/{repo}/git/blobs/{blob_sha}
```

- Only blob SHAs discovered from the already collected recursive tree are
  requested. Requested owner/repository segments and blob SHAs are validated
  (`^[0-9a-f]{40}$`), and paths use fixed API routes.
- Blob requests use `cache: false`; raw blob content is not stored in the
  generic GitHub client cache, logged, or echoed in failure messages.
- Before a request, a tree-reported `expectedSizeBytes` above the allowed
  request limit returns `too_large` without making the request.
- Responses must be JSON objects with `encoding: "base64"`, string `content`,
  optional valid non-negative `size`, and optional matching `sha`. Content is
  decoded with a strict standard-base64 decoder (standard alphabet, terminal
  padding, CR/LF line breaks allowed; malformed padding/length/trailing bits
  rejected) with decoded-size enforcement before allocation.
- Metadata size/SHA consistency is checked; NUL bytes are rejected; decoded
  bytes must be valid UTF-8 (`TextDecoder` fatal mode).
- Failure reasons are typed and safe: `too_large`, `invalid_response`,
  `invalid_encoding`, `invalid_base64`, `sha_mismatch`, `size_mismatch`, and
  `invalid_content`. HTTP/network/timeout/rate-limit errors from the GitHub
  client propagate with their existing typed errors and safe mapping.
- Per-manifest retrieval is sequential and bounded by the collection limits
  above. Individual blob/parse failures are recorded per manifest and never
  silently become empty successful manifests.

## Security boundaries and redaction

- **Server-side credentials:** `GITHUB_TOKEN` is read only by server/CLI
  processes for existing GitHub operations; the browser never receives it. In
  the default `dependencies` CLI transport, the API server performs GitHub
  access, not the CLI process.
- **Fixed endpoints and no arbitrary fetches:** only fixed GitHub API routes
  on `https://api.github.com` are used. Manifest-provided URLs, VCS references,
  includes, constraints, and package names are never fetched, followed, or
  executed. Parsers perform bounded string/JSON scanning without `eval`.
- **Credential-bearing values omitted:** dependency names/constraints and
  requirements lines are checked for credential-bearing URI-like values
  (authority userinfo such as `user:token@host`, or sensitive query parameter
  names). Matching entries are omitted with a
  `credential_uri_omitted` diagnostic and the value is not echoed. The check
  runs on both raw and sanitized/truncated values so truncation or control
  character removal cannot hide a credential.
- **Sanitization and bounded diagnostics:** control characters are stripped
  from names/constraints (with a `control_characters_sanitized` diagnostic) and
  values are bounded/truncated as documented. Diagnostics and warnings contain
  stable codes, fixed safe messages, line numbers where applicable, and bounded
  manifest paths—not raw manifest content, tokens, or authorization data.
- **No raw content in responses:** the DTO contains only bounded metadata,
  sanitized declarations, diagnostics, warnings, and limitations; it never
  returns fetched blob text.
- **Client error redaction:** the GitHub client redacts the configured token
  from safe network error messages; API errors use the standard structured safe
  envelope without stack traces or internal details that could leak secrets.
- **History separation:** Dependency Intelligence performs no
  database/history writes; no Dependency Intelligence data is persisted by
  `/api/score`, comparison, or history storage. The dashboard consumes the DTO
  on request and does not cache or persist it.

## API: `POST /api/dependencies`

The server exposes one Dependency Intelligence route. It uses the same
repository request parsing as `/api/analyze` and `/api/score`:

- Method must be `POST` (`405 method_not_allowed` with `Allow: POST` otherwise).
- Request must use `Content-Type: application/json` (`415
  unsupported_media_type` otherwise), with a body of at most **16 KiB** (`413
  payload_too_large` otherwise).
- Body must be a valid JSON object containing a `"repository"` string in
  `owner/repository` form or a supported GitHub URL (`400` errors for invalid
  JSON, missing/non-string field, or invalid repository input).
- Success: `200` with a `DependencyIntelligenceDTO` JSON response; responses
  are `Cache-Control: no-store`.
- Repository metadata/tree failures use the established safe error mapping
  (`404 repository_not_found`, `429 github_rate_limited` with `Retry-After`
  when available, `504 github_timeout`, `502` safe GitHub errors, etc.). No
  history persistence occurs.

The full DTO contract is summarized in
[data-model.md](data-model.md#dependency-intelligence-dto).

## CLI: `repopulse dependencies`

Usage:

```text
repopulse dependencies <owner/repository> [--json] [--output <path>] [--force]
```

The repository argument accepts `owner/repository` or a supported GitHub URL.
Options are:

| Option | Behavior |
| --- | --- |
| `--json` | Print the complete `DependencyIntelligenceDTO` as pretty-printed JSON to stdout. |
| `--output <path>` | Save the complete pretty-printed JSON result to a path. Refuses to overwrite an existing file unless `--force` is supplied. Works with or without `--json`. |
| `--force` | Allow overwriting an existing `--output` file. |
| `-h`, `--help` | Show CLI usage. |

Human-readable output reports repository/generated time/schema, inventory status,
tree truncation reason, lower-bound/completeness, manifest/package-root counts
(`N/A` when null), ecosystems, the summary status counts and observed
declarations, manifest details (status/reason, size, declarations/groups), and
warnings/limitations. For readability, human output shows at most 200
manifests, 20 declarations per manifest, and 10 diagnostics per manifest, with
explicit omitted-count notes; `--json` or the saved output contains the full
bounded DTO. Errors go to stderr and return exit code `1`.

### HTTP transport dependency (C3)

The default command uses `createDefaultDependencies`, which sends:

```http
POST <API_BASE_URL>/api/dependencies
Content-Type: application/json
Accept: application/json

{"repository":"<owner>/<repository>"}
```

- `API_BASE_URL` defaults to `http://localhost:8787` and must be an `http(s)`
  URL without credentials, query, or fragment; trailing slashes are removed.
- The request timeout is controlled by `API_PROXY_TIMEOUT_MS` (default
  `30,000 ms`, bounded `100`–`120,000 ms`). The response body is capped at
  16 MiB, must be JSON, and is validated as a `DependencyIntelligenceDTO` at
  runtime before display/output.
- The command therefore **requires a running RepoPulse API server** (`bun run
  dev:server`) with any needed server-side GitHub configuration. Network
  failures, HTTP errors, malformed JSON, non-JSON responses, and invalid DTOs
  are reported as dependency request failures; retry hints are summarized for
  rate-limit responses.
- The CLI does not compose the dependencies package directly for this command;
  injectable dependencies exist in the test harness for offline tests only.
  This is the current transport decision (C3), not a claim that direct
  composition was never considered.

## Separation from scoring, snapshots, history, and trends

- **Snapshots:** `RepositorySnapshotDTO` is unchanged. Dependency evidence is a
  separate DTO and endpoint; it is not added to snapshots or `fileTree`.
- **Scoring and intelligence:** Dependency Intelligence does not affect the
  fixed five-factor health model (`1.0.0`), weights, thresholds, labels,
  coverage, confidence, strengths/weaknesses, recommendations, risks, or
  code-quality observations. The Phase 5.4.1 `structure.packageRoots`
  observation is a separate path-only manifest inventory with a wider
  recognized-file allowlist; it is not dependency content parsing and is not a
  replacement for this feature (see [intelligence-model.md](intelligence-model.md)).
- **Comparison:** comparison operates on scoring reports only; Dependency
  Intelligence is not compared or ranked.
- **History and trends:** Dependency Intelligence results are not written to
  `data/history/...`, not stored in history records, and not used by
  `/api/trends`, the `trends` CLI command, or the dashboard trends section.
  There is no dependency history or dependency trend endpoint (see
  [historical-intelligence.md](historical-intelligence.md)).
- **Persistence:** there is no database or history persistence for dependency
  results; responses are generated on request.

## Dashboard integration

Dependency Intelligence is integrated into the web dashboard through a dedicated
declarative section:

- `ApiClient.dependencies(repository)` sends `POST /api/dependencies` and
  validates the response with the strict `isDependencyIntelligenceDTO` runtime
  guard (schema version, bounded fields, status/truncation/null invariants,
  ecosystem/summary/declaration consistency). See
  `apps/web/src/api/client.ts` and `apps/web/src/api/validate.ts`.
- `DependencySection` (`apps/web/src/components/DependencySection.ts`) provides
  a separate form (owner/repository or GitHub URL), loading/success/empty/error
  states, accessible `status`/`alert` regions and controls, localized
  Persian/English strings, RTL/LTR bidi isolation, and responsive theme-token
  styles. `dependencyResultHtml()` renders the validated DTO declaratively.
- Missing and unavailable inventory states are explained explicitly (not proof
  of no dependencies; null counts shown as `N/A`), and `missing`/`unavailable`
  empty states remain successful responses rather than errors.
- Locale changes update the section in place without clearing the input or
  result; disposing the dashboard aborts any outstanding dependency request.
- The section is independent of score/risk/code-quality/comparison/history/trends
  state and never derives installed versions, vulnerabilities, license risk,
  freshness, build success, or dependency scores.
- Offline tests in `tests/web-dependencies.test.ts` cover validator bounds and
  cross-field invariants, API client behavior, deterministic HTML rendering,
  stub-DOM state transitions, localization/XSS escaping, and CSS/source guards.
  These are automated/stub tests; real-browser layout and interaction have not
  been verified in this environment.

## Current limitations and explicit non-goals

Current limitations of the implementation:

- Only four exact supported manifest basenames are discovered and parsed. Other
  ecosystems/manifests (including lockfiles) are not analyzed and do not produce
  `unsupported` records; the current path-only package-root inventory has a
  wider but unrelated allowlist.
- Results are bounded declarative evidence and may be partial, truncated, or
  incomplete due to parser subsets, collection limits, tree truncation, blob
  retrieval failures, or rate limits. `missing` and unavailable evidence must
  not be read as proof that dependencies are absent.
- Only public repositories are supported through the existing GitHub
  configuration; OAuth/private-repository workflows are not implemented.
- Parser/collection limits are fixed constants with no per-request overrides.
- There is no dependency result cache or persistence layer and no CLI
  direct-package transport.
- Manifest text retrieval is limited to selected Git blobs and bounded sizes;
  raw content is not surfaced.

Explicit non-goals for this phase:

- No new parsers, ecosystems, lockfile analysis, installed/resolved version
  resolution, or transitive dependency graph construction.
- No vulnerability/advisory lookup, security health, freshness/outdated checks,
  license risk, build-success analysis, or dependency risk scoring.
- No dependency scoring integration, AI integration, database/history
  persistence, dependency history/trends, or dashboard dependency-risk
  derivation.
- No Phase 6 PWA/offline work or Phase 7 broad hardening/release work.
- No changes to package boundaries, discovery behavior, DTO contracts, or
  dependency-analysis behavior.

## Version and phase metadata

Release metadata is aligned with the completed Phase 5.6.1 implementation
(Phase 5.6.1.10 release preparation):

- `packages/shared/src/index.ts` defines `PROJECT_VERSION = "0.6.0"` and
  `CURRENT_PHASE = 5` (integer phase metadata preserved for API compatibility).
- `GET /health` reads those constants and reports `version: "0.6.0"`,
  `phase: 5`.
- All workspace package versions and `bun.lock` workspace version entries are
  `0.6.0`; the GitHub user agent is `RepoPulse/0.6.0`.
- The CLI `version` command reports `RepoPulse 0.6.0`.

The earlier Phase 5.6.1 documentation reconciliation intentionally preserved
`0.5.0` / Phase `4`; that discrepancy is now resolved in the release-preparation
phase.
