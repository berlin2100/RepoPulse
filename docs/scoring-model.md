# Repository Health Scoring Model

**Model:** RepoPulse Repository Health Model
**Version:** `1.0.0` (`SCORING_MODEL_VERSION`)
**Report schema:** `1.0` (`INTELLIGENCE_SCHEMA_VERSION`)
**Status:** implemented in `packages/scoring`

RepoPulse health scoring is an internal, deterministic analytical model. It is
not an official GitHub quality standard, and it does not use AI services or
external ranking data.

The model consumes a `RepositorySnapshotDTO` produced by `packages/github`.
The same snapshot always produces the same report unless an explicit `now`
option is supplied.

---

## 1. Weights

Exactly five factors contribute to the overall score:

| Factor id | Name | Weight |
| --- | --- | --- |
| `developmentActivity` | Development Activity | 25% |
| `maintenance` | Maintenance | 20% |
| `documentation` | Documentation | 20% |
| `testingAndCi` | Testing and CI Evidence | 20% |
| `developerCommunity` | Developer Community | 15% |
| | **Total** | **100%** |

Weights are fixed for model version `1.0.0` and live in
`packages/scoring/src/model.ts` (`FACTOR_WEIGHTS`).

Every factor produces a score in `[0, 100]`. The overall score is also in
`[0, 100]`.

---

## 2. Missing evidence, availability, and re-normalization

Missing data must not be scored as zero. Instead:

1. Each factor has internal components with documented sub-weights that sum to
   100.
2. A component can be **unavailable** when its source data was not collected.
3. A factor is **available** only when at least 40% of its internal component
   weight has usable evidence (`MIN_FACTOR_AVAILABILITY = 0.4`).
4. Unavailable factors are excluded from the overall weighted denominator.
5. The remaining available weights are re-normalized.

With `W` = the set of available factors, `w_i` = factor weight, and `s_i` =
factor score:

```text
supportedWeight = Σ w_i                     (i in W)
overallScore    = Σ (s_i × w_i) / supportedWeight
coverage        = (supportedWeight / 1.0) × 100
```

`overallScore` is `null` when `supportedWeight` is zero. It is never rendered as
zero in that case.

`coverage` is the percentage of the original 100% model weight supported by
available evidence. It is rounded to two decimals.

### Confidence

Confidence is reported separately from score:

```text
averageConfidence = Σ (confidence_i × w_i) / supportedWeight
confidence        = averageConfidence × (coverage / 100)
```

Coverage therefore scales confidence down when only part of the model was
evaluated. Factor-level confidence also reflects data truncation, as described
per factor below.

### Score labels

| Label | Rule |
| --- | --- |
| `excellent` | score ≥ 85 |
| `good` | score ≥ 70 |
| `fair` | score ≥ 55 |
| `needs-improvement` | score ≥ 40 |
| `at-risk` | score < 40 |
| `insufficient` | `overallScore` is null **or** coverage < 40% |

`MIN_SCORE_COVERAGE = 40`.

### Rounding

All public scores, weights, coverage, and confidence values are rounded to two
decimal places with a single rule:

```text
roundTwo(x) = Math.round((x + Number.EPSILON) * 100) / 100
```

---

## 3. Observation windows

Defaults are part of model `1.0.0`:

| Window | Default | Meaning |
| --- | --- | --- |
| `recentWindowDays` | 30 | Recent commit frequency |
| `midWindowDays` | 90 | Recency band and "no recent activity" reasoning |
| `longWindowDays` | 365 | Long-term history band |
| `consistencyWindowDays` | 84 | Commit consistency (12 weeks) |
| `staleAfterDays` | 180 | Maintenance staleness threshold |

Relative ages are measured from `snapshot.analyzedAt` by default. An explicit
`now` value can be injected for tests or alternative analysis times.

Windows can be overridden programmatically through `MetricOptions` or through
environment variables:

| Variable | Default |
| --- | --- |
| `SCORING_RECENT_WINDOW_DAYS` | 30 |
| `SCORING_MID_WINDOW_DAYS` | 90 |
| `SCORING_LONG_WINDOW_DAYS` | 365 |
| `SCORING_CONSISTENCY_WINDOW_DAYS` | 84 |
| `SCORING_STALE_AFTER_DAYS` | 180 |

---

## 4. Factor formulas

Each factor is a weighted mean of its components, re-normalized over components
that have usable evidence. Sub-weights below are on a 0-100 scale.

### 4.1 Development Activity (25%)

| Component | Weight | Score |
| --- | --- | --- |
| Commit recency | 40 | Piecewise decay of newest commit age: 30 days = 100, 90 = 60, 365 = 20, 730+ = 0 |
| Recent frequency | 35 | `min(100, recentCommits / 8 × 100)` |
| Consistency | 25 | `min(100, activeWeeks / availableWeeks × 100)` |

- `recentCommits` counts commits inside `recentWindowDays`.
- `activeWeeks` is the number of distinct 7-day buckets with a commit inside
  `consistencyWindowDays`.
- `availableWeeks = floor(consistencyWindowDays / 7)`.
- The factor is available only when at least one usable commit date exists.

History coverage affects **confidence**, not awarded points:

```text
historyCoverage = commits_truncated ? 0.7
                : datedCommits >= 2 ? 1.0
                : 0.8
confidence      = availability × historyCoverage × 100
```

Frequent commits are not treated as proof of quality; frequency is capped and
carries less weight than recency.

### 4.2 Maintenance (20%)

| Component | Weight | Score |
| --- | --- | --- |
| Last push recency | 40 | Decay: 30 days = 100, 90 = 80, 180 = 55, 365 = 25, 730+ = 0 |
| Last update recency | 20 | Decay: 30 days = 100, 90 = 85, 180 = 65, 365 = 35, 730+ = 0 |
| Default branch | 20 | 100 if present, 0 if absent |
| Disabled status | 20 | 100 if enabled, 0 if disabled, unavailable if unknown |

Archived repositories are treated as intentionally frozen:

- Push and update recency components are skipped.
- Structural components (default branch, disabled status) remain.
- Archived status alone is **not** a defect and does not trigger staleness.
- Archive status is reported as informational evidence.

Confidence is the available component fraction × 100 for active repositories.
For archived repositories it is 100 when branch and enabled status are known,
otherwise 60.

### 4.3 Documentation (20%)

| Component | Weight | Source |
| --- | --- | --- |
| README | 25 | `snapshot.indicators.readme` or root tree |
| License | 20 | `snapshot.indicators.license` or root tree |
| Contribution guide | 10 | `CONTRIBUTING*` |
| Changelog | 10 | `CHANGELOG*`, `HISTORY*`, `NEWS*`, `RELEASES*`, `CHANGES*` |
| Security policy | 5 | `SECURITY*` |
| Code of conduct | 5 | `CODE_OF_CONDUCT*`, `CONDUCT*` |
| Documentation directory | 10 | `docs/`, `doc/`, or `documentation/` |
| Repository description | 10 | `snapshot.repository.description` |
| Homepage | 5 | `snapshot.repository.homepage` |

Each component scores 100 when evidence is present and 0 when it is not. File
components require a collected file tree. If the tree is unavailable, the
factor falls below the availability threshold and is excluded instead of being
scored as zero.

A missing path means evidence was not found; it is not proof that the file does
not exist elsewhere.

Confidence = availability × (tree truncated ? 0.7 : 1.0) × 100.

### 4.4 Testing and CI Evidence (20%)

| Component | Weight | Detection |
| --- | --- | --- |
| Test files or directories | 30 | Language-aware test file patterns; 60 points if only directories are present |
| Test configuration | 10 | `jest.config.*`, `vitest.config.*`, `pytest.ini`, `phpunit.xml`, and similar |
| GitHub Actions | 25 | `.github/workflows/*.yml` or `*.yaml` |
| Other CI | 10 | GitLab CI, CircleCI, Travis, AppVeyor, Azure Pipelines, Buildkite, Drone, Jenkins |
| Coverage configuration | 10 | `.nycrc`, `.coveragerc`, Codecov/Coveralls, and similar |
| Lint configuration | 8 | ESLint, Biome, Ruff, Flake8, Pylint, RuboCop, and similar |
| Type-check configuration | 7 | `tsconfig*.json`, `jsconfig.json`, mypy, pyright, Flow |

The factor is available only when a file tree was collected. Confidence =
availability × (tree truncated ? 0.7 : 1.0) × 100.

Presence of tests or workflows is **evidence availability only**. The model
never claims tests pass or CI succeeds.

### 4.5 Developer Community (15%)

| Component | Weight | Score |
| --- | --- | --- |
| Contributor breadth | 35 | `min(100, contributorCount / 10 × 100)` |
| Contributor distribution | 30 | `clamp((1 - topContributorShare) / 0.8 × 100, 0, 100)` |
| Repeated participation | 15 | `min(100, contributorsWithAtLeast5Contributions / 3 × 100)` |
| Popularity | 20 | Log-scaled stars (70%) and forks (30%) |

Popularity targets are 10,000 stars and 1,000 forks. Popularity is capped at
20% of this factor, which is 3% of the overall model. This keeps stars and forks
from acting as a proxy for maintenance, documentation, or test quality.

The factor is available only when contributor data was collected. Popularity
alone is not sufficient evidence.

Confidence = availability × (contributors truncated ? 0.7 : 1.0) × 100.

---

## 5. Recommendations

Recommendations are generated deterministically from observed evidence. Every
recommendation has:

- `id` — stable identifier
- `priority` — `critical`, `high`, `medium`, `low`, or `informational`
- `category` — `model`, `data`, `activity`, `maintenance`, `documentation`,
  `testing`, or `community`
- `title`, `description`, `reason`
- `evidence` — one or more observed values or collection warnings

Recommendations are sorted by priority (critical first) and then by `id`.

File-based recommendations are only generated when the file tree was collected.
If the tree was unavailable, the engine emits a single data recommendation and
does not claim that README, tests, or CI files are missing.

Special cases:

- Zero available factors → `critical` insufficient-evidence recommendation.
- Coverage below 40% → `high` low-coverage recommendation.
- Partial coverage → `low` partial-coverage recommendation.
- Fallback collection warning `tree_unavailable` → one `high` data
  recommendation covering both documentation and testing.

---

## 6. Example reports

These examples use the default fixture snapshots and model `1.0.0`.

### High confidence / high score

A repository with dense recent commits, complete documentation, tests, CI,
coverage, lint, and type-check configuration, plus ten balanced contributors:

| Field | Example |
| --- | --- |
| Overall score | ≈ 99.75 |
| Label | `excellent` |
| Coverage | 100% |
| Confidence | 100% |
| Available factors | 5 of 5 |

### Medium score / full coverage

The default fixture snapshot (one recent commit, README and LICENSE via
indicators, test directory but no recognised test files, one contributor):

| Field | Example |
| --- | --- |
| Overall score | 54.6 |
| Label | `needs-improvement` |
| Coverage | 100% |
| Confidence | 95% |
| Available factors | 5 of 5 |

### Low coverage

A snapshot with no commit history but a collected tree and contributors:

| Field | Example |
| --- | --- |
| Overall score | re-normalized over 75% of the model |
| Coverage | 75% |
| Confidence | scaled by 0.75 |
| Available factors | 4 of 5 (activity unavailable) |

### Insufficient evidence

A snapshot with no commits, no tree entries, no contributors, and no usable
maintenance metadata:

| Field | Example |
| --- | --- |
| Overall score | `null` |
| Label | `insufficient` |
| Coverage | 0% |
| Confidence | 0% |
| Available factors | 0 of 5 |

The report still contains factor explanations, evidence statuses, limitations,
and a critical recommendation.

---

## 7. Determinism

Given the same snapshot and options, the model produces the same JSON report.
The only optional time input is `now`; when omitted, `snapshot.analyzedAt` is
used. No randomness, network access, clocks, locale-dependent formatting, or
external state participate in scoring.

`tests/scoring-golden.test.ts` compares the full report for the default fixture
snapshot against `tests/fixtures/scoring/golden-report.json`.
