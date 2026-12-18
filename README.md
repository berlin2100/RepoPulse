# RepoPulse

**GitHub repository intelligence and analytics (Bun + TypeScript)**

RepoPulse turns public GitHub repository data into explainable, comparable insights through a monorepo that includes an HTTP API, a command-line interface, and a web dashboard. The project is designed to be lightweight, testable offline, and transparent about scoring limitations.

> **Current status:** Version **0.6.0** (runtime phase metadata: Phase **5**). Public repository metadata, languages, recent commits, contributors, file trees, and project indicators are collected and normalized into typed snapshots. A deterministic, versioned health scoring model (**1.0.0**) produces explainable reports with five weighted factors, coverage, confidence, and evidence-backed recommendations. Multi-repository comparison (2–5 repositories) and local score history (versioned JSON) are available via API, CLI, and dashboard UI. Dependency Intelligence is implemented for four manifest formats via `POST /api/dependencies`, the `repopulse dependencies` CLI, and a dedicated dashboard section (declarative constraints only; not part of scoring, history, comparison, or trends). Runtime version/phase metadata is aligned to `0.6.0` / Phase 5. PWA installability/offline mode is planned for a later phase; authentication and private repositories are not implemented.

---

## Key features

- **Deterministic health scoring** (model `1.0.0`): five fixed factors (Development Activity 25%, Maintenance 20%, Documentation 20%, Testing and CI Evidence 20%, Developer Community 15%), coverage and confidence reported separately, no silent zeroing of missing evidence.
- **Explainable reports**: factor scores, strengths, weaknesses, recommendations, and limitations included in API/CLI outputs.
- **Repository comparison**: compare 2–5 repositories with the same scoring model, competition ranking when comparable, warnings for model mismatch and coverage gaps, partial-failure support.
- **Score history**: local, versioned JSON history (`data/history/repository-history-v1/`), atomic writes, bounded retention, deduplication, and history queries by date range/limit.
- **Dependency Intelligence** (declarative evidence): bounded discovery and parsing for `package.json`, `composer.json`, `go.mod`, and `requirements.txt`, with explicit status/limit/null/truncation semantics and credential-bearing value omission. It is separate from scoring, comparison, and history/trends; the dashboard presents it in its own dedicated evidence section via `POST /api/dependencies`; see [docs/dependency-intelligence.md](docs/dependency-intelligence.md).
- **HTTP API**: health, analyze, score, compare, history, trends, and dependencies endpoints with validation and structured error envelopes.
- **CLI**: `analyze`, `score`, `compare`, `history`, `trends`, and `dependencies` commands with human, JSON, and file output options (the default `dependencies` command calls the HTTP API and requires the API server).
- **Web dashboard**: repository search/analysis UI plus comparison, history, and declarative Dependency Intelligence sections (dashboard logic runs in the browser; scoring runs on the server/CLI only; Dependency Intelligence renders server-validated manifest evidence without dependency risk scoring).

---

## Architecture overview

RepoPulse is a Bun workspace monorepo:

```text
apps/
  web/        Dashboard shell (HTML/CSS/TypeScript), no scoring logic in the browser
  server/     HTTP API (routing, validation, error mapping)
  cli/        Terminal interface
packages/
  shared/     DTOs, constants, validation utilities
  github/     GitHub REST client, collectors, caching, normalization
  core/       Metric extraction from snapshots
  scoring/    Scoring model, recommendations, report assembly
  comparison/ Comparison builder and orchestration
  history/    Versioned JSON history storage
  dependencies/ Bounded dependency manifest discovery, parsing, and collection
tests/        Offline test suite (Bun)
docs/         Documentation and reports
```

Design principles:

- Browser/UI code never recomputes scores.
- The trusted API server and CLI processes are the only processes that read `GITHUB_TOKEN` from the environment; browser code must never read, receive, or bundle it.
- Deterministic outputs for identical inputs (given the same upstream data and model version).

See [ARCHITECTURE.md](ARCHITECTURE.md) for details.

---

## Technology stack

- **Runtime/tooling:** Bun (workspaces), TypeScript (strict)
- **Server:** Bun HTTP server (`apps/server`)
- **Web:** Static assets + TypeScript (development server via Bun)
- **Storage:** Local JSON files for history (no database required for current scope)
- **Tests:** `bun test` (offline), with fixtures and integration-style tests for API/CLI/web helpers

---

## Requirements

- [Bun](https://bun.sh/) **1.2 or newer** (validated with Bun 1.4.5 in development)
- Git
- No Node.js or npm runtime is required (Bun-first project)

Optional environment configuration is documented in [docs/environment.md](docs/environment.md) and `.env.example`.

---

## Installation and usage

```bash
# Install dependencies
bun install

# Type-check and run the full offline test suite
bun run check
```

### Run the API

```bash
# Optional: set a GitHub token for higher rate limits
cp .env.example .env

# Start the API (default: http://localhost:8787)
bun run dev:server
```

### Run the web dashboard (development)

```bash
# In another terminal
bun run dev:web
# Open http://localhost:3000
```

If you use the dev web proxy, set `API_BASE_URL` to your API origin (for example `http://localhost:8787`) as described in [docs/web-api-integration.md](docs/web-api-integration.md).

### Network exposure and bind safety

- The API binds to `localhost` by default. `REPOPULSE_HOST` can rebind it to a
  network interface, and `REPOPULSE_ALLOWED_HOSTS` must then include the
  hostname clients use.
- The Host allowlist (`localhost`, `127.0.0.1`, `::1`, plus configured names) is
  a request-routing and DNS-rebinding guard. It is **not authentication** and
  **not a network access-control mechanism**.
- Binding to `0.0.0.0`, `::`, or a public interface exposes an unauthenticated
  API unless external network controls are configured. RepoPulse does not
  implement authentication or private repositories.
- The development web proxy is loopback-only by design and deliberately ignores
  `REPOPULSE_ALLOWED_HOSTS`. Keep it local-only unless its exposure model is
  explicitly reviewed.
- `NODE_ENV=production` is recommended for non-local operation, but it does not
  replace authentication or network restrictions. RepoPulse is **not** claimed
  to be safe for direct public exposure.
- The expected browser deployment model is same-origin: serve the dashboard and
  API from one origin. RepoPulse adds no `Access-Control-Allow-*` headers and
  does not enable permissive CORS, so cross-origin browser access is not
  supported by default.

---

## CLI examples

```bash
# Analyze a repository (human output)
bun run cli -- analyze owner/repository

# Analyze from a GitHub URL (JSON)
bun run cli -- analyze https://github.com/owner/repository --json

# Score a repository and save JSON output
bun run cli -- score owner/repository --output score.json

# Compare 2–5 repositories
bun run cli -- compare owner/repo1 owner/repo2 owner/repo3

# Read stored history (limit and date range supported)
bun run cli -- history owner/repository --limit 20 --from 2026-01-01 --to 2026-12-31 --json

# Inspect declared dependency manifests (calls POST /api/dependencies; requires the API server)
bun run cli -- dependencies owner/repository --json
```

Additional flags: `--force` to overwrite output files, `--help` for command usage.
The default `dependencies` command uses `API_BASE_URL` (default
`http://localhost:8787`) and requires the RepoPulse API server to be running.

---

## API overview

Base URL (local): `http://localhost:8787`

- `GET /health` — service metadata
- `POST /api/analyze` — normalized repository snapshot (body: `{ "repository": "owner/name" | "https://github.com/..." }`)
- `POST /api/score` — deterministic health report (same input shape)
- `POST /api/compare` — compare 2–5 repositories (`{ "repositories": [...] }`)
- `GET /api/history/:owner/:repo` — stored history (`limit`, `from`, `to` query params)
- `GET /api/trends/:owner/:repo` — derived historical trends from stored history
- `POST /api/dependencies` — bounded declarative dependency-manifest evidence (same repository body shape; see [docs/dependency-intelligence.md](docs/dependency-intelligence.md))

Example requests:

```bash
curl http://localhost:8787/health

curl -X POST http://localhost:8787/api/analyze \
  -H 'content-type: application/json' \
  -d '{"repository":"colinhacks/zod"}'

curl -X POST http://localhost:8787/api/score \
  -H 'content-type: application/json' \
  -d '{"repository":"colinhacks/zod"}'

curl -X POST http://localhost:8787/api/compare \
  -H 'content-type: application/json' \
  -d '{"repositories":["colinhacks/zod","facebook/react"]}'

curl 'http://localhost:8787/api/history/colinhacks/zod?limit=20'

curl -X POST http://localhost:8787/api/dependencies \
  -H 'content-type: application/json' \
  -d '{"repository":"colinhacks/zod"}'
```

Request bodies are limited (see server behavior). Error responses use a structured JSON envelope. For full contracts and proxy notes, see [docs/web-api-integration.md](docs/web-api-integration.md).

---

## Scoring model summary

- **Model version:** `1.0.0` (fixed weights and factor definitions)
- **Factors:** Development Activity, Maintenance, Documentation, Testing and CI Evidence, Developer Community
- **Missing evidence:** excluded from the weighted denominator when a factor is unavailable; the model does not treat missing data as zero.
- **Coverage vs confidence:** reported separately from the overall score.
- **Popularity:** capped in influence (stars are not a primary quality proxy).
- **Archived repositories:** treated as intentionally frozen context, not automatically defective.

Details: [docs/scoring-model.md](docs/scoring-model.md), [docs/metrics-reference.md](docs/metrics-reference.md), [docs/scoring-limitations.md](docs/scoring-limitations.md).

---

## Historical tracking and repository comparison

- **Comparison:** validates each repository, rejects duplicates (case-insensitive), allows partial failures in responses, ranks only comparable reliable scores (same model version, sufficient evidence), uses competition ranking for ties, and emits warnings for model incompatibility or large coverage gaps. No new scoring formula is introduced.
- **History:** stored under `data/` (gitignored by default in typical setups), versioned schema `repository-history-v1`, atomic writes with per-file queuing, bounded retention (up to 500 records per repository), corruption/unsupported files preserved with backups, deduplication of identical latest content, and queries return chronological records with optional limits and date filters.

Details: [docs/comparison.md](docs/comparison.md), [docs/history-storage.md](docs/history-storage.md).

---

## Testing and quality status

- Run locally: `bun run check` (type-check + full test suite)
- Previously verified baseline (last verification run in this repository): **772 tests passed, 0 failed, 4,349 expect() calls across 51 test files** (exact results depend on your environment and test run)
- Tests are designed to run offline; GitHub API behavior is covered via mocks/fixtures where applicable

---

## Project roadmap

High-level phases are tracked in [ROADMAP.md](ROADMAP.md). Phase 4 (comparison and history) and Phase 5.6.1 Dependency Intelligence API/CLI plus its dashboard section are implemented in the current codebase (`0.6.0`). Later phases (for example PWA/offline enhancements) remain planned unless stated otherwise in the roadmap.

---

## Project Reports & Engineering History

Engineering and verification reports are archived under [`docs/reports/`](docs/reports/). The table below lists reports that are present in this repository.

| Report | Scope | Status |
| --- | --- | --- |
| [Phase 0 Implementation Report](docs/reports/Phase-00-Implementation-Report.md) | Initial setup and foundations | Archived |
| [Phase 1 Implementation Report](docs/reports/Phase-01-Implementation-Report.md) | Core scaffolding and baseline features | Archived |
| [Phase 2 Implementation Report](docs/reports/Phase-02-Implementation-Report.md) | Scoring and intelligence foundations | Archived |
| [Phase 3 Implementation Report](docs/reports/Phase-03-Implementation-Report.md) | API/product surface work | Archived |
| [Phase 3.1 Verification Report](docs/reports/Phase-03.1-Verification-Report.md) | Verification of Phase 3 deliverables | Archived |
| [Phase 3.2 Implementation Report](docs/reports/Phase-03.2-Implementation-Report.md) | Phase 3.2 implementation work | Archived |
| [Phase 4 Implementation Report](docs/reports/Phase-04-Implementation-Report.md) | Comparison and history implementation | Archived |
| [Phase 4.1 Verification Report](docs/reports/Phase-04.1-Verification-Report.md) | Verification and reconciliation for Phase 4 | Archived |
| [Phase 4.2 Verification Report](docs/reports/Phase-04.2-Verification-Report.md) | Persistence and runtime validation (Phase 4.2) | Archived |
| [Phase 4.3 Verification Report](docs/reports/Phase-04.3-Verification-Report.md) | Repository integrity, documentation, and browser verification (Phase 4.3) | Archived |
| [Phase 4.4 Verification Report](docs/reports/Phase-04.4-Verification-Report.md) | Publishing readiness and final audit (Phase 4.4) | Archived |
| [Phase 4.5 Security Audit Report](docs/reports/Phase-04.5-Security-Audit-Report.md) | Documentation privacy and security audit (Phase 4.5) | Archived |
| [Phase 4.5.1 Remediation Report](docs/reports/Phase-04.5.1-Remediation-Report.md) | Documentation privacy remediation (Phase 4.5.1) | Archived |

If additional historical reports exist only outside this repository (for example in local download folders), they are not linked here unless copied into `docs/reports/`.

---

## Documentation index

- [ARCHITECTURE.md](ARCHITECTURE.md)
- [ROADMAP.md](ROADMAP.md)
- [docs/scoring-model.md](docs/scoring-model.md)
- [docs/metrics-reference.md](docs/metrics-reference.md)
- [docs/scoring-limitations.md](docs/scoring-limitations.md)
- [docs/github-api.md](docs/github-api.md)
- [docs/data-model.md](docs/data-model.md)
- [docs/dependency-intelligence.md](docs/dependency-intelligence.md)
- [docs/comparison.md](docs/comparison.md)
- [docs/history-storage.md](docs/history-storage.md)
- [docs/historical-intelligence.md](docs/historical-intelligence.md)
- [docs/web-api-integration.md](docs/web-api-integration.md)
- [docs/environment.md](docs/environment.md)
- [CONTRIBUTING.md](CONTRIBUTING.md)
- [CHANGELOG.md](CHANGELOG.md)

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development workflow, coding standards, and testing expectations.

## License

See [LICENSE](LICENSE) for license terms.
