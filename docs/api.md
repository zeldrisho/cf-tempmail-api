# API usage guide

For endpoint parameters, status codes, and response schemas, open `/openapi.json` on your Worker. The Bash examples below assume you have [set up Email Routing and an API key](../README.md#setup-in-the-cloudflare-dashboard).

## Generate an address and read mail

Replace the Worker URL and `example.com` with your own values. Use the domain whose catch-all points to your Worker. Omit `?domain=` if you set `DEFAULT_DOMAIN`.

```bash
base_url='https://<your-worker>.workers.dev'
read -rsp 'API key: ' API_KEY
printf '\n'
api() {
  printf 'Authorization: Bearer %s\n' "$API_KEY" | curl -sS -H @- "$@"
}

api "$base_url/api/generate?domain=example.com"
```

Generation returns a random address; it does not create an inbox or configure a routing rule. Send email to the returned address, then substitute it below (`tmp-abc123def4@example.com` is an example). URL-encode the address when passing it in a URL, including any literal `%` as `%25`.

```bash
inbox='tmp-abc123def4%40example.com'

# List recent messages, newest first.
api "$base_url/api/messages/$inbox?limit=20"

# Wait for the newest message if the inbox is empty.
api "$base_url/api/messages/$inbox/latest?wait=25"
```

To wait for a message newer than one you already read, pass its `created_at` value as `since`:

```bash
api "$base_url/api/messages/$inbox/latest?since=1790000000000&wait=25"
```

The latest endpoint returns `404` if no matching message is available when the wait ends. The API returns the subject and message bodies; clients extract verification codes or links themselves.

## Delete mail

```bash
# Delete one message by the id returned in the message object.
api -X DELETE "$base_url/api/messages/<message-id>"

# Clear the entire inbox.
api -X DELETE "$base_url/api/messages?address=$inbox"

unset API_KEY
```
