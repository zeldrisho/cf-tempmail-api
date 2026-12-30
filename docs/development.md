# Development guide

## Requirements

Install [Vite+](https://viteplus.dev/guide/) (`vp`) and use its [managed Node.js runtime](https://viteplus.dev/guide/env), as CI does. If you bring your own Node.js, check the runtime requirements of the project's Vite+ and Cloudflare CLI versions before installing. Always invoke the Cloudflare CLI with `vp exec cf`, not `cf`, `npx cf`, or `wrangler`.

## Setup

```sh
vp install
vp exec cf dev
```

Local D1 state lives under `.cloudflare/state`. Pass optional text settings in the shell environment, for example `DEFAULT_DOMAIN=example.com vp exec cf dev`. Local development starts with `/api/*` open unless overridden. For Workers Builds, set these values in the [dashboard](../README.md#4-optional-settings).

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

`API_KEY` is intentionally not declared as a required binding so the first deploy succeeds without secrets. Set `DEFAULT_DOMAIN`, `ALLOW_PUBLIC_API`, and `RETENTION_HOURS` in the shell environment when deploying from the CLI, for example `DEFAULT_DOMAIN=example.com vp exec cf deploy`. CLI deploys do not read dashboard build variables; supply the desired values on each CLI deploy. Without overrides, production fails closed and retention defaults to 24 hours.

If upgrading a deployment that previously customized these values in `cloudflare.config.ts`, copy them to the dashboard build variables or the CLI environment before redeploying.

## D1 migrations

`migrations/` is the canonical schema. For fresh one-click deploys, `ensureSchema` in `src/db.ts` initializes the schema on first use. It caches initialization per D1 binding in a `WeakMap` and retries on the next call after a failure. Both paths use idempotent statements, so applying migrations after bootstrap succeeds and records the migration.

To apply migrations with `d1_migrations` bookkeeping:

```sh
vp exec cf d1 list                                      # find the database UUID
CLOUDFLARE_D1_DATABASE_ID=<uuid> vp run db:migrate      # remote database
CLOUDFLARE_D1_DATABASE_ID=<uuid> vp run db:migrate:local # local dev state
```

When changing the schema, update both `migrations/` and the `SCHEMA_STATEMENTS` constant in `src/db.ts` so the lazy bootstrap matches the migration.

## Runtime and storage design

The Worker has three entry points in `src/index.ts`: `fetch()` delegates to Hono, `email()` ingests mail sent by a named or catch-all Email Routing rule, and `scheduled()` runs the hourly retention purge.

### Inbox reads

Addresses are trimmed and lowercased. URL decoding belongs at the HTTP boundary so literal `%` sequences in SMTP recipients stay distinct. Inbox listings read D1 in pages using a `(created_at, rowid)` keyset cursor to avoid offset shifts as rows are inserted or deleted. This is not a snapshot: new arrivals above the cursor won't be included in later pages, and deleted rows may be absent.

Listings budget 10 MiB for serialized JSON and always include the newest message if one exists. Reading bounded pages also keeps individual queries under D1's 50 MB result limit.

### Message cursors and retention

`created_at` is a Unix millisecond timestamp and a strictly increasing cursor assigned on insert. `app_state` holds a high-water mark advanced by an `AFTER INSERT` trigger, so same-millisecond arrivals are distinguishable and deleting messages doesn't reset the cursor. Clients pass a previous `created_at` as `since` to exclude older messages when an address is reused. Long-polling rechecks D1 roughly once a second until a matching message arrives or the deadline passes.

The hourly cron deletes messages with `created_at` strictly before the retention cutoff. An index on `created_at` supports purges; `(recipient, created_at DESC)` supports inbox reads.

### Email ingestion

The email handler rejects messages over 5 MiB based on their reported raw size before reading the stream. It parses MIME with `postal-mime` and truncates each text or HTML body to 512 KiB and each recipient, sender, or subject to 8 KiB without splitting UTF-8 characters. These bounds keep stored rows below D1's row-size limit.

## Tests

Tests use `vite-plus/test`. Handler tests use an in-memory D1 double; the Miniflare test checks that migrations can be applied after the Worker bootstraps a fresh D1 database.

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests. It uses `voidzero-dev/setup-vp` to install Vite+ and cache dependencies, then runs:

```sh
vp check --continue-on-error
vp test
vp exec cf build
```

For local iteration, `vp test run --changed` selects tests for working-tree edits. Use `vp test run` when selection is uncertain. Vitest can't trace the D1 subprocess's imports or SQL reads, so changes to the fixture, migrations, or database module trigger the full suite. Add any new subprocess inputs to `test.forceRerunTriggers` in `vite.config.ts`.
