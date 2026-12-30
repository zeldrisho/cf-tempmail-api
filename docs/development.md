# Development guide

## Requirements

- Vite+ (`vp`) — see the [Vite+ docs](https://viteplus.dev/guide/)
- The Cloudflare CLI (`cf`) is installed locally as a dev dependency and must be run through `vp exec cf`

## Setup

```sh
vp install
vp exec cf dev
```

`vp exec cf dev` starts the Worker locally with the D1 binding; local state lives under `.cloudflare/state`. Local text values such as `DEFAULT_DOMAIN` and `RETENTION_HOURS` come from `cloudflare.config.ts`. In development mode `ALLOW_PUBLIC_API` defaults to `"true"`, and no `API_KEY` binding is configured locally, so `/api/*` starts open. `.dev.vars` only supplies local values for bindings declared with `bindings.secret()`, which this project intentionally avoids, so it cannot override text bindings.

Deployed builds fail closed by default. Choose either access option:

- **Authenticated access**: set `API_KEY` as a Worker secret (see [Deploying from the CLI](#deploying-from-the-cli)) and send `Authorization: Bearer <API_KEY>` on `/api/*` requests. Public access does not need to be enabled for this.
- **Public access**: remove any `API_KEY` secret, set `ALLOW_PUBLIC_API` to `"true"` in `cloudflare.config.ts` to leave `/api/*` open without an `API_KEY`, then redeploy with `vp exec cf deploy` so the deployed Worker picks up the new binding value.

## Deploying from the CLI

With an authenticated `cf` CLI, deploy from the repository root:

```sh
vp exec cf deploy
```

This builds the Worker, provisions the D1 binding if needed, and preserves existing secrets. After the first deploy, add `API_KEY` without putting it in shell history (Bash, since `read -s` is not POSIX):

```bash
printf "API key: "
read -rs API_KEY
echo
printf '%s' "$API_KEY" | env -u API_KEY vp exec cf workers secrets update API_KEY --worker cf-tempmail-api --type secret_text
unset API_KEY
```

`API_KEY` is intentionally not declared as a required binding so the first deploy succeeds without secrets. Settings in `cloudflare.config.ts` (for example `DEFAULT_DOMAIN` or `ALLOW_PUBLIC_API`) take effect after `vp exec cf deploy`; the dashboard setup flow is documented in the [README](../README.md).

## Commands

| Command                    | Purpose                                    |
| -------------------------- | ------------------------------------------ |
| `vp check`                 | Format, lint, and type check               |
| `vp test`                  | Run unit and API smoke tests               |
| `vp exec cf build`         | Build the Worker bundle                    |
| `vp exec cf deploy`        | Build, provision bindings, and deploy      |
| `vp exec cf dev`           | Run the local Worker and D1 emulation      |
| `vp exec cf workers types` | Generate binding/runtime types when needed |

Scripts in `package.json` wrap the same commands (`vp run build`, `vp run deploy`, and so on).

### Cloudflare CLI rules

- Always invoke `cf` through Vite+: `vp exec cf <command>`.
- Do not invoke `cf`, `npx cf`, or `wrangler` directly.
- This project uses `cloudflare.config.ts`, so `vp exec cf migrate` is not needed. That command only converts legacy Wrangler projects to `cf`.
- `cf` has no `migrations_dir` field in `cloudflare.config.ts`. It discovers migrations in `./migrations` by default; pass `--dir` if you move them.

## D1 migrations

`migrations/` is the canonical schema. The Worker also has an idempotent lazy schema bootstrap (`ensureSchema` in `src/db.ts`) so fresh one-click deploys work before any manual migration. Because both paths run the same idempotent statements, applying migrations after the Worker has already bootstrapped a database succeeds and records the migration.

To apply migrations with `d1_migrations` bookkeeping:

```sh
vp exec cf d1 list                                      # find the database UUID
CLOUDFLARE_D1_DATABASE_ID=<uuid> vp run db:migrate      # remote database
CLOUDFLARE_D1_DATABASE_ID=<uuid> vp run db:migrate:local # local dev state
```

When changing the schema, update both `migrations/` and the `SCHEMA_STATEMENTS` constant in `src/db.ts` so the lazy bootstrap matches the migration.

## Tests

Tests live in `tests/` and use Vite+'s built-in Vitest integration (`import { ... } from "vite-plus/test"`). Coverage includes API routes/auth/email ingestion/long-polling/deletions/retention, and a real local D1 test covering schema bootstrap and applying migrations after automatic setup via Miniflare.

`cloudflare.config.ts` does not declare `API_KEY` as a required secret, so `vp test` does not emit a missing-secret warning.

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests. It uses `voidzero-dev/setup-vp` to install Vite+ and cache dependencies, then runs:

```sh
vp check --continue-on-error
vp test
vp exec cf build
```

CI runs the full suite. For local iteration, `vp test run --changed` selects tests for working-tree edits. The D1 fixture runs in a subprocess, so changes to its SQL migrations, fixture script, or database module trigger the full suite. If adding more subprocess inputs, add them to `test.forceRerunTriggers` in `vite.config.ts`.
