# RepoPulse — Phase 3.2: Dashboard Runtime Hardening & Acceptance Remediation

**Project:** RepoPulse — GitHub Repository Intelligence & Analytics Platform
**Phase:** 3.2 — Dashboard runtime hardening and acceptance remediation
**Date:** 2026-12-10
**Environment:** Android 11 / Termux / aarch64 · Bun 1.4.5 · TypeScript 5.9.3
**Repository:** `~/RepoPulse`
**Version:** `0.4.1` (was `0.4.0`)
**Scoring model:** `1.0.0` (unchanged)
**Reference:** `~/Downloads/RepoPulse-Phase-03.1-Verification.md`

---

## 1. Executive Summary

Phase 3.2 fixes the release-blocking dashboard defects identified in the Phase 3.1 verification while preserving the lightweight architecture. No runtime dependencies were added, no scoring or GitHub-ingestion logic was changed, and no commit/push/reset/checkout/remote operation was performed.

**Delivered:**

- Runtime validation of `RepositoryIntelligenceReportDTO` (and snapshot/health) before success is returned.
- Structured errors for malformed objects, invalid JSON, empty bodies, and unexpected content types.
- Correct `network_error` / `timeout` classification and localized Persian error rendering.
- A hardened development proxy with a bounded full-response timeout, allowlisted headers, and JSON errors for refusal, timeout, and non-JSON upstream bodies.
- A real `/health` indicator with `checking` / `connected` / `disconnected`, 30-second refresh, de-duplication, and disposal.
- Controller-level duplicate-request protection.
- A stable search control that preserves input and last query, with localized invalid-input feedback.
- Correct LTR repository identifiers and safe wrapping for long tokens.
- Server-label-driven overall score presentation; browser thresholds no longer decide overall tone or low coverage.
- The previously missing `docs/web-api-integration.md`.
- 37 new regression tests (223 → 260), all passing.

**Result:** `bun run typecheck` clean, `bun test` **260 pass / 0 fail / 986 expect calls across 22 files**, `bun run check` clean. Runtime proxy and API checks pass, including API-down JSON errors and mocked timeout/invalid-upstream behavior. Visual browser verification was **not** possible under Termux permissions and is not claimed.

---

## 2. Files Inspected

Implementation and verification were based on the actual source, not only the Phase 3.1 report:

- `apps/web/src/api/client.ts`
- `apps/web/src/api/validate.ts` (new)
- `apps/web/src/state/dashboard.ts`
- `apps/web/src/state/health.ts` (new)
- `apps/web/src/components/Dashboard.ts`
- `apps/web/src/components/Search.ts`
- `apps/web/src/components/Header.ts`
- `apps/web/src/components/ScoreSummary.ts`
- `apps/web/src/components/FactorCards.ts`
- `apps/web/src/components/Recommendations.ts`
- `apps/web/src/components/Limitations.ts`
- `apps/web/src/charts/index.ts`
- `apps/web/src/utils/helpers.ts`
- `apps/web/src/i18n/translations.ts`
- `apps/web/src/dev.ts`
- `apps/web/src/main.ts`
- `apps/web/src/score-view.ts` (preserved)
- `apps/web/styles.css`
- `apps/web/index.html`
- `apps/web/package.json`
- `apps/server/src/app.ts`
- `packages/shared/src/dto.ts`
- `packages/shared/src/index.ts`
- `packages/shared/src/env.ts`
- `packages/scoring/src/model.ts`
- `package.json`, `tsconfig.json`, `bunfig.toml`, `.env.example`
- `tests/**`, `docs/dashboard.md`, `CHANGELOG.md`, `ARCHITECTURE.md`
- Prior reports in `~/Downloads/`

---

## 3. Files Changed

### New source / docs

- `apps/web/src/api/validate.ts` — runtime contract validators.
- `apps/web/src/state/health.ts` — periodic health monitor.
- `docs/web-api-integration.md` — missing documentation created.
- `tests/web-api-client.test.ts`
- `tests/web-dashboard-state.test.ts`
- `tests/web-health.test.ts`
- `tests/web-proxy.test.ts`
- `tests/web-presentation.test.ts`

### Modified source

- `apps/web/src/api/client.ts` — validation, content-type handling, error mapping, timeout fixes.
- `apps/web/src/state/dashboard.ts` — in-flight guard, `dispose()`.
- `apps/web/src/components/Dashboard.ts` — stable search, real health state, localized errors, disposal.
- `apps/web/src/components/Search.ts` — in-place updates, validation feedback, LTR input, Enter handling.
- `apps/web/src/components/ScoreSummary.ts` — server-label-driven insufficiency, `dir="ltr"` repo name.
- `apps/web/src/components/FactorCards.ts` — centralized visual tone helper.
- `apps/web/src/charts/index.ts` — server label for gauge, shared factor tone helper.
- `apps/web/src/utils/helpers.ts` — `getScoreTone(label)`, `getFactorTone()`.
- `apps/web/src/i18n/translations.ts` — timeout / invalid-response messages.
- `apps/web/src/main.ts` — dashboard disposal on `pagehide`.
- `apps/web/src/dev.ts` — hardened proxy and testable handler factory.
- `apps/web/styles.css` — LTR identifiers, `unicode-bidi`, wrapping, overflow prevention.
- `apps/web/package.json` — version/description.

### Version and documentation

- `package.json`, `apps/server/package.json`, `apps/cli/package.json`, `packages/*/package.json` — `0.4.1`.
- `packages/shared/src/index.ts` — `PROJECT_VERSION = "0.4.1"` (phase remains `3`).
- `CHANGELOG.md` — added `[0.4.1]` and missing `[0.4.0]` entries, updated compare links.
- `.env.example` — `API_BASE_URL`, `API_PROXY_TIMEOUT_MS`.
- `ARCHITECTURE.md` — user-agent version corrected to `RepoPulse/0.4.1`.
- `docs/dashboard.md` — integration/testing/limitations updates.
- Version-expectation updates in `tests/shared.test.ts`, `tests/server.test.ts`, `tests/cli.test.ts`, `tests/github-client.test.ts`.

### Not changed

- Scoring model, weights, thresholds, labels, coverage/confidence formulas.
- GitHub ingestion, normalization, retries, rate-limit handling.
- Server API behavior (`/health`, `/api/analyze`, `/api/score`).
- Phase 2 `apps/web/src/score-view.ts` and its tests.

---

## 4. Exact Defects Fixed

| Phase 3.1 defect | Fix |
| --- | --- |
| Malformed 200 accepted as success | Runtime DTO validators; `invalid_response` error |
| Invalid JSON 200 returned `{data:null,error:null}` | Explicit JSON parse failure → structured `invalid_response` |
| Empty body accepted | `empty_response` |
| Unexpected content type trusted | Non-JSON success rejected before parsing |
| Network failure mapped to `unknown_error`/500 | Fetch failures → `network_error` / 503 |
| API-down proxy returned 50 KB HTML 500 | Proxy returns JSON `502 upstream_unavailable` |
| Header status static `connected` | Real `/health` monitor with `checking`/`connected`/`disconnected` |
| Concurrent controller requests | In-flight promise guard |
| Search state lost on re-render | Search created once; updated in place |
| Invalid input silently ignored | Localized validation message + `onInvalid` callback |
| `[dir="ltr"] .repo-name` never matched | `.repo-name` + `dir="ltr"` + `unicode-bidi: isolate` |
| Long tokens could overflow | `overflow-wrap: anywhere`, `word-break`, `min-width: 0` |
| Missing `docs/web-api-integration.md` | Created and checked against source |
| Browser duplicated overall score thresholds | Gauge/tone uses server `scoreLabel`; coverage warning uses `scoreLabel` |
| Proxy forwarded all headers / no timeout | Allowlist + bounded full-response timeout |

---

## 5. Implementation Details

### 5.1 API client (`apps/web/src/api/client.ts`, `api/validate.ts`)

- Every request receives a validator: report, snapshot, or health.
- Success path requires JSON content type, non-empty body, parseable JSON, and a matching contract.
- Report validation checks identity, availability, nullable score, enum label, coverage/confidence, factors, evidence, recommendations, strengths/weaknesses, limitations, and metadata.
- Validation does **not** re-derive scores or labels.
- Per-request `AbortController` prevents one request's timeout from aborting another.
- Errors: `network_error` (503), `timeout` (504), `aborted` (499), `invalid_response` (502), `empty_response` (502), HTTP errors preserve upstream status/code, `Retry-After` parsed.

### 5.2 Dashboard state and search

- `DashboardController` stores a single in-flight promise; immediate duplicate calls reuse it.
- Invalid input produces an `invalid_repository` state without an API call.
- Search is created once and exposes `update({ loading, error })`; it never rewrites the input value.
- Invalid submissions show `t.search.validationError` and call `onInvalid`; valid submissions clear the message and call `onSearch`.
- Enter submits through the form; loading disables the input/button.
- Error copy is selected from localized translation keys; raw API/HTML text is not shown.

### 5.3 Health indicator

- `HealthMonitor` starts in `checking`, calls `GET /health`, requires `status === "ok"`, and refreshes every 30 seconds.
- Overlapping checks are de-duplicated; errors/timeouts become `disconnected`.
- Dashboard disposes the monitor and controller on `pagehide`.
- Status changes re-render only the header, not the search control.

### 5.4 Proxy

- `/api/*` and `/health` only; static files remain unchanged.
- Forwards only `content-type` and `accept`; drops cookies/authorization.
- Timeout covers connection **and** body read (`API_PROXY_TIMEOUT_MS`, default 15000, range 100–120000).
- Non-JSON upstream responses become `502 upstream_invalid_response`.
- Connection refusal → `502 upstream_unavailable`; timeout → `504 upstream_timeout`; unknown routes preserve upstream JSON 404; `Retry-After` preserved.

### 5.5 RTL / LTR and presentation

- Repository links: `dir="ltr"`, `direction: ltr`, `unicode-bidi: isolate`, left alignment, safe wrapping.
- Evidence values remain LTR; long labels/descriptions/explanations/recommendations wrap.
- Overall tone uses server `scoreLabel`: excellent/good → positive, fair → neutral, needs-improvement/at-risk → caution, insufficient → insufficient.
- Low coverage messaging uses `scoreLabel === "insufficient"` plus a numeric score, not a browser-side `< 40` check.
- Per-factor colors use one documented visual helper because the DTO has no per-factor label.

---

## 6. Tests Added

| File | Tests | Coverage |
| --- | --- | --- |
| `tests/web-api-client.test.ts` | 13 | valid report; empty/ unexpected/ missing fields; invalid JSON; empty body; wrong content type; unreachable API; timeout; server failure; rate limit + Retry-After; valid/malformed health |
| `tests/web-dashboard-state.test.ts` | 7 | concurrent search single request; query persistence; error + retry; invalid input no call; localized validation messages |
| `tests/web-health.test.ts` | 6 | initial checking; connected; error; thrown error; non-ok payload; de-duplication; dispose |
| `tests/web-proxy.test.ts` | 7 | success; health; unavailable; timeout; HTML upstream; unknown route; Retry-After |
| `tests/web-presentation.test.ts` | 4 | server-label tones; factor visual tones; Persian/English error copy |

Total new tests: **37** (223 → 260).

---

## 7. Exact Test Results

```
$ bun test
bun test v1.4.5 (a7733435c)

 260 pass
 0 fail
 986 expect() calls
Ran 260 tests across 22 files.
```

No failures, no skipped tests reported.

---

## 8. Typecheck and Check Results

```
$ bun run typecheck
$ tsc --noEmit
(no output, exit 0)

$ bun run check
$ tsc --noEmit
$ bun test
 260 pass
 0 fail
 986 expect() calls
Ran 260 tests across 22 files.
```

Both clean.

---

## 9. API and Proxy Runtime Results

Servers started with:

```bash
PORT=8799 bun run dev:server
WEB_PORT=3001 API_BASE_URL=http://localhost:8799 bun run dev:web
```

### Dashboard assets

| Resource | Result |
| --- | --- |
| `/` | `200`, 922 B, `text/html;charset=utf-8` |
| `/styles.css` | `200`, 17,724 B, `text/css;charset=utf-8` |
| `/src/main.ts` | `200`, 48,517 B, `text/javascript; charset=utf-8` |

### API through proxy

| Check | Result |
| --- | --- |
| `GET /health` | `200`, `{"name":"RepoPulse","version":"0.4.1","phase":3,"status":"ok"}` |
| `POST /api/score` | `200`, 16,617 B; score `27.14`, `at-risk`, coverage `100`, confidence `100`, 5 factors, 15 recommendations, 4 limitations |
| `POST /api/analyze` | `200`, 3,847 B |
| Invalid repository | `400` |
| Unknown route | `404` |
| `GET /api/score` | `405` |

### Browser bundle safety

Served bundle scan found **none** of: `GITHUB_TOKEN`, `scoreRepository`, `scoringOptionsFromEnv`, `@repopulse/scoring`, `@repopulse/github`, `@repopulse/server`, `process.env`. Bundle contains `DashboardController`, `HealthMonitor`, and `isRepositoryIntelligenceReportDTO`.

### Proxy failure behavior (live)

With the API stopped:

```
GET /health      → 502, application/json
{"error":"upstream_unavailable","message":"The upstream API is unavailable."}
POST /api/score  → 502, application/json (same structured error)
```

With a mock upstream and `API_PROXY_TIMEOUT_MS=200`:

| Request | Result |
| --- | --- |
| `/api/ok` | `200` JSON |
| `/api/slow` (1.5 s) | `504` `{"error":"upstream_timeout"}` |
| `/api/html` (HTML 500) | `502` `{"error":"upstream_invalid_response"}` |
| `/api/nope` | upstream JSON `404` preserved |

No HTML error page reached the client.

### CLI

```
$ bun run cli -- version
RepoPulse 0.4.1

$ bun run cli -- score octocat/Hello-World     # exit 0
27.14 / 100 (at-risk), coverage 100%, confidence 100%

$ bun run cli -- analyze octocat/Hello-World   # exit 0
3 commits, 3 contributors, 1 file-tree entry
```

---

## 10. Health Indicator Verification

Unit tests (6) cover initial `checking`, connected, API error, thrown error, non-ok payload, de-duplication, and disposal.

A runtime check against the real server and a closed port produced:

```
initial: checking
up: connected
down: disconnected
```

The header no longer defaults to `connected`; it starts at `checking`, uses real `/health` data, refreshes every 30 s, and is cleaned up on `pagehide`.

---

## 11. Controller Concurrency Verification

Regression test: two immediate `search("octocat/Hello-World")` calls with a delayed fake client.

```
calls:  1
states: ["loading", "success"]
```

The second call reuses the in-flight promise. Invalid input produces zero calls. Retry issues exactly one additional call and reuses the stored query.

---

## 12. RTL / LTR Verification (static)

- Served HTML: `<html lang="fa" dir="rtl">`.
- Served CSS contains `.repo-name { direction: ltr; unicode-bidi: isolate; text-align: left; overflow-wrap: anywhere; }`.
- The ineffective selector `[dir="ltr"] .repo-name` is gone (count `0`).
- Built bundle contains `class="repo-name" dir="ltr">${report.repository.fullName}</a>`.
- Wrapping rules exist for descriptions, evidence labels/values, explanations, recommendations, and limitations.
- `min-width: 0` added to relevant flex/grid children to prevent long-token overflow.
- 360 px / 390 px behavior, keyboard focus, touch targets, and notification of visual overflow were **not** browser-tested (see §13).

---

## 13. Browser Verification Limitations

- Chrome is installed (`package:com.android.chrome`) and `am start -a android.intent.action.VIEW` launches a URL.
- Termux cannot capture or automate the screen:
  - `screencap -p …` produced a **0-byte** file; no valid screenshot.
  - `/system/bin/input` fails with `app_process: inaccessible or not found`.
  - `uiautomator` cannot create `/data/local/tmp/dalvik-cache` / cannot run `app_process`.
  - `dumpsys activity` produced no usable output.
- No DOM/browser test library is installed, and no heavy automation was installed per instructions.
- Therefore this report does **not** claim visual, screenshot, keyboard, touch, or 360/390 px verification. Those remain open manual checks.

The 0-byte screenshot artifact was removed.

---

## 14. Known Remaining Issues

1. **No production web build.** The dashboard still uses the development Bun server and in-memory transpilation.
2. **No DOM-level automated tests.** Search input persistence and in-place updates are verified by code inspection/controller tests; actual focus/value/Enter behavior needs a browser.
3. **Per-factor colors remain visual-only thresholds.** The DTO has no per-factor label; the helper is centralized and documented, but it can still drift from a future model change.
4. **API-origin strings are rendered via template strings.** The server is trusted; there is no CSP/sanitizer layer yet.
5. **Health interval fixed at 30 s.** Not configurable via environment.
6. **Static content security.** No CSP, SRI, or production caching policy yet.
7. **No auth/history/comparison/offline/PWA.** Deferred to later phases.
8. **Visual verification gap.** See §13.

None of these are regressions in the Phase 3.2 scope.

---

## 15. Git Status Before and After

### Before (Phase 3.1 state)

- `git rev-parse --verify HEAD` → `fatal: Needed a single revision` (exit 128)
- Commits: **0**
- Tracked files: **0**
- Untracked files (`--untracked-files=all`): **105**
- Branch: `main`
- Remotes: **none**

### After (Phase 3.2)

- `git rev-parse --verify HEAD` → `fatal: Needed a single revision` (exit 128)
- Commits: **0**
- Tracked files: **0**
- Untracked files (`--untracked-files=all`): **113**
- Branch: `main`
- Remotes: **none**

The increase of 8 files matches the new validators/health module, five new test files, and `docs/web-api-integration.md`. Existing files remain untracked because the repository has never been committed.

---

## 16. Confirmation: No Commit or Push

- **No commit was created.**
- **No push occurred.**
- **No reset, checkout, branch change, or remote change occurred.**
- **No application source was staged.**
- `HEAD` still does not resolve because no commit exists.
- `git remote -v` is empty.

---

## Report Verification

- Absolute path: `~/Downloads/RepoPulse-Phase-03.2-Report.md`
- The preferred filename did not exist before creation; no earlier report was overwritten.
- Size: verified non-zero after writing (see the command output accompanying this report).

*End of Phase 3.2 report.*
