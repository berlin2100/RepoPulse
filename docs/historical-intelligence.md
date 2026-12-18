# Historical Intelligence (Phase 5.2)

This document describes historical trend analysis in RepoPulse. Trends are derived from **persisted history records** stored locally by the history subsystem.

## Scope

Phase 5.2 adds a trend computation layer that answers, conservatively:

- Whether overall score appears improving, declining, stable, or cannot be determined.
- Directional changes for per-factor scores when both compared points are available.
- Explicit unavailable sections for risks and code-quality trends (not stored in current history records).

Trend analysis is **read-only** with respect to history storage: it does not modify stored history files.

## Data sources (what is persisted)

Current history records (per repository JSON files) store, among other fields:

- `capturedAt`, `overallScore`, `scoreLabel`, `coverage`, `confidence`
- Per-factor entries: `id`, `score`, `weight`, `available`, `confidence`
- `scoringModelVersion`, `reportSchemaVersion`, repository identity

Current history records do **not** store Phase 5.1 intelligence fields such as `codeQuality` observations or `risks` arrays. Therefore:

- **Risk trends**: reported as `unavailable_from_stored_history`.
- **Code-quality trends**: reported as `unavailable_from_stored_history`.

The Phase 5.4.1 `structure.packageRoots` manifest inventory is part of
`codeQuality` observations. It is available in current reports only and is not
persisted in history, so it does not appear in historical trends.

Phase 5.6.1 **Dependency Intelligence** (`DependencyIntelligenceDTO` via
`POST /api/dependencies`) is a separate evidence surface. It does not write to
the history store, is not persisted in history records, and does not participate
in trend computation. There is no dependency history or dependency trend
endpoint. See [dependency-intelligence.md](dependency-intelligence.md) for the
complete contract and separation guarantees.

## Trend calculation methodology

Given a list of history records for a repository:

1. **Invalid timestamps**: records with non-finite `capturedAt` (unparseable by `Date.parse`) are excluded from trend analysis before sorting. An explicit warning is added (e.g. “N history record(s) with invalid capturedAt were excluded…”). Exclusion is deterministic for a given input set.
2. **Sorting (deterministic)**: valid records are sorted by `capturedAt` ascending (parsed time). If two records have the same parsed timestamp (duplicate timestamps), ties are broken by record `id` (ascending lexicographic order). This rule is stable and documented so repeated runs on the same data produce the same output.
3. **Overall trend** compares the latest record to the previous record (last two in the fully ordered list):
   - If fewer than two records after filtering: direction is `insufficient_data`.
   - **Model version compatibility (conservative)**:
     - If any compared/ordered record is missing `scoringModelVersion`, or if observed scoring model versions differ across the compared history context, overall and factor comparisons are marked `insufficient_data` with `modelVersionChanged = true` and warnings. Scores are **not** compared numerically across incompatible/missing model versions.
     - If all relevant records share the same non-empty `scoringModelVersion`: normal comparison applies.
   - If either compared `overallScore` is `null`: direction is `insufficient_data`.
   - Absolute change = `latest.overallScore - previous.overallScore` (rounded for display consistency).
   - Percent change is computed only when mathematically meaningful; when the previous score is `0` and latest is non-zero, percent change is omitted (`null`) with explanation.
   - Direction thresholds (practical): `|change| <= 0.01` → `stable`; `change > 0.01` → `improving`; `change < -0.01` → `declining` (higher overall score is better).
4. **Factor trends** compare latest vs previous per `factor.id`. If model versions are incompatible/missing (per rule 3), factor entries are reported as `insufficient_data` for the compared pair. Otherwise:
   - Missing factor on either side → `insufficient_data`.
   - Either side marked unavailable → `insufficient_data` (to avoid misleading implications).
   - Otherwise compute absolute change and direction with the same threshold rule.

## Direction classifications

- `improving`: measurable positive change by the rules above.
- `declining`: measurable negative change by the rules above.
- `stable`: change within the negligible threshold.
- `insufficient_data`: not enough comparable data, missing values, or unavailable comparisons.

## Data sufficiency and confidence

Each trend response includes an overall data-sufficiency summary (record count, minimum required, sufficient flag, notes). Consumers should treat `insufficient_data` as “no reliable conclusion,” not as “no change.”

## Missing-data behavior

- Missing or `null` numeric scores produce `insufficient_data` for the affected trend, never `0`.
- Truncated or partial historical snapshots are reflected only insofar as stored records exist; absence of stored fields means those dimensions are unavailable for trend computation.
- Invalid history records are ignored by the history loader (see history validation rules); this can reduce effective record count.

## Risk comparison semantics

When historical risk data becomes available in stored records in a future phase, comparisons must:

- Distinguish genuine level/category changes from changes caused by missing evidence or reduced data availability.
- Never claim risk improved solely because prior evidence is absent from a later snapshot.

Until then, risk trends are explicitly unavailable.

## Code-quality trend limitations

Code-quality observations are qualitative/structural signals. Phase 5.2 does not invent numeric quality scores. Trends require comparable stored observations; currently they are unavailable from history storage.

## Backward compatibility

- Existing history file formats and records remain valid.
- Trend endpoints/commands are additive.
- No changes to `SCORING_MODEL_VERSION`, scoring weights, thresholds, labels, comparison ranking semantics, or history schema versions as part of trend computation.

## API usage

- `GET /api/trends/:owner/:repo` returns a `RepositoryTrendsDTO` computed from persisted history (read-only). Returns trends even when history is empty/insufficient (with `insufficient_data`/unavailable sections as appropriate).

## Dashboard presentation

The web dashboard renders this DTO in a read-only “Historical Trends” section
(`apps/web/src/components/TrendsSection.ts`). It displays the overall direction,
previous/latest values, deltas/percent change only when provided, per-factor
trends, data-sufficiency details, and warnings. It never interpolates missing
records, never plots `insufficient_data` as stable/zero, and always shows the
risk and code-quality trend sections as `unavailable_from_stored_history`. A
trends API failure is isolated and does not break the main repository report.

## CLI usage (trends)

Examples:

```bash
# Human-readable summary
repopulse trends berlin2100/RepoPulse

# Machine-readable JSON
repopulse trends berlin2100/RepoPulse --json

# Save JSON to a file (refuses to overwrite unless --force)
repopulse trends berlin2100/RepoPulse --output ./trends.json
repopulse trends berlin2100/RepoPulse --output ./trends.json --force
```

Notes:

- `trends` reads from the local history store (same data directory resolution as `history`, e.g. `REPOPULSE_DATA_DIR`).
- If there are fewer than two valid comparable records, overall/factor trends will be `insufficient_data`.

## CLI limitations (trends)

- Trend output is derived from stored snapshots only; gaps in collection history can skew interpretation.
- When scoring model versions are missing or differ, comparisons are intentionally suppressed (`insufficient_data`) to avoid misleading results.
- Risk and code-quality trend sections are always unavailable from stored history in the current schema.
- Invalid `capturedAt` records are excluded with warnings (they do not produce NaN ordering).

## Known limitations and non-goals

- Dashboard visualization is provided by `TrendsSection` via `GET
  /api/trends/:owner/:repo`; risk/code-quality trend sections remain unavailable
  from stored history.
- No automatic backfilling of risks/code-quality into old history files.
- No cross-model-score blending when model versions differ beyond warnings/explanations.
- Trends reflect stored snapshots only; collection gaps can bias interpretation.
- **Dependency Intelligence is not persisted** — no history storage, no trend
  computation, no `GET /api/trends` integration for dependency data.
