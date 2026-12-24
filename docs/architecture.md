# Architecture

`cf-tempmail-api` is a single Cloudflare Worker with three entry points: `fetch()`, `email()`, and `scheduled()`. It is intentionally headless — there is no frontend, only JSON responses and an OpenAPI document.

## Project structure

```text
migrations/   D1 schema migrations
src/          Worker source: routes, D1 queries, OpenAPI
tests/        Unit, API, and local D1 tests
```

## Runtime flows

### HTTP API (`fetch()`)

`src/index.ts` creates a Hono app once per isolate. Requests go through:

1. Public routes: `GET /health` and `GET /openapi.json`.
2. `/api/*` auth middleware: if `API_KEY` is non-empty, the `Authorization` header must match `Bearer <API_KEY>` using a constant-time comparison. When `API_KEY` is unset, `/api/*` fails closed with `503` (`api_key_not_configured`) unless `ALLOW_PUBLIC_API` is set to `true` (or `1`/`yes`/`open`).
3. Route handlers validate inputs, call D1 helpers in `src/db.ts`, and return JSON. Unknown routes and thrown errors are converted to JSON error responses.

Inbox addresses are trimmed and lowercased only; URL decoding happens at the HTTP routing boundary so SMTP recipients with literal `%` sequences remain distinct inboxes. Inbox listings page with a `(created_at, rowid)` keyset cursor so concurrent arrivals or deletes cannot duplicate or skip rows, and stop before the serialized JSON response would exceed 10 MiB (always returning the newest message), keeping `limit=100` below D1's 50 MB query-result limit even when every message carries full 512 KiB bodies.

`GET /api/messages/:address/latest` supports `?wait=<seconds>` (clamped to 0–25s) and `?since=<ms>`. It polls D1 once per second until a message newer than `since` arrives or the deadline passes, returning `404` on timeout. Passing the previous message's `created_at` as `since` prevents reused addresses from returning stale messages; inserts use a monotonic cursor persisted in `app_state` so same-millisecond arrivals stay visible and the cursor does not move backwards after messages are deleted.

### Incoming email (`email()`)

1. Email Routing catch-all sends the message to the Worker.
2. `handleIncomingEmail` rejects messages whose `rawSize` exceeds 5 MiB before reading the stream, then parses `message.raw` with `postal-mime`.
3. Parsed `text_body` and `html_body` values are truncated to 512 KiB each, and `recipient`, `sender`, and `subject` are bounded to 8 KiB each (all UTF-8 byte-aware), keeping rows well below D1's ~2 MB limit. The recipient is normalized to lowercase and `insertMessage` writes the row to D1. The API stores and returns messages only; clients parse message content themselves.

### Retention (`scheduled()`)

The `0 * * * *` cron trigger invokes `scheduled()`. `handleScheduled` parses `RETENTION_HOURS` (default `24` when missing or invalid), computes the cutoff in Unix milliseconds, and deletes all messages with `created_at < cutoff`.

## Storage

D1 binding `DB` stores messages in the `messages` table:

| Column       | Type    | Notes                          |
| ------------ | ------- | ------------------------------ |
| `id`         | TEXT    | Primary key (UUID)             |
| `recipient`  | TEXT    | Normalized lowercase address   |
| `sender`     | TEXT    | Parsed sender address          |
| `subject`    | TEXT    | Parsed subject                 |
| `text_body`  | TEXT    | Plain-text body, nullable      |
| `html_body`  | TEXT    | HTML body, nullable            |
| `created_at` | INTEGER | Unix timestamp in milliseconds |

An `app_state` table stores the monotonic `message_cursor` high-water mark; an `AFTER INSERT` trigger advances it, so deleting the newest message or clearing an inbox cannot cause the next insert to reuse a cursor timestamp clients have already seen.

Indexes:

- `(recipient, created_at DESC)` supports inbox listing and latest-message lookups.
- `(created_at)` supports retention purges.

`ensureSchema` runs the idempotent schema statements once per D1 binding (cached in a `WeakMap`) so a newly provisioned database works without a separate migration step. The same idempotent statements live in `migrations/` for explicit migration workflows, so applying the migration after the Worker has bootstrapped a database succeeds.

## Design notes

- **Zero-config deploy**: `bindings.d1({ name: "cf-tempmail-api-db" })` omits an explicit database ID so `cf deploy` provisions it for each user's account. No account-specific IDs belong in `cloudflare.config.ts`. `API_KEY` is omitted from `bindings.secret()` because `cf` treats declared secrets as required and would fail a fresh deploy; `cf deploy` preserves secrets added later via `keepSecrets: true`.
- **Fail-closed auth**: deployed `/api/*` returns `503` until `API_KEY` is set, unless `ALLOW_PUBLIC_API=true` explicitly opts into open mode (local development defaults it to `true`). This prevents open inboxes by default while keeping the Deploy button prompt-free.
- **Catch-all routing**: Email Routing catch-all is configured in the dashboard because the target domain is account-specific; the Worker's `email()` handler does not assume a domain.
- **No UI**: The project only exposes JSON endpoints and `/openapi.json`. All state changes happen through the API or Email Routing, and the hourly `scheduled()` cron job deletes messages older than `RETENTION_HOURS`.
