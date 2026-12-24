# cf-tempmail-api

A minimal, headless disposable email API on Cloudflare Workers, D1, and Email Routing. Zero-config deploy, no webmail UI.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/zeldrisho/cf-tempmail-api)

## Deploy

Click the button above. Cloudflare provisions the D1 database automatically, and the Worker creates its schema on first use. After deploying:

1. **Protect `/api/*`** by setting `API_KEY` (required unless you opt into open mode by setting `ALLOW_PUBLIC_API` to `"true"` in `cloudflare.config.ts`):

   ```sh
   printf "API key: "
   read -rs API_KEY
   echo
   printf '%s' "$API_KEY" | env -u API_KEY vp exec cf workers secrets update API_KEY --worker cf-tempmail-api --type secret_text
   unset API_KEY
   ```

   This avoids passing the key as a command-line argument or embedding it in shell history. `API_KEY` is intentionally not declared as a required binding, so the first deploy succeeds without secrets. Secrets added after deploy are preserved by `cf deploy`.

2. **Optional — set a default address domain** by updating `DEFAULT_DOMAIN` in `cloudflare.config.ts` (otherwise pass `?domain=` to `/api/generate`). After changing configuration, redeploy with `vp exec cf deploy`.

3. **Enable Catch-all Email Routing**:
   - Add your domain to Cloudflare and enable Email Routing.
   - Go to **Compute → Email Service → Email Routing → Routing Rules**.
   - Open **Catch-all address** → **Edit** → **Send to a Worker** → **cf-tempmail-api** → save and enable.
   - Existing named routing rules take precedence over the catch-all.

## Configuration

| Name               | Kind              | Default                | Purpose                                                                       |
| ------------------ | ----------------- | ---------------------- | ----------------------------------------------------------------------------- |
| `DB`               | D1 binding        | auto-provisioned       | Message storage (`cf-tempmail-api-db`)                                        |
| `API_KEY`          | Secret (optional) | unset                  | Requires `Authorization: Bearer <API_KEY>` on `/api/*`                        |
| `ALLOW_PUBLIC_API` | Text              | `""` (`"true"` in dev) | Set to `"true"` in `cloudflare.config.ts` to allow `/api/*` without `API_KEY` |
| `DEFAULT_DOMAIN`   | Text              | `""`                   | Fallback domain for `/api/generate`                                           |
| `RETENTION_HOURS`  | Text              | `"24"`                 | Hourly cron deletes messages older than this many hours                       |

## API

Base URL: `https://<your-worker>.workers.dev`. Responses are JSON. `GET /health` and `GET /openapi.json` are public. When `API_KEY` is set, `/api/*` requires `Authorization: Bearer <API_KEY>`; when it is unset, `/api/*` fails closed with 503 unless `ALLOW_PUBLIC_API` is true (local dev defaults it to `"true"`; deployed builds fail closed unless changed in `cloudflare.config.ts`).

| Method   | Route                                      | Description                                         |
| -------- | ------------------------------------------ | --------------------------------------------------- |
| `GET`    | `/health`                                  | Public health check                                 |
| `GET`    | `/api/generate?domain=example.com`         | Generate a random disposable address                |
| `GET`    | `/api/messages/:address?limit=20`          | List recent messages (limit 1–100; larger rejected) |
| `GET`    | `/api/messages/:address/latest`            | Newest message                                      |
| `GET`    | `/api/messages/:address/latest?wait=25`    | Long-poll up to 25 seconds for a message            |
| `GET`    | `/api/messages/:address/latest?since=<ms>` | Only return messages newer than this timestamp      |
| `DELETE` | `/api/messages/:id`                        | Delete one message                                  |
| `DELETE` | `/api/messages?address=<email>`            | Clear an inbox                                      |
| `GET`    | `/openapi.json`                            | OpenAPI 3.1 document                                |

Re-enter the API key in your shell for the examples below (input is hidden):

```sh
printf "API key: "
read -rs API_KEY
echo
```

```sh
curl -H "Authorization: Bearer $API_KEY" \
  "https://<worker>/api/generate?domain=mail.example.com"
curl -H "Authorization: Bearer $API_KEY" \
  "https://<worker>/api/messages/test%40mail.example.com/latest?wait=25"
```

More examples and response shapes: [docs/api.md](docs/api.md).

## Contributing & development

See [CONTRIBUTING.md](CONTRIBUTING.md), [docs/development.md](docs/development.md), and [docs/architecture.md](docs/architecture.md).

## License

[LICENSE](LICENSE)
