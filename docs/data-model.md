# Normalized Data Model

RepoPulse converts GitHub API payloads into a stable, typed snapshot. This
document is the public data contract shared by the API, CLI, and future web UI.

- **Schema version:** `1.0` (`SNAPSHOT_SCHEMA_VERSION` in `packages/shared`)
- **Format:** JSON
- **Timestamps:** ISO 8601 UTC strings (for example
  `2026-12-09T10:16:39.563Z`) or `null` when GitHub does not provide a valid
  value
- **Null policy:** absent or invalid optional values become `null`; lists become
  empty arrays only when the upstream collection is validly empty or malformed
  entries are skipped. Data is never fabricated.

---

## 1. Top-level snapshot

`RepositorySnapshotDTO`

| Field | Type | Notes |
| --- | --- | --- |
| `schemaVersion` | `"1.0"` | Snapshot schema version |
| `analyzedAt` | `string` | ISO 8601 timestamp when collection completed |
| `source` | `SnapshotSourceDTO` | Provider and API version metadata |
| `repository` | `RepositoryDTO` | Required repository identity and metadata |
| `languages` | `LanguageStatsDTO` | Normalized language byte statistics |
| `commits` | `CommitDTO[]` | Recent commits, bounded by configuration |
| `contributors` | `ContributorDTO[]` | Contributors, bounded by configuration |
| `fileTree` | `FileTreeDTO` | Recursive tree entries, possibly truncated |
| `indicators` | `ProjectIndicatorsDTO` | Evidence derived from tree paths |
| `collectionWarnings` | `CollectionWarningDTO[]` | Optional failures and truncation |

`source`:

| Field | Type | Value |
| --- | --- | --- |
| `provider` | `"github"` | Fixed |
| `apiBaseUrl` | `string` | `https://api.github.com` |
| `apiVersion` | `string` | `2022-11-28` |

---

## 2. Repository

`RepositoryDTO`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | `number` | GitHub repository id (required) |
| `name` | `string` | Repository name (required) |
| `fullName` | `string` | `owner/name` (required) |
| `description` | `string \| null` | Repository description |
| `htmlUrl` | `string` | Canonical GitHub URL (required) |
| `homepage` | `string \| null` | Configured homepage |
| `createdAt` | `string \| null` | ISO 8601 creation time |
| `updatedAt` | `string \| null` | ISO 8601 last update |
| `pushedAt` | `string \| null` | ISO 8601 last push |
| `defaultBranch` | `string \| null` | Used to resolve the file tree |
| `stargazersCount` | `number \| null` | Stars |
| `watchersCount` | `number \| null` | Watchers as reported by GitHub |
| `forksCount` | `number \| null` | Forks |
| `openIssuesCount` | `number \| null` | Open issues and pull requests |
| `sizeKb` | `number \| null` | GitHub repository size in kilobytes |
| `visibility` | `string \| null` | For example `public` |
| `archived` | `boolean \| null` | Archived flag |
| `disabled` | `boolean \| null` | Disabled flag |
| `license` | `RepositoryLicenseDTO \| null` | License metadata |
| `topics` | `string[]` | Deduplicated topic names |

`RepositoryLicenseDTO`:

| Field | Type | Notes |
| --- | --- | --- |
| `key` | `string` | GitHub license key |
| `name` | `string` | Display name |
| `spdxId` | `string \| null` | SPDX identifier when available |
| `url` | `string \| null` | GitHub API license URL |

Missing `id`, `name`, `full_name`, or `html_url` is fatal: the snapshot cannot
have a trustworthy identity.

---

## 3. Languages

`LanguageStatsDTO`

| Field | Type | Notes |
| --- | --- | --- |
| `totalBytes` | `number` | Sum of valid language byte counts |
| `mainLanguage` | `string \| null` | Language with the most bytes |
| `languages` | `LanguageDTO[]` | Sorted by bytes descending, then name |

`LanguageDTO`:

| Field | Type | Notes |
| --- | --- | --- |
| `name` | `string` | Language name |
| `bytes` | `number` | Reported byte count |
| `percentage` | `number` | Share of `totalBytes`, rounded to two decimals |

Invalid, negative, or non-numeric entries are ignored. An empty map yields
`totalBytes: 0`, `mainLanguage: null`, and an empty list.

---

## 4. Commits

`CommitDTO`

| Field | Type | Notes |
| --- | --- | --- |
| `sha` | `string` | Commit SHA (required for an entry to be kept) |
| `message` | `string` | Commit message; empty string when absent |
| `author` | `CommitActorDTO` | Author identity |
| `committer` | `CommitActorDTO` | Committer identity |
| `date` | `string \| null` | Committer date, falling back to author date |
| `url` | `string \| null` | GitHub API resource URL |
| `htmlUrl` | `string \| null` | Human-facing commit URL |

`CommitActorDTO`:

| Field | Type | Notes |
| --- | --- | --- |
| `name` | `string \| null` | Git author/committer name |
| `email` | `string \| null` | Git email |
| `login` | `string \| null` | Linked GitHub username |
| `avatarUrl` | `string \| null` | Avatar URL; the image is not downloaded |

Entries without a SHA are skipped. Lists are bounded by
`GITHUB_COMMIT_LIMIT` and `GITHUB_MAX_COMMIT_PAGES`.

---

## 5. Contributors

`ContributorDTO`

| Field | Type | Notes |
| --- | --- | --- |
| `username` | `string` | GitHub login (required for an entry to be kept) |
| `profileUrl` | `string \| null` | GitHub profile URL |
| `contributions` | `number` | Contribution count; `0` when absent/invalid |
| `avatarUrl` | `string \| null` | Avatar URL; the image is not downloaded |
| `type` | `string \| null` | For example `User` or `Bot` |

Entries without a login are skipped. Lists are bounded by
`GITHUB_CONTRIBUTOR_LIMIT`.

---

## 6. File tree

`FileTreeDTO`

| Field | Type | Notes |
| --- | --- | --- |
| `sha` | `string \| null` | Tree SHA |
| `entries` | `FileTreeEntryDTO[]` | Normalized tree entries |
| `count` | `number` | Number of entries kept |
| `truncated` | `boolean` | True when GitHub or the local cap truncated the tree |
| `truncatedReason` | `"github" \| "entry_limit" \| null` | Source of truncation |

`FileTreeEntryDTO`:

| Field | Type | Notes |
| --- | --- | --- |
| `path` | `string` | Repository-relative path (required) |
| `type` | `"blob" \| "tree" \| "commit" \| "unknown"` | Entry type |
| `size` | `number \| null` | Blob size when reported |
| `sha` | `string` | Entry SHA (required) |
| `url` | `string \| null` | GitHub API resource URL |

Entries missing `path` or `sha` are skipped. The recursive tree may be
truncated by GitHub for very large repositories; the local entry cap
(`GITHUB_MAX_TREE_ENTRIES`) is applied separately.

---

## 7. Project indicators

`ProjectIndicatorsDTO` contains **evidence only**, not quality judgments.

| Field | Type | Notes |
| --- | --- | --- |
| `readme` | `NameEvidenceDTO` | Root README variants (`README.md`, `ReadMe.rst`, …) |
| `license` | `NameEvidenceDTO` | Root license variants (`LICENSE`, `LICENCE.md`, …) |
| `packageJson` | `boolean` | Root `package.json` present |
| `tsconfig` | `boolean` | Root `tsconfig*.json` present |
| `testDirectories` | `string[]` | Paths containing `test`, `tests`, `spec`, or `__tests__` |
| `githubActions` | `NameEvidenceDTO & { workflowFiles: string[] }` | Files under `.github/workflows/*.yml` or `*.yaml` |
| `configFiles` | `string[]` | Documented allow-list of configuration files |

`NameEvidenceDTO`:

| Field | Type | Notes |
| --- | --- | --- |
| `present` | `boolean` | At least one matching file exists |
| `files` | `string[]` | Sorted, unique matching paths |

Test-directory detection ignores paths containing `node_modules`. README and
license detection is restricted to the repository root. Configuration files are
matched against the fixed allow-list in
`packages/github/src/indicators.ts`.

---

## 8. Collection warnings

`CollectionWarningDTO`

| Field | Type | Notes |
| --- | --- | --- |
| `code` | `string` | Stable warning code |
| `message` | `string` | Human-readable explanation |

Known codes:

| Code | Meaning |
| --- | --- |
| `languages_unavailable` | Language statistics could not be collected |
| `commits_unavailable` | Recent commits could not be collected |
| `contributors_unavailable` | Contributors could not be collected |
| `tree_unavailable` | Tree could not be collected (including unknown default branch) |
| `commits_truncated` | More commits exist beyond the configured limit |
| `contributors_truncated` | More contributors exist beyond the configured limit |
| `tree_truncated` | GitHub truncated the recursive tree |
| `tree_entry_limit` | The local tree entry cap was reached |

Warnings do not abort a snapshot. Repository metadata failures are fatal
instead. Snapshots containing warnings are not cached as complete results.

---

## 9. Example

```json
{
  "schemaVersion": "1.0",
  "analyzedAt": "2026-12-09T10:16:39.563Z",
  "source": {
    "provider": "github",
    "apiBaseUrl": "https://api.github.com",
    "apiVersion": "2022-11-28"
  },
  "repository": {
    "id": 62286714,
    "name": "zod",
    "fullName": "colinhacks/zod",
    "description": "TypeScript-first schema validation with static type inference",
    "htmlUrl": "https://github.com/colinhacks/zod",
    "homepage": "https://zod.dev",
    "createdAt": "2016-06-30T00:00:00.000Z",
    "updatedAt": "2026-12-09T09:00:00.000Z",
    "pushedAt": "2026-12-09T08:00:00.000Z",
    "defaultBranch": "main",
    "stargazersCount": 44671,
    "watchersCount": 44671,
    "forksCount": 2428,
    "openIssuesCount": 144,
    "sizeKb": 12345,
    "visibility": "public",
    "archived": false,
    "disabled": false,
    "license": {
      "key": "mit",
      "name": "MIT License",
      "spdxId": "MIT",
      "url": "https://api.github.com/licenses/mit"
    },
    "topics": ["typescript", "schema-validation"]
  },
  "languages": {
    "totalBytes": 1000000,
    "mainLanguage": "TypeScript",
    "languages": [
      { "name": "TypeScript", "bytes": 990000, "percentage": 99 },
      { "name": "JavaScript", "bytes": 10000, "percentage": 1 }
    ]
  },
  "commits": [
    {
      "sha": "1111111111111111111111111111111111111111",
      "message": "feat: example commit",
      "author": {
        "name": "Ada Lovelace",
        "email": "ada@example.com",
        "login": "ada",
        "avatarUrl": "https://avatars.githubusercontent.com/u/1?v=4"
      },
      "committer": {
        "name": "Ada Lovelace",
        "email": "ada@example.com",
        "login": "ada",
        "avatarUrl": "https://avatars.githubusercontent.com/u/1?v=4"
      },
      "date": "2026-12-09T08:00:00.000Z",
      "url": "https://api.github.com/repos/colinhacks/zod/commits/1111111111111111111111111111111111111111",
      "htmlUrl": "https://github.com/colinhacks/zod/commit/1111111111111111111111111111111111111111"
    }
  ],
  "contributors": [
    {
      "username": "ada",
      "profileUrl": "https://github.com/ada",
      "contributions": 120,
      "avatarUrl": "https://avatars.githubusercontent.com/u/1?v=4",
      "type": "User"
    }
  ],
  "fileTree": {
    "sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "entries": [
      {
        "path": "README.md",
        "type": "blob",
        "size": 1200,
        "sha": "b1",
        "url": "https://api.github.com/repos/colinhacks/zod/git/blobs/b1"
      }
    ],
    "count": 1,
    "truncated": false,
    "truncatedReason": null
  },
  "indicators": {
    "readme": { "present": true, "files": ["README.md"] },
    "license": { "present": true, "files": ["LICENSE"] },
    "packageJson": true,
    "tsconfig": true,
    "testDirectories": ["tests"],
    "githubActions": {
      "present": true,
      "files": [".github/workflows/ci.yml"],
      "workflowFiles": [".github/workflows/ci.yml"]
    },
    "configFiles": ["tsconfig.json"]
  },
  "collectionWarnings": []
}
```

The values above are illustrative; real snapshots report whatever GitHub
returns at analysis time.

---

## 9. Dependency Intelligence DTO

`DependencyIntelligenceDTO` is the contract returned by `POST /api/dependencies`
and consumed by the `repopulse dependencies` CLI command and the dashboard's
dedicated Dependency Intelligence section. It is a separate surface
from `RepositorySnapshotDTO` and does not participate in scoring, comparison,
history, or trends. See [dependency-intelligence.md](dependency-intelligence.md)
for the full implementation narrative, limits, and security boundaries.

**Schema version:** `1.0` (`DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION` in
`packages/shared`)

### Top-level structure

| Field | Type | Notes |
| --- | --- | --- |
| `schemaVersion` | `"1.0"` | Dependency Intelligence schema version |
| `generatedAt` | `string` | ISO 8601 timestamp when collection completed |
| `repository` | `RepositoryRecordIdentityDTO` | `id`, `name`, `fullName`, `htmlUrl` |
| `inventory` | `DependencyInventoryDTO` | Manifest path inventory and tree-completeness metadata |
| `manifests` | `DependencyManifestDTO[]` | Discovered supported manifest records (max 1,000) |
| `summary` | `DependencyIntelligenceSummaryDTO` | Counts by manifest status plus `observedDeclarations` |
| `warnings` | `DependencyDiagnosticDTO[]` | Bounded collection/retrieval/parse warnings (max 100) |
| `limitations` | `string[]` | Baseline + contextual limitation statements (max 32) |

### Inventory statuses

| Status | Meaning |
| --- | --- |
| `present` | At least one supported manifest discovered in the available tree |
| `missing` | A reliable collected tree contained no supported manifests (does not prove absence of dependencies) |
| `unavailable` | Tree entries not reliably available; numeric facts are `null` |

### Manifest analysis statuses (schema-supported)

| Status | Meaning | Emitted by current collector? |
| --- | --- | --- |
| `parsed` | Supported format interpreted without diagnostics/issues | Yes |
| `partial` | Some evidence observed but diagnostics/limits prevented complete parse | Yes |
| `unsupported` | Path detected but no parser available (retained for contract compatibility) | **No** — current collector only discovers formats with parsers |
| `unavailable` | Content retrieval could not be completed | Yes |
| `too_large` | Content exceeds configured safety limit | Yes |
| `invalid` | Fetched content is binary/not UTF-8 or structurally invalid | Yes |
| `not_analyzed` | Supported manifest intentionally not fetched due to collection bound | Yes |

### Manifest declaration groups (fixed vocabulary)

`runtime`, `development`, `peer`, `optional`, `indirect` — never inferred from package names.

### Key limits (constants from `@repopulse/shared` and `@repopulse/dependencies`)

| Limit | Value |
| --- | --- |
| `DEPENDENCY_MAX_MANIFESTS` | 1,000 (absolute DTO array bound) |
| `DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS` | 20 (selected for retrieval per run) |
| `DEPENDENCY_PARSER_MAX_INPUT_BYTES` | 256 KiB per manifest |
| `DEPENDENCY_COLLECTION_MAX_TOTAL_BYTES` | 2 MiB combined |
| `DEPENDENCY_MAX_DECLARATIONS_PER_MANIFEST` | 2,000 per manifest |
| `DEPENDENCY_MAX_TOTAL_DECLARATIONS` | 5,000 across all manifests |
| `DEPENDENCY_MAX_DIAGNOSTICS_PER_MANIFEST` | 50 per manifest |
| `DEPENDENCY_MAX_WARNINGS` | 100 total |
| `DEPENDENCY_MAX_LIMITATIONS` | 32 total |

### Null/lower-bound/truncation semantics

- When `inventory.status === "unavailable"`, `packageRootCount`, `manifestCount`,
  and all summary counts are `null` (never fabricated zeros).
- `inventory.isLowerBound` is `true` when the tree was truncated or the
  discovered-manifest cap was reached; observed counts are then lower bounds.
- `observedDeclarations` counts only declarations actually retained in the DTO;
  it never represents installed/resolved package state.
- `unsupportedManifests` in the summary is `0` when entries are available (and
  `null` when inventory is unavailable); the status remains schema-supported.

### Security notes

- Raw manifest content is never returned in the DTO.
- Credential-bearing URI-like values (authority userinfo, sensitive query
  parameters) are omitted with a `credential_uri_omitted` diagnostic.
- Control characters are stripped from names/constraints with a
  `control_characters_sanitized` diagnostic.
- All diagnostics/warnings contain bounded safe messages, not raw content.

---

## 10. Versioning policy

- `schemaVersion` follows `major.minor`.
- Additive, backward-compatible fields may increment the minor version.
- Removing fields, changing types, or changing null semantics requires a major
  version bump and documentation.
- The API and CLI always emit the full snapshot; no partial mode is exposed in
  Phase 1.
