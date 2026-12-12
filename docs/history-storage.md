# Historical Score Storage — Phase 4

Score history is persisted locally as **versioned JSON files**. Each repository
gets one file under `data/history/repository-history-v1/`. The API, CLI, and
dashboard all share the same storage layer.

## On-disk format

```
data/
  history/
    repository-history-v1/
      acme/
        demo.json
      facebook/
        react.json
```

Envelope (`RepositoryHistoryFileDTO`):
```json
{
  "schemaVersion": "repository-history-v1",
  "repository": { "id": 123, "name": "demo", "fullName": "acme/demo", "htmlUrl": "https://github.com/acme/demo" },
  "updatedAt": "2026-12-10T12:00:00.000Z",
  "records": [
    { "recordSchemaVersion": "1.0", "id": "uuid", "repository": {...}, "capturedAt": "2026-12-09T00:00:00.000Z", "overallScore": 80, "scoreLabel": "good", "coverage": 90, "confidence": 95, "factors": [...], "scoringModelVersion": "1.0.0", "reportSchemaVersion": "1.0" }
  ]
}
```

- `capturedAt` = report's `analyzedAt` (never the write time)
- Records are stored **chronological (oldest first)**
- `overallScore` is `null` when evidence is insufficient — **never stored as 0**

## API

- `GET /api/history/:owner/:repo?limit=50&from=...&to=...`
- Returns `RepositoryHistoryResponseDTO` with records, total, limit, range, warnings
- Default limit 50, max 200; `from`/`to` are inclusive ISO dates
- When no history store is configured, returns empty response (200)

## CLI

```bash
repopulse history owner/repo [--json] [--limit 50] [--from ISO] [--to ISO] [--output file] [--force]
```

- Shows current, previous, delta, and full chronological table
- Warns when multiple model versions are present

## Dashboard

The **History** section:
- Loads records for a repository
- Shows current/previous with delta
- Renders an SVG line chart (null scores are **skipped**, never plotted as zero)
- Displays model version mismatch warning
- Empty state when no records exist

## Safety guarantees

| Property | Implementation |
|----------|----------------|
| Atomic writes | Temp file + `rename`; crash cannot leave half file |
| Concurrent writes | Per-file async queue (microtask chain); no lost updates |
| Corruption handling | Corrupt JSON → backup `.corrupt-<ts>`, empty response, warning |
| Unsupported schema | Old schema → backup `.unsupported-<ts>`, empty response, warning |
| Invalid records | Dropped on read; valid ones kept; warning reports count |
| Bounded retention | 500 records per repo; oldest pruned on write |
| Path safety | `repositoryFilePath` validates `owner/name` segments; rejects traversal |
| No recalculation | Scores/labels are **never** recomputed with a newer model |

## Deduplication

When a new report has the **same content** as the latest stored record
(score, label, coverage, confidence, model version, factors, report schema),
it is **not appended**. `capturedAt` and `id` are ignored for dedup.

## Testing

Run the history store tests:
```bash
bun test tests/history-store.test.ts
```

Covers: persistence, bounded queries, pruning, dedup, null scores, corruption,
unsupported schema, invalid records, concurrent writes, identifier validation,
and default directory resolution.

## Configuration

- `REPOPULSE_DATA_DIR` overrides the data root (default `./data`)
- Versioned directory name is the envelope schema (`repository-history-v1`)
- Changing the envelope schema creates a new directory; old files are preserved

## Implementation

`@repopulse/history` exports:
- `HistoryStore` class with `saveReport`, `list`, `count`
- `createHistoryStore(options)` factory
- `defaultHistoryDirectory(env, cwd)`
- `repositoryFilePath(directory, fullName)`
- Typed errors: `HistoryIdentifierError`, `HistoryQueryError`, `HistoryStorageError`
- Runtime validators: `isRepositoryHistoryRecord`, `isRepositoryHistoryFile`