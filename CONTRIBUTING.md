# Contributing to RepoPulse

Thanks for your interest. Phase 1 provides the GitHub ingestion engine, so
contributions should focus on correctness, security, documentation, and tests.
Scoring, the dashboard, and PWA features are planned for later phases. Please
open an issue before starting significant work.

## Prerequisites

- Bun 1.2+ (validated with 1.4.5)
- Git
- Node.js/npm are not required

## Setup

```bash
git clone https://github.com/berlin2100/RepoPulse.git
cd RepoPulse
bun install
bun run check
```

## Development commands

| Command | What it does |
| --- | --- |
| `bun run dev:server` | API on `http://localhost:8787` |
| `bun run dev:web` | Web shell on `http://localhost:3000` |
| `bun run cli -- --help` | CLI help |
| `bun run cli -- analyze owner/repository` | Analyze a public repository |
| `bun run typecheck` | Strict TypeScript check |
| `bun test` | Run the test suite |
| `bun run check` | Type-check and test (run before every commit) |

## Engineering standards

1. **Strict TypeScript.** No `any`, no non-null assertions without a documented
   reason, and no type-check bypasses. `bun run typecheck` must pass.
2. **Respect package boundaries.** See
   [ARCHITECTURE.md](ARCHITECTURE.md#dependency-rules). The web app must not
   import server-only code.
3. **Separate logic from presentation.** Scoring and analysis belong in
   `packages/`, not in route handlers, CLI printing, or DOM code.
4. **Validate input.** HTTP params, CLI args, environment values, and GitHub
   payloads are untrusted until validated.
5. **Handle errors.** Return structured, secret-free errors. Do not leak stack
   traces to clients.
6. **Test behavior.** New modules need tests; network-dependent code needs
   injectable fakes and fixtures.
7. **Minimal dependencies.** Justify every new dependency in the pull request.
   Prefer Bun built-ins and the standard library.
8. **English documentation.** Code comments, docs, and commit messages are in
   English. UI localization comes later; keep layouts RTL-ready with logical CSS
   properties.
9. **Formatting.** Two-space indentation, LF line endings, UTF-8, trailing
   newline (see `.editorconfig`).

## Security rules

- **Never commit secrets.** `.env` is ignored; use `.env.example` for templates.
- **Never put `GITHUB_TOKEN` in browser code**, client storage, logs, or
  fixtures.
- Do not add analytics, telemetry, or third-party scripts without discussion.
- Report vulnerabilities privately to the maintainer instead of opening a
  public issue with exploit details.

## Tests and fixtures

- Place test files in `tests/` and name them `*.test.ts`.
- Keep tests deterministic and offline. Live GitHub calls are not allowed in
  the test suite; inject a fake `fetch` or use fixtures instead.
- Fixtures belong in `tests/fixtures/` and must contain no personal data or
  tokens. GitHub payload fixtures live in `tests/fixtures/github/`.
- Manual live checks are useful for verification but must not be required for
  `bun run check`.

## Commit and pull request guidelines

- Use clear, imperative commit subjects (Conventional Commits style is
  welcome, e.g. `feat: ...`, `fix: ...`, `docs: ...`).
- Keep commits focused; separate refactors from behavior changes.
- Describe the change, its motivation, and the tests you ran.
- Do not commit generated build output, `node_modules/`, or local `.env` files.
- Automated commits and pushes are not part of the project workflow.

## License

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE).
