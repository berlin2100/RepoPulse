# RepoPulse — Phase 2 Verification Report

**Project:** RepoPulse — GitHub Repository Intelligence & Analytics Platform
**Phase:** 2 — Deterministic Metrics & Health Scoring
**Version:** `0.3.0`
**Scoring model:** `1.0.0` (`SCORING_MODEL_VERSION`)
**Report schema:** `1.0` (`INTELLIGENCE_SCHEMA_VERSION`)
**Date:** 2026-12-09
**Owner:** berlin2100
**Environment:** Android 11 / Termux / aarch64 · Bun 1.4.5 · TypeScript 5.9.3
**Repository state:** no commits, no push (as required)

---

## 1. Objective

Implement Phase 2 of RepoPulse: a deterministic intelligence and health scoring
engine layered on the existing `RepositorySnapshotDTO`, with:

- typed contracts shared by API, CLI, and web;
- five weighted factors with fixed, documented weights;
- explicit handling of missing evidence (no automatic zeros);
- coverage and confidence reported separately from score;
- evidence-backed recommendations;
- API and CLI integration that preserves Phase 0/1 behavior;
- offline deterministic tests, documentation, and this verification report.

All Phase 0 and Phase 1 functionality is preserved. No working module was
rewritten without a technical reason.

---

## 2. Delivered

### 2.1 Shared contracts (`packages/shared`)

Added to `src/dto.ts` and exported from `src/index.ts`:

- `ScoreFactorId`, `ScoreLabel`, `RecommendationPriority`,
  `ScoreEvidenceStatus`
- `ScoreEvidenceDTO`
- `FactorScoreDTO`
- `ScoreRecommendationDTO`
- `RepositoryIdentityDTO`
- `ScoringMetadataDTO`
- `RepositoryHealthScoreDTO`
- `RepositoryIntelligenceReportDTO`
- Constants: `INTELLIGENCE_SCHEMA_VERSION = "1.0"`,
  `SCORING_MODEL_VERSION = "1.0.0"`,
  `SCORING_MODEL_NAME = "RepoPulse Repository Health Model"`

### 2.2 Metric extraction (`packages/core`)

New modules:

- `options.ts` — configurable observation windows with safe defaults.
- `time.ts` — deterministic timestamp parsing, day math, `roundTwo`, `clamp`.
- `tree-evidence.ts` — documentation, test, CI, coverage, lint, and type-check
  detectors based on collected tree paths only.
- `metrics.ts` — `extractRepositoryMetrics(snapshot, options)` producing
  judgment-free commit, maintenance, documentation, testing, and community
  metrics.
- `index.ts` — public exports and `CORE_STATUS = "implemented"`.

Key behavior:

- Reference time defaults to `snapshot.analyzedAt`, so repeated scoring is
  deterministic; an explicit `now` can be injected.
- Commit windows: recent 30d, mid 90d, long 365d, consistency 84d, stale 180d.
- Archived repositories are not marked stale.
- Tree-derived evidence is only considered when the tree was collected; absence
  means "not observed", not "does not exist".
- Contributors are deduplicated case-insensitively; truncation is recorded.

### 2.3 Scoring engine (`packages/scoring`)

New modules:

- `model.ts` — fixed weights, factor names/order, availability threshold,
  label thresholds, component combination, evidence helpers, decay curves.
- `factors.ts` — the five factor scorers.
- `recommendations.ts` — deterministic, evidence-backed recommendations.
- `report.ts` — overall score, coverage, confidence, strengths, weaknesses,
  limitations, metadata, and `scoreRepository`.
- `options.ts` — `scoringOptionsFromEnv` for `SCORING_*` overrides.
- `index.ts` — public API and `SCORING_STATUS = "implemented"`.

### 2.4 API (`apps/server`)

- Added `POST /api/score` with an injectable `ScoreService`.
- Default score service reuses the existing ingestion service and applies
  environment-based window options.
- Shared safe request parsing for `/api/analyze` and `/api/score`.
- Preserved: body limit (16 KiB), structured safe errors, `no-store`,
  `/api/analyze` contract, `/health`.
- `/health` now reports version `0.3.0`, phase `2`.

### 2.5 CLI (`apps/cli`)

- Added `score <owner/repository>` with:
  - human-readable score, label, coverage, confidence, factor breakdown,
    strengths, weaknesses, recommendations, and limitations;
  - `--json`;
  - `--output <path>`;
  - `--force`;
  - overwrite protection (`wx` by default);
  - safe, redacted error messages.
- Shared JSON-output handling between `analyze` and `score`.
- Preserved `analyze` behavior and exit codes.
- `version` now prints `RepoPulse 0.3.0`; `help` lists both commands.

### 2.6 Web presentation model (`apps/web`)

- Added `src/score-view.ts`: a pure, typed mapping from
  `RepositoryIntelligenceReportDTO` to display strings.
- Contains no scoring, weighting, or evidence-selection logic.
- Imports only `@repopulse/shared`; no server-only or token access.
- Low-coverage reports (coverage < 40%) are explicitly presented as
  "insufficient coverage" rather than as a reliable numeric score.
- Preview copy updated to Phase 2. The dashboard itself is not implemented.

### 2.7 Configuration

Added to `.env.example` and `scoringOptionsFromEnv`:

| Variable | Default |
| --- | --- |
| `SCORING_RECENT_WINDOW_DAYS` | 30 |
| `SCORING_MID_WINDOW_DAYS` | 90 |
| `SCORING_LONG_WINDOW_DAYS` | 365 |
| `SCORING_CONSISTENCY_WINDOW_DAYS` | 84 |
| `SCORING_STALE_AFTER_DAYS` | 180 |

Invalid values fall back to documented defaults; they do not crash the process.

### 2.8 Documentation

- Created `docs/scoring-model.md` — exact weights, sub-weights, formulas,
  availability, coverage/confidence, labels, examples, determinism.
- Created `docs/metrics-reference.md` — every metric, source, and detector.
- Created `docs/scoring-limitations.md` — evidence vs proof, bounded data,
  archived status, interpretation guidance.
- Updated `README.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `CHANGELOG.md`,
  `docs/github-api.md`, `docs/environment.md`.
- Owner remains `berlin2100`.

---

## 3. Scoring model summary

### Weights (fixed, sum = 1.0)

| Factor | Weight |
| --- | --- |
| Development Activity | 25% |
| Maintenance | 20% |
| Documentation | 20% |
| Testing and CI Evidence | 20% |
| Developer Community | 15% |

### Missing evidence

- Components with no usable source data are unavailable, not zero.
- A factor is available only when at least 40% of its internal component weight
  has evidence (`MIN_FACTOR_AVAILABILITY = 0.4`).
- Unavailable factors are excluded from the denominator; remaining weights are
  re-normalized.
- `overallScore` is `null` when no factor is available.
- `coverage = supportedWeight / totalWeight × 100` (rounded to 2 decimals).
- `confidence = weighted available factor confidence × coverage / 100`.

### Labels

| Label | Rule |
| --- | --- |
| `excellent` | score ≥ 85 |
| `good` | score ≥ 70 |
| `fair` | score ≥ 55 |
| `needs-improvement` | score ≥ 40 |
| `at-risk` | score < 40 |
| `insufficient` | score is null **or** coverage < 40% |

### Factor highlights

- **Activity:** recency 40, recent frequency 35, consistency 25. History
  truncation lowers confidence only; it never awards points.
- **Maintenance:** push recency 40, update recency 20, default branch 20,
  enabled status 20. Archived repositories skip recency and are scored on
  structural status; archive status is not a defect.
- **Documentation:** README 25, license 20, contributing 10, changelog 10,
  docs directory 10, description 10, security 5, code of conduct 5,
  homepage 5.
- **Testing/CI:** tests 30, GitHub Actions 25, test config 10, other CI 10,
  coverage 10, lint 8, type-check 7. Presence is evidence, not proof of passing.
- **Community:** contributor breadth 35, distribution 30, repeated
  participation 15, popularity 20. Popularity is capped at 20% of the factor,
  i.e. at most 3% of the overall score.

Exact formulas: `docs/scoring-model.md`.

---

## 4. Data flow

```text
RepositorySnapshotDTO
  → packages/core: extractRepositoryMetrics(options)
  → packages/scoring: scoreFactors(metrics)                (5 factors)
  → packages/scoring: overall score / coverage / confidence
  → packages/scoring: buildRecommendations(...)
  → RepositoryIntelligenceReportDTO
  → API response / CLI output / web presentation model
```

- `/api/analyze` returns the snapshot stage.
- `/api/score` continues through `core` and `scoring`.
- The CLI calls the packages directly and works without a running API.
- The browser never scores; it only formats a report it receives.

---

## 5. Test coverage

`bun run check` result:

- TypeScript: clean (`tsc --noEmit`).
- Tests: **213 passing / 0 failing**, 847 assertions, across **16 files**.
- All tests are offline and deterministic.

New test files:

| File | Focus |
| --- | --- |
| `tests/core-metrics.test.ts` | Windows, commits, maintenance, tree detectors, community |
| `tests/scoring-model.test.ts` | Weights, labels, max/min, re-normalization, activity, maintenance, docs/testing, community, recommendations, metadata, low coverage |
| `tests/scoring-golden.test.ts` | Full default report vs checked-in golden fixture |
| `tests/server-score.test.ts` | `/api/score` success, validation, errors, rate-limit metadata, analyze regression |
| `tests/cli-score.test.ts` | Human/JSON/output/force/errors/redaction/low coverage |
| `tests/web-score-view.test.ts` | Presentation mapping, insufficient states, copy safety |
| `tests/helpers/scoring.ts` | Perfect/zero snapshots, commit and contributor builders |

Boundary cases explicitly covered:

- maximum and minimum/insufficient scores;
- fixed weights and label thresholds;
- missing factors and denominator re-normalization;
- zero available factors → `overallScore: null`, `insufficient`, critical
  recommendation;
- sparse vs recent vs old commits;
- archived vs stale repositories;
- missing README and missing license;
- test and CI detection, including tree-unavailable behavior;
- contributor truncation and confidence reduction;
- popularity vs quality cap (community ≤ 20 points, overall ≤ 3 points);
- coverage/confidence formula checks;
- recommendation shape, priorities, and evidence presence;
- repeated-run determinism;
- API validation, body limits, safe errors, rate-limit metadata, and
  `/api/analyze` regression;
- CLI human/JSON/file/overwrite/error behavior and low-coverage wording;
- web presentation without a fabricated score.

Golden fixture:

- `tests/fixtures/scoring/golden-report.json` pins the full default report
  (overall `54.6`, label `needs-improvement`, coverage `100`, confidence `95`).

---

## 6. Verification results

### Automated

| Check | Result |
| --- | --- |
| `bun install` | ✅ lockfile synced, no external runtime deps |
| `bun run typecheck` | ✅ no errors |
| `bun test` | ✅ 213 pass / 0 fail, 16 files |
| `bun run check` | ✅ clean |

### CLI (live, unauthenticated GitHub)

| Check | Result |
| --- | --- |
| `bun run cli -- version` | ✅ `RepoPulse 0.3.0` |
| `bun run cli -- help` | ✅ lists `score` and shared options |
| `score octocat/Hello-World` | ✅ exit `0`; `27.14 / 100` (`at-risk`), coverage `100%`, confidence `100%`, 5 factors |
| `score ... --json` | ✅ valid 21,647-byte report; `scoringModelVersion` `1.0.0` |
| `score ... --output` | ✅ 21,647-byte file written |
| overwrite without `--force` | ✅ exit `1`, refused with clear message |

Live report shape:

- 5 factors in canonical order;
- 15 recommendations with priorities/evidence;
- 4 limitations;
- strengths/weaknesses populated;
- model name and version present.

### API (live, unauthenticated GitHub, port 8799)

| Check | Result |
| --- | --- |
| `GET /health` | ✅ `200` `{"version":"0.3.0","phase":2,"status":"ok"}` |
| `POST /api/analyze` | ✅ `200`, 3,847-byte snapshot (unchanged contract) |
| `POST /api/score` | ✅ `200`, 16,618-byte report |
| invalid JSON | ✅ `400 invalid_json` |
| invalid repository | ✅ `400 invalid_repository` with `reason` |
| non-POST score | ✅ `405 method_not_allowed` + `Allow: POST` |
| unknown route | ✅ structured `404` |

The live checks used no token, so they are subject to GitHub's public rate
limit. They verify wiring and behavior; they do not assert exact upstream
values.

### Issue found and fixed during verification

An early live run on an old repository emitted "activity concentrated in a short
period" because the consistency-window count was zero. The recommendation now
fires only when exactly one active week exists inside the consistency window,
and a regression test was added. This was a presentation/logic defect, not a
scoring-weight change.

---

## 7. Security review

| Area | Result |
| --- | --- |
| Token handling | ✅ `GITHUB_TOKEN` read only in server/CLI; never in web |
| Web imports | ✅ no `@repopulse/scoring`, `@repopulse/github`, or `@repopulse/server` |
| Secret scan | ✅ no token-like strings in source |
| Env files | ✅ only `.env.example`; no `.env` committed |
| Error safety | ✅ API/CLI errors contain no stack traces or secrets |
| CLI redaction | ✅ token redacted from failure messages |
| Scoring inputs | ✅ deterministic snapshot data only; no external/AI calls |
| Dependencies | ✅ no runtime dependencies added; native Bun/TypeScript only |
| Filesystem | ✅ output paths resolved; NUL rejected; `wx` unless `--force` |
| Git | ✅ no commit, no push |

---

## 8. Limitations

- Public repositories only; no OAuth or private access.
- Scores describe one snapshot; they are not a verdict on code quality, test
  success, CI success, security, or license compatibility.
- Commit, contributor, and tree collection are bounded; truncation lowers
  confidence and makes some metrics lower bounds.
- File evidence is presence-only; contents are never downloaded.
- Scores are comparable only under the same model version and similar coverage.
- No cross-repository calibration or percentile ranking in model `1.0.0`.
- The dashboard, historical storage, and offline/PWA features are not
  implemented.

These are documented in `docs/scoring-limitations.md`.

---

## 9. Storage and footprint

| Item | Value |
| --- | --- |
| Project size | ≈44 MB |
| `node_modules` | ≈42 MB |
| Free storage | ≈3.7 GB (93% used) |
| New runtime dependencies | none |
| Build artifacts | none |

The scoring work adds TypeScript source, tests, fixtures, and documentation
only.

---

## 10. Acceptance checklist

- [x] Phase 0/1 behavior preserved
- [x] Five factors with fixed 25/20/20/20/15 weights
- [x] Scores bounded 0–100 and deterministic
- [x] Missing data excluded, not zeroed; re-normalization implemented
- [x] Coverage and confidence reported separately
- [x] Versioned model `1.0.0`; formulas documented
- [x] Factor/evidence/recommendation/report DTOs in `packages/shared`
- [x] Evidence-backed recommendations with required priorities
- [x] `POST /api/score` reusing ingestion, safe errors, body limits
- [x] CLI `score` with human/`--json`/`--output`/`--force`
- [x] Typed web presentation model with no browser scoring
- [x] Offline deterministic tests for all required boundary cases
- [x] README, ARCHITECTURE, ROADMAP, CHANGELOG updated
- [x] `docs/scoring-model.md`, `docs/metrics-reference.md`,
      `docs/scoring-limitations.md` created
- [x] Owner corrected/retained as `berlin2100`
- [x] No heavy deps, AI APIs, database, Docker, or browser automation
- [x] No commit or push
- [x] Report saved with non-zero size

---

## 11. How to use

```bash
# Install and verify
bun install
bun run check

# CLI
bun run cli -- score owner/repository
bun run cli -- score owner/repository --json
bun run cli -- score owner/repository --output score.json --force

# API
bun run dev:server
curl -sS http://localhost:8787/health
curl -sS -X POST http://localhost:8787/api/score \
  -H 'content-type: application/json' \
  -d '{"repository":"owner/repository"}'
```

Optional scoring windows can be set in `.env` using the `SCORING_*` variables.

---

## 12. Recommended next phase

Phase 3/4 can now build the product surface on a stable, versioned report:

- real dashboard consuming `POST /api/score`;
- repository search, comparison, and score breakdown views;
- historical score storage and trend comparison;
- accessibility and RTL verification;
- PWA/offline work in a later phase.

---

*End of Phase 2 report.*
