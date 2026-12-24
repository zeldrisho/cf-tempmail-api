# Repository Guidelines

## Project Structure & Module Organization

`cf-tempmail-api` is a single Cloudflare Worker (Hono, D1, Email Routing) with no frontend.

- `src/` — Worker handlers, HTTP routes, D1 helpers, and OTP extraction
- `test/` — Vitest-style API and unit tests plus an in-memory D1 double
- `migrations/` — canonical D1 schema files
- `cloudflare.config.ts` — Worker, bindings, secrets, and cron trigger
- `docs/` — architecture, development, and API references

## Build, Test, and Development Commands

- `vp install` — install dependencies (pnpm is the package manager)
- `vp exec cf dev` — run the Worker with local D1 emulation
- `vp check` — format, lint, and type check
- `vp test` — run tests
- `vp exec cf build` — build the Worker bundle
- `vp exec cf deploy` — build, provision bindings, and deploy

Always invoke `cf` via `vp exec cf`; never call `cf`, `npx cf`, or `wrangler` directly. When changing the schema, update both `migrations/` and the lazy bootstrap in `src/db.ts`.

## Coding Style & Naming Conventions

TypeScript strict mode; use 2-space indentation, double quotes, and semicolons. Imports use explicit `.ts` extensions and `import type` for types. Name files in lowercase, functions in camelCase, and constants/types in PascalCase or UPPER_SNAKE_CASE. Formatting and linting use Vite+ (`vp fmt`, `vp lint`, `vp check`).

## Testing Guidelines

Tests use `vite-plus/test` and live in `test/` as `*.test.ts`. API tests run handlers against the in-memory D1 double, so no real database is needed. Add cases for new routes, auth behavior, and OTP edge cases. Run `vp test`; CI also runs `vp check` and `vp exec cf build`.

## Commit & Pull Request Guidelines

Follow Conventional Commits for commits and PR titles, using a lowercase imperative subject without a trailing period. Open draft PRs that concisely describe the behavior change, motivation, and any migration or breaking impact. See `CONTRIBUTING.md` for the full conventions.

## Security & Configuration Tips

Copy `.dev.vars.example` to `.dev.vars` for local secrets (`API_KEY`, `DEFAULT_DOMAIN`, `RETENTION_HOURS`). Never commit real secrets or account-specific D1 IDs; configuration intentionally omits the database ID for zero-config deploys.
