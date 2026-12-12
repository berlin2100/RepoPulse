# Scoring Limitations

RepoPulse health scoring is a deterministic evidence model, not a verdict on
software quality. This document lists the boundaries that consumers, report
readers, and future dashboard code must respect.

**Model version:** `1.0.0`

---

## 1. Evidence is not proof

- A README, license, test file, or CI workflow is **evidence present**, not proof
  that the project is well documented, legally usable, tested, or passing CI.
- A missing path is **evidence not found**. The file may exist outside the
  collected tree, use an unrecognised name, live in another branch, or be hidden
  by truncation.
- Scores describe the collected snapshot only. They are not a substitute for
  code review, security audit, or maintainer communication.

---

## 2. Commit history is bounded

- Ingestion collects a bounded number of recent commits (default 30, configurable).
- The model treats the collected set as a sample, not complete project history.
  It never claims a repository has always been active or inactive.
- Truncated commit data lowers activity confidence but does not award points.
- Relative ages use `snapshot.analyzedAt` by default. A stale snapshot produces
  ages relative to its own analysis time, not the current wall clock.

---

## 3. Contributor data is bounded

- Contributor lists are capped by configuration and may be truncated.
- Breadth and distribution are lower bounds when truncation occurs; confidence
  is reduced accordingly.
- Contribution counts are GitHub's collected totals, not review activity,
  issue triage, design work, or community support.
- Popularity is separated from quality: stars and forks contribute at most 20%
  of the community factor (3% of the overall score).

---

## 4. File-tree evidence is incomplete by nature

- The recursive tree may be truncated by GitHub or by the local entry cap.
- Detectors use documented basenames and patterns; unusual layouts may be
  missed.
- File contents are never downloaded, so the model cannot distinguish an empty
  test file from a comprehensive suite.
- Documentation and testing factors are excluded when the tree is unavailable.
  The recommendation engine then emits a single data recommendation instead of
  claiming that specific files are missing.

---

## 5. Archived repositories

- Archived status is treated as an intentional freeze, not abandonment.
- Recency components are skipped for archived repositories; structural status
  (default branch, enabled state) is still evaluated.
- An archived repository is not automatically defective and may receive a high
  maintenance score.

---

## 6. Missing data and confidence

- A factor is excluded when less than 40% of its internal component weight has
  usable evidence.
- The overall score is re-normalized over available factors and is `null` when
  no factor is available.
- Coverage and confidence are reported separately. Low coverage must not be
  presented as a reliable score; coverage below 40% is labelled `insufficient`.
- Confidence is not a probability or statistical interval. It is a bounded
  data-quality indicator derived from factor availability and truncation.

---

## 7. Recommendations are bounded

- Recommendations are generated only from observed evidence or explicit
  collection warnings.
- They are deterministic and sorted by priority, not personalized advice.
- They do not estimate effort, cost, or impact.
- They do not guarantee that following them will improve the score by a specific
  amount.

---

## 8. Model scope

- No external AI service, paid ranking, or non-GitHub data source is used.
- No machine learning is involved.
- No cross-repository calibration or percentile ranking exists in model
  `1.0.0`; scores are comparable only under the same model version and similar
  data coverage.
- Repository age, size, language, and popularity are not treated as overall
  quality proxies.
- The model does not evaluate code security, dependency vulnerabilities, license
  compatibility, or legal risk.

---

## 9. Data freshness

- Scores reflect the snapshot timestamp, not live GitHub state.
- A later analysis may produce a different score even for an unchanged
  repository because commit ages, contributor counts, and metadata change.
- Reports should display `analyzedAt`, `scoringModelVersion`, coverage, and
  confidence together with the score.

---

## 10. Correct interpretation

Use the report as a structured starting point:

1. Check coverage and confidence before trusting the overall score.
2. Read factor evidence and explanations rather than the headline alone.
3. Treat unavailable factors as unknowns, not zeros.
4. Read limitations and collection warnings.
5. Compare reports only when model versions and coverage are comparable.
