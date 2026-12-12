# Repository Comparison — Phase 4

The comparison feature analyzes 2–5 repositories side-by-side using the **same
scoring model version**. It is a pure presentation of existing
`RepositoryIntelligenceReportDTO` values — no new scoring formula is introduced.

## API

- `POST /api/compare` — body: `{ "repositories": string[] }`
- Returns `RepositoryComparisonDTO` with every factor, ranking, and warnings.

## CLI

```bash
repopulse compare owner/repo owner/repo [...]
  [--json] [--output <path>] [--force]
```

- `--json` — machine-readable output
- `--output` — save JSON (refuses to overwrite unless `--force`)
- Exits 0 on partial success, 1 when all repositories fail

## Dashboard

The **Comparison** section in the dashboard allows adding/removing repository
inputs (2–5), validates format, shows loading/error/partial states, and renders
all factors for each repository with ranking when comparable.

## Scoring model compatibility

Comparison **requires all repositories to use the same scoring model version**.
When versions differ:
- `comparable: false`
- `incompatibilityReason` explains the mismatch
- No ranking is produced
- Individual scores are still shown with their model version

## Ranking rules

- Only successful items with a numeric `overallScore` and `scoreLabel !==
  "insufficient"` are ranked
- **Competition ranking** (1, 2, 2, 4) for ties
- `null` or `insufficient` scores are never ranked
- Fewer than two reliable scores → no ranking, warning shown

## Coverage gap warning

When evidence coverage differs by ≥ 25 points across repositories, a warning is
added: *"Evidence coverage differs by X points across repositories; compare
scores cautiously."*

## Partial failures

- Failed items are returned with `status: "error"` and a structured error
- Successful items are still ranked among themselves
- Top-level warnings summarize failures

## History persistence

When `POST /api/compare` succeeds, each successful report is **appended to
history** (deduplicated by content) so the dashboard history section reflects
comparison runs.

## DTO contract

```ts
interface RepositoryComparisonDTO {
  schemaVersion: "1.0";
  comparisonAt: string;
  scoringModelVersions: string[];
  comparable: boolean;
  incompatibilityReason: string | null;
  items: RepositoryComparisonItemDTO[];
  ranking: RepositoryComparisonRankEntryDTO[];
  warnings: string[];
}

interface RepositoryComparisonItemDTO {
  requested: string;
  status: "success" | "error";
  repository: RepositoryRecordIdentityDTO | null;
  analyzedAt: string | null;
  overallScore: number | null;
  scoreLabel: ScoreLabel | null;
  coverage: number | null;
  confidence: number | null;
  factors: RepositoryComparisonFactorDTO[];
  evidenceAvailable: boolean;
  scoringModelVersion: string | null;
  warnings: string[];
  limitations: string[];
  error: { code: string; message: string } | null;
  rank: number | null;
}
```

## Implementation notes

- Pure builder `buildComparison` + orchestration `compareRepositories` in
  `@repopulse/comparison`
- Bounded concurrency (default 2) to respect upstream rate limits
- Validation is shared with CLI (`validateComparisonRepositories`)
- History store is injected; comparison works without it