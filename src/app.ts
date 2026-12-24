import { Hono } from "hono";
import {
  deleteMessage,
  deleteMessagesByRecipient,
  getLatestMessage,
  listMessages,
  normalizeAddress,
} from "./db.ts";
import { openApiSpec } from "./openapi.ts";
import type { Env } from "./types.ts";

const DOMAIN_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

const LOCAL_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

// Random local parts are `tmp-` plus 10 characters (14), so the domain must
// stay within 254 - 14 - 1 (`@`) = 239 characters for a valid SMTP address.
const MAX_DOMAIN_LENGTH = 239;

function constantTimeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    diff |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return diff === 0;
}

function randomLocalPart(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  let local = "tmp-";
  for (const byte of bytes) {
    local += LOCAL_ALPHABET[byte % LOCAL_ALPHABET.length];
  }
  return local;
}

function parseLimit(raw: string | undefined): number | null {
  if (raw === undefined || raw === "") return 20;
  if (!/^\d+$/.test(raw)) return null;
  const value = Number.parseInt(raw, 10);
  if (value < 1 || value > 100) return null;
  return value;
}

function parseWaitSeconds(raw: string | undefined): number | null {
  if (raw === undefined || raw === "") return 0;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.min(Math.floor(value), 25);
}

function parseSince(raw: string | undefined): { value: number | undefined } | null {
  if (raw === undefined || raw === "") return { value: undefined };
  if (!/^\d+$/.test(raw)) return null;
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value)) return null;
  return { value };
}

function isOpenMode(raw: string | undefined): boolean {
  const value = (raw ?? "").trim().toLowerCase();
  return value === "true" || value === "1" || value === "yes" || value === "open";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  app.get("/health", (c) =>
    c.json({
      status: "ok",
      service: "cf-tempmail-api",
      timestamp: Date.now(),
    }),
  );

  app.get("/openapi.json", (c) => c.json(openApiSpec));

  app.use("/api/*", async (c, next) => {
    const apiKey = c.env.API_KEY?.trim();
    if (!apiKey) {
      if (isOpenMode(c.env.ALLOW_PUBLIC_API)) {
        await next();
        return;
      }
      return c.json(
        {
          error:
            "API_KEY is not configured. Set the API_KEY secret or enable ALLOW_PUBLIC_API for open mode.",
          code: "api_key_not_configured",
        },
        503,
      );
    }

    const authorization = c.req.header("Authorization") ?? "";
    if (!constantTimeEqual(authorization, `Bearer ${apiKey}`)) {
      return c.json({ error: "Unauthorized", code: "unauthorized" }, 401, {
        "WWW-Authenticate": "Bearer",
      });
    }

    await next();
  });

  app.get("/api/generate", (c) => {
    const requestedDomain = c.req.query("domain") ?? c.env.DEFAULT_DOMAIN ?? "";
    const domain = requestedDomain.trim().replace(/^@/, "").toLowerCase();

    if (!domain) {
      return c.json(
        {
          error: "No domain configured. Pass ?domain=example.com or set DEFAULT_DOMAIN.",
          code: "missing_domain",
        },
        400,
      );
    }

    if (domain.length > MAX_DOMAIN_LENGTH || !DOMAIN_PATTERN.test(domain)) {
      return c.json({ error: "Invalid domain.", code: "invalid_domain" }, 400);
    }

    const local = randomLocalPart();
    return c.json({ address: `${local}@${domain}`, local, domain });
  });

  app.get("/api/messages/:address/latest", async (c) => {
    const address = normalizeAddress(c.req.param("address"));
    if (!address) {
      return c.json({ error: "Address is required.", code: "invalid_address" }, 400);
    }

    const waitSeconds = parseWaitSeconds(c.req.query("wait"));
    if (waitSeconds === null) {
      return c.json(
        { error: "wait must be a number between 0 and 25 seconds.", code: "invalid_wait" },
        400,
      );
    }

    const since = parseSince(c.req.query("since"));
    if (since === null) {
      return c.json(
        {
          error: "since must be a non-negative integer timestamp in milliseconds.",
          code: "invalid_since",
        },
        400,
      );
    }

    const deadline = Date.now() + waitSeconds * 1000;
    let message = await getLatestMessage(c.env.DB, address, since.value);

    while (!message && waitSeconds > 0 && Date.now() < deadline) {
      await sleep(Math.min(1000, Math.max(1, deadline - Date.now())));
      message = await getLatestMessage(c.env.DB, address, since.value);
    }

    if (!message) {
      return c.json({ error: "No messages found.", code: "not_found" }, 404);
    }

    return c.json(message);
  });

  app.get("/api/messages/:address", async (c) => {
    const address = normalizeAddress(c.req.param("address"));
    if (!address) {
      return c.json({ error: "Address is required.", code: "invalid_address" }, 400);
    }

    const limit = parseLimit(c.req.query("limit"));
    if (limit === null) {
      return c.json(
        { error: "limit must be an integer between 1 and 100.", code: "invalid_limit" },
        400,
      );
    }

    const messages = await listMessages(c.env.DB, address, limit);
    return c.json({ address, count: messages.length, messages });
  });

  app.delete("/api/messages", async (c) => {
    const address = normalizeAddress(c.req.query("address"));
    if (!address) {
      return c.json(
        { error: "Query parameter address is required.", code: "missing_address" },
        400,
      );
    }

    const deleted = await deleteMessagesByRecipient(c.env.DB, address);
    return c.json({ address, deleted });
  });

  app.delete("/api/messages/:id", async (c) => {
    const id = c.req.param("id").trim();
    if (!id) {
      return c.json({ error: "Message id is required.", code: "invalid_id" }, 400);
    }

    const deleted = await deleteMessage(c.env.DB, id);
    if (deleted === 0) {
      return c.json({ error: "Message not found.", code: "not_found" }, 404);
    }

    return c.json({ id, deleted });
  });

  app.notFound((c) => c.json({ error: "Not found.", code: "not_found" }, 404));

  app.onError((error, c) => {
    console.error("Unhandled request error", error);
    return c.json({ error: "Internal server error.", code: "internal_error" }, 500);
  });

  return app;
}
