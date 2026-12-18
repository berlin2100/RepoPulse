# Metrics Reference

This reference lists every observation the RepoPulse scoring engine extracts
from a `RepositorySnapshotDTO`, where it comes from, and how it is used. It
describes model version `1.0.0`.

Metric extraction lives in `packages/core/src/metrics.ts`. Evidence detectors
live in `packages/core/src/tree-evidence.ts`.

---

## 1. Time and windows

| Input | Source | Notes |
| --- | --- | --- |
| `analyzedAtMs` | `snapshot.analyzedAt` | Default reference time |
| `nowMs` | `options.now` or `analyzedAtMs` | Injected clock for tests |
| `recentWindowDays` | options / `SCORING_RECENT_WINDOW_DAYS` | Default 30 |
| `midWindowDays` | options / `SCORING_MID_WINDOW_DAYS` | Default 90 |
| `longWindowDays` | options / `SCORING_LONG_WINDOW_DAYS` | Default 365 |
| `consistencyWindowDays` | options / `SCORING_CONSISTENCY_WINDOW_DAYS` | Default 84 |
| `staleAfterDays` | options / `SCORING_STALE_AFTER_DAYS` | Default 180 |

All ages are whole-day decimals, clamped at zero and rounded to two decimals.
Invalid or missing dates are ignored rather than treated as very old.

---

## 2. Commit metrics

Source: `snapshot.commits[]`, using the normalized `date` field (committer date
when available, otherwise author date).

| Metric | Definition | Used by |
| --- | --- | --- |
| `collectedCommitCount` | Number of commit entries | Coverage notes |
| `datedCommitCount` | Commit entries with a parseable date | Availability |
| `newestCommitDate` | ISO date of the newest usable commit | Evidence |
| `newestCommitAgeDays` | `now - newest` in days | Activity recency |
| `oldestCommitAgeDays` | `now - oldest` in days | Context |
| `historySpanDays` | `newest - oldest` in days | Context |
| `recentCommitCount` | Commits within `recentWindowDays` | Activity frequency |
| `midCommitCount` | Commits within `midWindowDays` | Context |
| `longCommitCount` | Commits within `longWindowDays` | Context |
| `activeWeeks` | Distinct 7-day buckets inside `consistencyWindowDays` | Activity consistency |
| `consistencyWindowWeeks` | `floor(consistencyWindowDays / 7)`, minimum 1 | Activity consistency |
| `truncated` | `commits_truncated` collection warning present | Activity confidence |

Development activity is unavailable when `datedCommitCount` is zero.

---

## 3. Maintenance metrics

Source: `snapshot.repository`.

| Metric | Source field | Notes |
| --- | --- | --- |
| `archived` | `archived === true` | Skips recency components |
| `disabled` | `disabled` | `null` means unknown |
| `hasDefaultBranch` | `defaultBranch` | Non-empty string |
| `pushedAt` | `pushedAt` | ISO string or `null` |
| `updatedAt` | `updatedAt` | ISO string or `null` |
| `pushedAgeDays` | derived | Decimal days |
| `updatedAgeDays` | derived | Decimal days |
| `createdAgeDays` | `createdAt` | Context only |
| `stale` | derived | `!archived && pushedAge > staleAfterDays` |
| `openIssuesCount` | `openIssuesCount` | Reported, not scored |

No maintenance value is invented when a field is `null`.

---

## 4. Documentation metrics

Sources: `snapshot.indicators`, `snapshot.fileTree.entries`, and repository
metadata.

| Metric | Detection |
| --- | --- |
| `readmePresent` / `readmeFiles` | `indicators.readme` plus root `README*` |
| `licensePresent` / `licenseFiles` | `indicators.license` plus root `LICENSE*`, `LICENCE*`, `COPYING*` |
| `contributionGuides` | `CONTRIBUTING`, `CONTRIBUTING.md`, `.rst`, `.txt` |
| `changelogs` | `CHANGELOG*`, `CHANGES.md`, `HISTORY*`, `NEWS.md`, `RELEASES.md` |
| `securityPolicies` | `SECURITY`, `SECURITY.md`, `.rst`, `.txt` |
| `codeOfConducts` | `CODE_OF_CONDUCT*`, `CODE-OF-CONDUCT.md`, `CONDUCT.md` |
| `documentationDirectories` | First path segment `docs`, `doc`, or `documentation` |
| `descriptionPresent` | Non-empty `repository.description` |
| `homepagePresent` | Non-empty `repository.homepage` |

Detection is case-insensitive for file basenames. Only collected paths are
inspected; file contents are never downloaded.

`treeAvailable` is false when a `tree_unavailable` warning is present or the
snapshot contains no tree entries. `treeTruncated` mirrors
`fileTree.truncated`.

---

## 5. Testing and CI metrics

Source: `snapshot.fileTree.entries` and `snapshot.indicators`.

| Metric | Detection |
| --- | --- |
| `testFiles` | Language-aware patterns listed below |
| `testDirectories` | `indicators.testDirectories` (`test`, `tests`, `spec`, `__tests__`) |
| `testConfigFiles` | `jest.config.*`, `vitest.config.*`, `playwright.config.*`, `cypress.config.*`, `karma.conf.*`, `.mocharc*`, `pytest.ini`, `tox.ini`, `noxfile.py`, `phpunit.xml`, `mocha.opts` |
| `githubWorkflows` | `.github/workflows/*.yml` and `*.yaml` |
| `otherCiFiles` | `.gitlab-ci.yml`, `.circleci/config.yml`, `.travis.yml`, `appveyor.yml`, `azure-pipelines.yml`, `bitbucket-pipelines.yml`, `jenkinsfile`, `.drone.yml`, `.buildkite/pipeline.yml` |
| `coverageConfigFiles` | `.nycrc*`, `nyc.config.*`, `.coveragerc`, `codecov.yml`, `.codecov.yml`, `.coveralls.yml`, `coveralls.yml`, `tarpaulin.toml` |
| `lintConfigFiles` | `.eslintrc*`, `eslint.config.*`, `biome.json*`, `.stylelintrc*`, `stylelint.config.*`, `.flake8`, `ruff.toml`, `.pylintrc`, `pylintrc`, `.rubocop.yml*`, `.golangci.yml*` |
| `typecheckConfigFiles` | `tsconfig*.json`, `jsconfig.json`, `.mypy.ini`, `mypy.ini`, `pyrightconfig.json`, `.flowconfig` |

Test file patterns:

| Language | Patterns |
| --- | --- |
| JavaScript / TypeScript | `*.test.*`, `*.spec.*` with `js`, `jsx`, `ts`, `tsx`, `mjs`, `cjs`, `mts`, `cts` |
| Go | `*_test.go` |
| Python | `test_*.py`, `*_test.py` |
| Ruby | `*_spec.rb` |
| JVM | `*Test.java`, `*Tests.java`, and Kotlin/Scala equivalents |
| .NET | `*Test.cs`, `*Tests.cs` |
| PHP | `*test.php` |

Presence means evidence was observed. It does not prove tests pass or CI
succeeds.

---

## 6. Community metrics

Source: `snapshot.contributors[]` and popularity fields on
`snapshot.repository`.

| Metric | Definition |
| --- | --- |
| `contributorCount` | Distinct usernames, case-insensitive |
| `totalContributions` | Sum of non-negative contribution counts |
| `topContributorShare` | Highest contribution count / total, rounded to two decimals |
| `activeContributors` | Contributors with at least 5 collected contributions |
| `truncated` | `contributors_truncated` collection warning present |
| `stars` | `repository.stargazersCount` |
| `forks` | `repository.forksCount` |
| `watchers` | `repository.watchersCount` (reported, not scored) |

When total contributions are zero but contributors exist,
`topContributorShare = 1 / contributorCount`. Duplicate usernames are merged by
keeping the higher contribution count.

Popularity uses a logarithmic scale so very large repositories do not dominate:

```text
starScore = min(100, log10(stars + 1) / log10(10001) × 100)
forkScore = min(100, log10(forks + 1) / log10(1001) × 100)
popularity = starScore × 0.7 + forkScore × 0.3
```

Popularity carries 20% of the community factor (3% of the overall model).

---

## 7. Collection warnings

Warnings are preserved as `warningCodes` and surfaced in report limitations.

| Warning | Effect |
| --- | --- |
| `commits_unavailable` | Activity unavailable |
| `commits_truncated` | Activity confidence × 0.7 |
| `contributors_unavailable` | Community unavailable |
| `contributors_truncated` | Community confidence × 0.7 |
| `tree_unavailable` | Documentation and testing unavailable |
| `tree_truncated`, `tree_entry_limit` | Documentation/testing confidence × 0.7 |

Unknown warning codes are reported but do not otherwise change scoring.

---

## 8. What is deliberately not measured

- Code correctness, security vulnerabilities, or dependency freshness.
- Test pass rates, coverage percentages, or CI success.
- Issue responsiveness, review latency, or release cadence.
- Contributor demographics or organization affiliation.
- Repository age, size, or language as quality proxies.
- Private repository data or non-GitHub sources.

---

## 9. Non-scoring structural inventory (Phase 5.4.1)

`structure.packageRoots` is a code-quality observation, not a scoring metric.
It inventories recognized project/package manifests in the collected file tree,
groups them into package roots, and reports distinct roots per ecosystem. It
does not feed any factor, risk, recommendation, coverage, or confidence
calculation, and it does not change the model version.

The observation reports structural inventory evidence only. It does not evaluate
dependency health, vulnerability status, dependency freshness, or build success.
It is available in current reports only; history records do not store
code-quality observations. See `docs/intelligence-model.md` for the allow-list,
exclusions, grouping rules, and truncation semantics.
