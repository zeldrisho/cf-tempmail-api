# cf-tempmail-api

A minimal, headless disposable email API on Cloudflare Workers, D1, and Email Routing. Zero-config deploy, no webmail UI.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/zeldrisho/cf-tempmail-api)

## Setup in the Cloudflare dashboard

Everything below uses the Cloudflare dashboard and your repository on GitHub; no local tooling required.

### 1. Deploy the Worker

Click the **Deploy to Cloudflare** button above and follow the prompts. Cloudflare provisions the D1 database (`cf-tempmail-api-db`) automatically and connects your repository to Workers Builds; the Worker creates its schema on first use.

### 2. Protect the API with a key

Until a key is configured, every `/api/*` request fails closed with `503`.

1. Open **Workers & Pages → cf-tempmail-api → Settings → Variables and Secrets**.
2. Select **Add**, choose type **Secret**, set the name to `API_KEY`, and paste a random value of at least 32 characters (use your password manager's generator).
3. Save and deploy. Requests must then send `Authorization: Bearer <API_KEY>`.

The secret is preserved across future deploys. If the key is ever exposed, edit the `API_KEY` secret to a new value.

Prefer a public, unauthenticated API? Leave `API_KEY` unset (remove it if already configured), then set `ALLOW_PUBLIC_API` to `"true"` in `cloudflare.config.ts` in your repository and let Workers Builds redeploy (see [Optional settings](#4-optional-settings)).

### 3. Receive email with Email Routing

The Worker receives mail only when an Email Routing rule—named or catch-all—points at it.

1. Add your domain to Cloudflare and enable **Email Routing**.
2. Go to **Compute → Email Service → Email Routing → Routing Rules**.
3. Open **Catch-all address → Edit**, choose **Send to a Worker**, select **cf-tempmail-api**, then save and enable.

Notes:

- Catch-all rules only apply to the apex domain, so use an apex domain for `DEFAULT_DOMAIN`. To use a subdomain such as `mail.example.com`, first add it under Email Routing's **Settings → Subdomains** and wait for its DNS records to propagate, then create a literal routing rule for every address; random addresses from `/api/generate` will not arrive otherwise. A dedicated domain keeps your main inbox and mail reputation isolated.
- Existing named routing rules take precedence over the catch-all.
- To hand out addresses without passing `?domain=` each time, set `DEFAULT_DOMAIN` to the apex domain that routes to the Worker in `cloudflare.config.ts` in your repository and let Workers Builds redeploy.

### 4. Optional settings

| Name               | Where to set it                               | Default          | Purpose                                                                   |
| ------------------ | --------------------------------------------- | ---------------- | ------------------------------------------------------------------------- |
| `DB`               | Automatic                                     | auto-provisioned | Message storage (`cf-tempmail-api-db`)                                    |
| `API_KEY`          | Dashboard: **Variables and Secrets** → Secret | unset            | Requires `Authorization: Bearer <API_KEY>` on `/api/*`                    |
| `DEFAULT_DOMAIN`   | `cloudflare.config.ts` in your repository     | `""`             | Fallback domain for `/api/generate`                                       |
| `ALLOW_PUBLIC_API` | `cloudflare.config.ts` in your repository     | `""`             | Set to `"true"` to allow `/api/*` without a key (`API_KEY` must be unset) |
| `RETENTION_HOURS`  | `cloudflare.config.ts` in your repository     | `"24"`           | Hourly cron deletes messages older than this many hours                   |

`API_KEY` is a secret and persists across deploys. The text settings above are declared in `cloudflare.config.ts`, so dashboard overrides are overwritten by the next Workers Builds deploy. Edit them in `cloudflare.config.ts` in your repository (the GitHub web editor is enough) and let Workers Builds redeploy.

## API

Base URL: `https://<your-worker>.workers.dev`. Responses are JSON. `GET /health` and `GET /openapi.json` are public. `/api/*` requires `Authorization: Bearer <API_KEY>` when `API_KEY` is set; otherwise it returns `503` unless `ALLOW_PUBLIC_API` is `"true"`.

| Method   | Route                                      | Description                                         |
| -------- | ------------------------------------------ | --------------------------------------------------- |
| `GET`    | `/health`                                  | Public health check                                 |
| `GET`    | `/openapi.json`                            | OpenAPI 3.1 document                                |
| `GET`    | `/api/generate?domain=example.com`         | Generate a random disposable address                |
| `GET`    | `/api/messages/:address?limit=20`          | List recent messages (limit 1–100; larger rejected) |
| `GET`    | `/api/messages/:address/latest`            | Newest message                                      |
| `GET`    | `/api/messages/:address/latest?wait=25`    | Long-poll up to 25 seconds for a message            |
| `GET`    | `/api/messages/:address/latest?since=<ms>` | Only return messages newer than this timestamp      |
| `DELETE` | `/api/messages/:id`                        | Delete one message                                  |
| `DELETE` | `/api/messages?address=<email>`            | Clear an inbox                                      |

Example request (Bash):

```bash
read -rsp "API key: " API_KEY
echo
printf 'Authorization: Bearer %s\n' "$API_KEY" |
  curl -H @- \
    "https://<your-worker>.workers.dev/api/generate?domain=example.com"
unset API_KEY
```

## Development

- [docs/api.md](docs/api.md) — API reference, request/response shapes, and examples
- [docs/development.md](docs/development.md) — CLI deployment, local development, and migrations
- [docs/architecture.md](docs/architecture.md) — architecture, runtime flows, and data model
- [CONTRIBUTING.md](CONTRIBUTING.md) — contribution guidelines

## License

[LICENSE](LICENSE)
