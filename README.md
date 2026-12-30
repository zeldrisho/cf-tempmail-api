# cf-tempmail-api

A minimal disposable email API on Cloudflare Workers, D1, and Email Routing. No webmail UI.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/zeldrisho/cf-tempmail-api)

## Setup in the Cloudflare dashboard

After connecting your GitHub repository, finish setup in the Cloudflare dashboard. No repository edits or local tooling are required.

### 1. Deploy the Worker

Click the **Deploy to Cloudflare** button above and follow the prompts. Cloudflare provisions the D1 database (`cf-tempmail-api-db`) automatically and connects your repository to Workers Builds; the Worker creates its schema on first use.

### 2. Protect the API with a key

By default, every `/api/*` request returns `503` until a key is configured.

1. Open **Workers & Pages → cf-tempmail-api → Settings → Variables and Secrets**.
2. Select **Add**, choose type **Secret**, set the name to `API_KEY`, and paste a random value of at least 32 characters (use your password manager's generator).
3. Save and deploy. Requests must then send `Authorization: Bearer <API_KEY>`.

The secret is preserved across future deploys. If the key is ever exposed, edit the `API_KEY` secret to a new value.

**Public mode:** To opt out of authentication, see [Optional settings](#4-optional-settings). Anyone who knows an inbox address can read or clear it in public mode.

### 3. Receive email with Email Routing

The Worker receives mail only when an Email Routing rule—named or catch-all—points at it.

1. Add your domain to Cloudflare and enable **Email Routing**.
2. Go to **Compute → Email Service → Email Routing → Routing Rules**.
3. Open **Catch-all address → Edit**, choose **Send to a Worker**, select **cf-tempmail-api**, then save and enable.

Notes:

- For randomly generated addresses, use the domain with the catch-all (for example, `example.com`). Cloudflare [requires an explicit rule for each subdomain address](https://developers.cloudflare.com/email-service/configuration/subdomains/#add-a-subdomain-to-email-routing).
- Enabled named routing rules take precedence over the catch-all.

### 4. Optional settings

Open **Workers & Pages → cf-tempmail-api → Settings → Build → Build variables and secrets** and add any of these as text variables:

| Name               | Default | Purpose                                                                      |
| ------------------ | ------- | ---------------------------------------------------------------------------- |
| `DEFAULT_DOMAIN`   | unset   | Fallback domain for `/api/generate` (for example, `example.com`).            |
| `ALLOW_PUBLIC_API` | off     | Set to `true` to allow `/api/*` without a key. `API_KEY` must also be unset. |
| `RETENTION_HOURS`  | `24`    | The hourly cron deletes messages older than this many hours.                 |

To apply changes, open **Deployments → View Build History**, then select **Retry build** on the latest production build. Use **Build variables and secrets** for these settings, not the runtime **Variables and Secrets** section used for `API_KEY`.

## API

Generate an address with Bash. Replace `example.com` with the domain whose catch-all points to your Worker:

```bash
read -rsp "API key: " API_KEY
echo
printf 'Authorization: Bearer %s\n' "$API_KEY" |
  curl -H @- \
    "https://<your-worker>.workers.dev/api/generate?domain=example.com"
unset API_KEY
```

See the [API usage guide](docs/api.md) for inbox examples and `/openapi.json` on your Worker for the full API reference. Both `/health` and `/openapi.json` are public.

## Development

- [docs/development.md](docs/development.md) — CLI deployment, local development, migrations, and runtime design
- [CONTRIBUTING.md](CONTRIBUTING.md) — contribution guidelines

## License

[MIT](LICENSE)
