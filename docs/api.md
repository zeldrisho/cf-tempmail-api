# API reference

Base URL: `https://<your-worker>.workers.dev`. All responses are JSON. If `API_KEY` is configured, send `Authorization: Bearer <API_KEY>` on every `/api/*` request. If `API_KEY` is unset, `/api/*` returns `503` (`api_key_not_configured`) unless `ALLOW_PUBLIC_API` is true (local dev defaults it to `"true"`; deployed builds fail closed unless changed in `cloudflare.config.ts`). `GET /health` and `GET /openapi.json` are always public.

| Method   | Route                                      | Description                                                                      |
| -------- | ------------------------------------------ | -------------------------------------------------------------------------------- |
| `GET`    | `/health`                                  | Public health check                                                              |
| `GET`    | `/api/generate?domain=example.com`         | Generate a random disposable address (falls back to `DEFAULT_DOMAIN`)            |
| `GET`    | `/api/messages/:address?limit=20`          | List recent messages for an inbox (limit 1–100; values above 100 rejected)       |
| `GET`    | `/api/messages/:address/latest`            | Return the newest message                                                        |
| `GET`    | `/api/messages/:address/latest?wait=25`    | Long-poll up to 25 seconds for a message (clamped to 25)                         |
| `GET`    | `/api/messages/:address/latest?since=<ms>` | Only consider messages created after this timestamp; with `wait`, poll for newer |
| `DELETE` | `/api/messages/:id`                        | Delete one message by id                                                         |
| `DELETE` | `/api/messages?address=<email>`            | Clear all messages for an inbox                                                  |
| `GET`    | `/openapi.json`                            | OpenAPI 3.1 document                                                             |

## Examples

```sh
# Generate an address (uses DEFAULT_DOMAIN if ?domain= is omitted)
curl -H "Authorization: Bearer $API_KEY" \
  "https://<worker>/api/generate?domain=mail.example.com"

# List an inbox (URL-encode the @ as %40)
curl -H "Authorization: Bearer $API_KEY" \
  "https://<worker>/api/messages/test%40mail.example.com?limit=20"

# Long-poll for the newest message
curl -H "Authorization: Bearer $API_KEY" \
  "https://<worker>/api/messages/test%40mail.example.com/latest?wait=25"

# Return or wait for a message newer than a previous created_at timestamp
curl -H "Authorization: Bearer $API_KEY" \
  "https://<worker>/api/messages/test%40mail.example.com/latest?since=1790000000000&wait=25"

# Delete one message
curl -X DELETE -H "Authorization: Bearer $API_KEY" \
  "https://<worker>/api/messages/<message-id>"

# Clear an inbox
curl -X DELETE -H "Authorization: Bearer $API_KEY" \
  "https://<worker>/api/messages?address=test%40mail.example.com"
```

Example `/api/messages/:address/latest` response:

```json
{
  "id": "8c7c1a2e-...",
  "recipient": "test@mail.example.com",
  "sender": "noreply@service.example",
  "subject": "Your verification code",
  "text_body": "Your verification code is 492817.",
  "html_body": null,
  "created_at": 1790000000000
}
```

The API only stores and returns messages. Clients that need an OTP or verification link parse the subject and bodies themselves.
