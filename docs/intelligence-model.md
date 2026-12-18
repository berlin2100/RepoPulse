# Intelligence Model (Phase 5.1)

This document describes the **additive intelligence extensions** introduced in Phase 5.1 for RepoPulse. These extensions are designed to be evidence-based, deterministic, and conservative. They do not change the scoring model version or the existing five-factor scoring weights.

## Scope and purpose

Phase 5.1 adds:

- **Code-quality observations**: structural and metadata observations derived from the collected repository snapshot and existing metrics.
- **Repository risk assessment**: a conservative, deterministic risk view across a small set of categories.
- **Recommendation prioritization metadata**: optional fields to support deterministic UI/API prioritization without changing existing required recommendation fields.

These outputs are **not** proofs of code quality, test correctness, CI success, runtime behavior, or security posture beyond what the underlying evidence supports.

## Code-quality observations

Code-quality observations are produced by a pure extractor that consumes only data already present in `RepositorySnapshotDTO` and `RepositoryMetrics`.

### What is observed

Typical observation groups include:

- Language composition summary (from snapshot language statistics).
- Structure hints (e.g., presence of common directories such as `src/`, `tests`/`test/`, documentation directories) and tree truncation indicators.
- Project manifest and package-root inventory (Phase 5.4.1), derived from recognized manifest paths at any depth.
- Tooling/config presence hints (e.g., package manifests, TypeScript config, CI workflow files, common test/lint/type-check config files) derived from existing tree/indicator signals.
- Maintainability-related structural signals labeled as observations/inferences (e.g., tree completeness, observed file tree size, monorepo/workspace hints).

### Project manifest and package roots (Phase 5.4.1)

The `structure.packageRoots` observation is a deterministic, path-only inventory
of recognized project/package manifests in the collected file tree. It is
emitted with status `present`, `missing`, or `unavailable`.

**What is counted.** A package root is any directory containing at least one
recognized manifest. The repository root is represented as `""` internally and
displayed as `.`. Multiple manifests in one directory count as one package root;
different directories count as distinct roots. The observation value is the
number of distinct package roots. Total manifests and package roots are tracked
separately, and per-ecosystem counts are distinct package-root counts, not file
counts.

Recognized ecosystem files (case-insensitive basenames):

| Ecosystem | Recognized manifests |
|---|---|
| Node.js | `package.json` |
| Python | `pyproject.toml`, `setup.py`, `setup.cfg`, `Pipfile`, `requirements.txt` |
| Go | `go.mod` |
| Rust | `Cargo.toml` |
| JVM | `pom.xml`, `build.gradle`, `build.gradle.kts`, `settings.gradle`, `settings.gradle.kts` |
| .NET | `*.csproj`, `*.fsproj`, `*.vbproj` |
| Ruby | `Gemfile`, `*.gemspec` |
| PHP | `composer.json` |
| Swift | `Package.swift` |
| Dart | `pubspec.yaml` |
| Elixir | `mix.exs` |
| C/C++ | `CMakeLists.txt`, `conanfile.txt`, `conanfile.py`, `vcpkg.json` |
| Scala | `build.sbt` |
| Clojure | `deps.edn`, `project.clj` |
| R | `DESCRIPTION` |
| Julia | `Project.toml` |
| Haskell | `*.cabal`, `stack.yaml` |

Some entries are package metadata or build configuration rather than strict
dependency declarations. The observation therefore reports structural inventory
evidence, not dependency analysis.

**Excluded paths.** Paths containing any of these complete directory segments
are ignored (case-insensitive, never substring matching): `node_modules`,
`.git`, `vendor`, `third_party`, `bower_components`, `.venv`, `venv`,
`__pycache__`, `.tox`, `dist`, `build`, `out`, `target`, `.next`, `.nuxt`,
`.cache`. A directory such as `build-tools/` or `targeting/` is not excluded.
These exclusions can hide legitimate packages in unusual layouts.

Lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `Cargo.lock`,
`composer.lock`, `Gemfile.lock`, and equivalents) and generic solution files
(`*.sln`) are deliberately not counted as package roots.

**Interpretation.** Manifest presence is structural evidence only. The
observation does not evaluate dependency health, vulnerability status,
dependency freshness, or build success. When the tree is truncated, the result
is explicitly described as an observed lower bound. Under existing snapshot
semantics, an empty tree is treated as unavailable rather than as a reliable
empty repository; the observation reports `unavailable` in that case and does
not claim the repository has no manifests.

**Not part of scoring or history.** The inventory is not passed to factors,
risks, or recommendations, and it does not change any score, threshold, label,
coverage, confidence, or model version. It is produced for current reports only;
history records do not store code-quality observations, so it is not available
from stored historical trends.


### Evidence and status semantics

Each observation includes a clear status (for example: present, missing, unavailable, informational) and an explanatory note. Observations must not be interpreted as quality judgments.

### Explicit limitations

- File/path-name presence does not imply code quality.
- Observed test/config files do not imply tests pass or coverage is adequate.
- CI workflow presence does not imply CI is successful or comprehensive.
- Tree truncation or missing tree data can hide relevant files; such cases are reported, not inferred away.
- Any "monorepo/workspace hint" is inferred from limited signals and is not definitive.
- The manifest inventory's allow-list and directory exclusions are finite; niche ecosystems or atypical layouts may be missed, and fixtures/examples may be counted.

## Repository risk assessment

Phase 5.1 introduces a conservative risk assessment (`risks`) computed from existing metrics and evidence.

### Initial risk categories

The initial set includes:

- `maintenanceRisk`
- `activityRisk`
- `testingCiRisk`
- `documentationRisk`
- `communityBusFactorSignal`

A category is included when there is sufficient basis to emit an item; otherwise results are marked cautiously (often `unknown`) with explicit rationale.

### Risk item structure

Each risk item includes (conceptually):

- Stable identifier and category.
- Level: `low`, `moderate`, `high`, or `unknown`.
- Short title.
- Evidence-linked rationale entries.
- Structured evidence references aligned with existing evidence conventions.
- Confidence (0–100) following existing project conventions.
- Data availability: `sufficient`, `partial`, or `unavailable`.
- `inferred` flag indicating whether the signal is inferred rather than directly verified.

### Conservative rules (examples)

- A missing README increases documentation-related risk signals in a bounded way but does **not** automatically imply high overall repository risk.
- A low contributor count is reported as a **contributor concentration signal** only; it is not presented as proof of a bus-factor problem.
- Tree-based testing/CI indicators indicate presence only; they are not proof that tests pass or CI succeeds.
- Old commit timestamps are interpreted relative to collected windows/history; truncation and incomplete history produce cautious levels.
- When data is incomplete or unavailable, risk levels default to cautious outcomes (often `unknown`) rather than assuming worst case without evidence.
- Dependency/security supply-chain risk claims are **out of scope** for Phase 5.1 unless trustworthy, implemented data sources exist.

### Determinism

Risk assessment is deterministic for the same inputs and metric extraction configuration.

## Recommendation prioritization (additive)

Existing recommendations remain required and backward compatible. Phase 5.1 may add optional fields such as:

- `severity`: `info | low | medium | high` (qualitative UI aid)
- `category` (existing field, retained)
- `priorityRank`: deterministic ordering key (lower values sort earlier)
- `evidenceIds`: optional stable identifiers linking recommendations to evidence items

### Derivation rules

- `severity` is derived deterministically from the existing `priority` level (for example, critical/high map to high severity; medium to medium; low to low; informational to info).
- `priorityRank` mirrors the existing priority ordering used by the recommendation builder.
- Ordering is deterministic: primary by priority rank, then by category, then by recommendation id (stable tie-breakers).
- Recommendations are not generated from unavailable evidence.
- Duplicate recommendations are avoided by existing builder rules.

No arbitrary undocumented priority numbers are introduced.

## Versioning and backward compatibility

- `SCORING_MODEL_VERSION` and existing scoring weights/thresholds/labels remain unchanged by Phase 5.1.
- New intelligence fields are **optional/additive** in DTOs where applicable.
- Older clients that ignore new fields continue to function.
- Runtime validation should accept both older payload shapes and new optional fields.

If a separate intelligence extensions version is introduced in documentation, it is descriptive only unless explicitly versioned in schemas in a future phase.

## Non-goals (Phase 5.1)

- No historical trend analysis.
- No new mandatory GitHub API collection endpoints.
- No browser-side scoring or intelligence computation.
- No dependency vulnerability/supply-chain scoring without trustworthy integrated data sources.
- No claims of measured code complexity, test coverage percentages, or CI pass/fail results from tree/name heuristics alone.

---

## Separation from Dependency Intelligence (Phase 5.6.1)

Phase 5.6.1 introduces a separate `DependencyIntelligenceDTO` surface via
`POST /api/dependencies` and the `repopulse dependencies` CLI command. It is
**distinct** from the Phase 5.1/5.4.1 intelligence extensions in several ways:

| Aspect | Phase 5.1 Intelligence (`RepositoryIntelligenceReportDTO`) | Phase 5.6.1 Dependency Intelligence (`DependencyIntelligenceDTO`) |
| --- | --- | --- |
| **Data source** | Derived from `RepositorySnapshotDTO` + `RepositoryMetrics` | Derived from collected tree paths + Git Blobs retrieval of manifest content |
| **Manifest recognition** | Wider allowlist (16 ecosystems, many manifest types) for path-only inventory | Exactly 4 supported basenames: `package.json`, `composer.json`, `go.mod`, `requirements.txt` |
| **Output** | Structural inventory (`structure.packageRoots`) — counts only, no content | Declarative dependency declarations (name, group, constraint) with bounded parsing |
| **Scoring impact** | None (additive observations/risks only) | None (separate DTO, not passed to scoring) |
| **History/trends** | Not persisted in history records | Not persisted; no history or trends endpoint |
| **Dashboard** | Rendered in `RiskSection`, `CodeQualitySection`, `TrendsSection` | Rendered separately in `DependencySection` (declarative evidence only) |
| **Schema version** | Part of `RepositoryIntelligenceReportDTO` (no separate version) | `DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION = "1.0"` |

The Phase 5.4.1 `structure.packageRoots` observation is a **path-only** inventory
with a wider recognized-file allowlist. It does **not** parse manifest content,
extract declarations, or apply the parser/collection limits of Dependency
Intelligence. The two surfaces serve different purposes:

- `structure.packageRoots`: "What manifest files exist in the tree?" (structural)
- `DependencyIntelligenceDTO`: "What dependency declarations do supported manifests contain?" (declarative content)

They are intentionally not merged and operate on different DTOs, endpoints, and
collection pipelines. See [dependency-intelligence.md](dependency-intelligence.md)
for the complete Dependency Intelligence contract, limits, and security model.
