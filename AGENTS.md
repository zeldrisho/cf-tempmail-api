# Repository Guidelines

## Project Structure & Module Organization

`cf-tempmail-api` is a single Cloudflare Worker (Hono, D1, Email Routing) with no frontend.

- `src/` — Worker handlers, HTTP routes, D1 helpers, and the OpenAPI document
- `tests/` — Vitest-style API and unit tests plus an in-memory D1 double
- `migrations/` — canonical D1 schema files
- `cloudflare.config.ts` — Worker, D1/text bindings, and cron trigger
- `docs/` — development guide (including runtime and storage design) and API usage guide

## Build, Test, and Development Commands

- `vp install` — install dependencies (pnpm is the package manager)
- `vp exec cf dev` — run the Worker with local D1 emulation
- `vp check` — format, lint, and type check
- `vp test` — run tests
- `vp exec cf build` — build the Worker bundle
- `vp exec cf deploy` — build, provision bindings, and deploy

Always invoke `cf` via `vp exec cf`; never call `cf`, `npx cf`, or `wrangler` directly. When changing the schema, update both `migrations/` and the lazy bootstrap in `src/db.ts`.

## Coding Style & Naming Conventions

TypeScript strict mode; use 2-space indentation, double quotes, and semicolons. Imports use explicit `.ts` extensions and `import type` for types. Name files in lowercase, types in PascalCase, functions and ordinary module-level bindings in camelCase (`app`, `schemaReady`, `openApiSpec`), and module-level primitive constants in UPPER_SNAKE_CASE (`MAX_BODY_BYTES`). Formatting and linting use Vite+ (`vp fmt`, `vp lint`, `vp check`).

## Testing Guidelines

Tests use `vite-plus/test` and live in `tests/` as `*.test.ts`. API tests use the in-memory D1 double; schema integration tests use local D1 via Miniflare. Add cases for new routes, auth, email ingestion, and cursor edge cases.

## Fast Feedback

- Install with `vp install`. Use `vp check --fix` for safe fixes and `vpr <script>` when you need a `package.json` script rather than a built-in command.
- For a quick check of working-tree edits, use `vp test run --changed`. Use the full suite if selection is uncertain or empty. Do not use `--since-last-run` here: it can miss the SQL files read by the D1 subprocess. Use `--last-failed` only to retry known failures.
- Before finishing, run `vp check --continue-on-error`, `vp test run`, and `vp exec cf build`.

## Commit & Pull Request Guidelines

Follow Conventional Commits for commits and PR titles, using a lowercase imperative subject without a trailing period. Open draft PRs that concisely describe the behavior change, motivation, and any migration or breaking impact. See `CONTRIBUTING.md` for the full conventions.

## Security & Configuration Tips

See `docs/development.md` for local settings and secret setup. Never commit real secrets or account-specific D1 IDs.
