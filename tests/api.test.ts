import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MAX_LIST_BYTES } from "../src/db.ts";
import worker, { getRetentionHours, handleIncomingEmail, handleScheduled } from "../src/index.ts";
import type { Env, Message } from "../src/types.ts";
import { FakeD1 } from "./fake-d1.ts";

const context = {
  waitUntil() {},
  passThroughOnException() {},
} as unknown as ExecutionContext;

const baseUrl = "https://cf-tempmail-api.example.workers.dev";

interface ErrorBody {
  error: string;
  code?: string;
}

interface GenerateBody {
  address: string;
  local: string;
  domain: string;
}

interface ListBody {
  address: string;
  count: number;
  messages: Message[];
}

interface DeleteBody {
  id?: string;
  address?: string;
  deleted: number;
}

function createEnv(db: FakeD1, overrides: Partial<Env> = {}): Env {
  return {
    DB: db as unknown as D1Database,
    ALLOW_PUBLIC_API: "true",
    DEFAULT_DOMAIN: "mail.example.com",
    RETENTION_HOURS: "24",
    ...overrides,
  };
}

async function request<T>(
  env: Env,
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: T; headers: Headers }> {
  const response = await worker.fetch(new Request(`${baseUrl}${path}`, init), env, context);
  return {
    status: response.status,
    body: (await response.json()) as T,
    headers: response.headers,
  };
}

function makeEmail(input: {
  from: string;
  to: string;
  subject: string;
  text?: string;
  html?: string;
}): ForwardableEmailMessage {
  let raw: string;
  if (input.html && input.text) {
    const boundary = "test-boundary";
    raw = [
      `From: ${input.from}`,
      `To: ${input.to}`,
      `Subject: ${input.subject}`,
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      "Content-Type: text/plain; charset=utf-8",
      "",
      input.text,
      `--${boundary}`,
      "Content-Type: text/html; charset=utf-8",
      "",
      input.html,
      `--${boundary}--`,
      "",
    ].join("\r\n");
  } else if (input.html) {
    raw = [
      `From: ${input.from}`,
      `To: ${input.to}`,
      `Subject: ${input.subject}`,
      "Content-Type: text/html; charset=utf-8",
      "",
      input.html,
    ].join("\r\n");
  } else {
    raw = [
      `From: ${input.from}`,
      `To: ${input.to}`,
      `Subject: ${input.subject}`,
      "Content-Type: text/plain; charset=utf-8",
      "",
      input.text ?? "",
    ].join("\r\n");
  }

  return {
    from: input.from,
    to: input.to,
    raw: new Response(raw).body as ReadableStream<Uint8Array>,
    headers: new Headers(),
    rawSize: raw.length,
    setReject() {},
    reject() {},
    forward() {},
    reply() {},
  } as unknown as ForwardableEmailMessage;
}

async function seedEmail(
  env: Env,
  input: Partial<{
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }> = {},
): Promise<void> {
  await handleIncomingEmail(
    makeEmail({
      from: input.from ?? "noreply@service.test",
      to: input.to ?? "inbox@mail.example.com",
      subject: input.subject ?? "Your verification code",
      text: input.text ?? "Your verification code is 492817.",
      html: input.html,
    }),
    env,
  );
}

describe("cf-tempmail-api", () => {
  let db: FakeD1;
  let env: Env;

  beforeEach(() => {
    db = new FakeD1();
    env = createEnv(db);
  });

  it("serves a public health check", async () => {
    env = createEnv(db, { API_KEY: "secret-key" });
    const { status, body } = await request<{ status: string; service: string }>(env, "/health");
    expect(status).toBe(200);
    expect(body.status).toBe("ok");
    expect(body.service).toBe("cf-tempmail-api");
  });

  it("serves the OpenAPI document without auth", async () => {
    env = createEnv(db, { API_KEY: "secret-key" });
    const { status, body } = await request<{ openapi: string }>(env, "/openapi.json");
    expect(status).toBe(200);
    expect(body.openapi).toBe("3.1.0");
  });

  it("protects /api/* when API_KEY is configured", async () => {
    env = createEnv(db, { API_KEY: "secret-key" });

    const unauthorized = await request<ErrorBody>(env, "/api/generate");
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.body.code).toBe("unauthorized");
    expect(unauthorized.headers.get("WWW-Authenticate")).toBe("Bearer");

    const wrong = await request<ErrorBody>(env, "/api/generate", {
      headers: { Authorization: "Bearer wrong-key" },
    });
    expect(wrong.status).toBe(401);

    const authorized = await request<GenerateBody>(env, "/api/generate", {
      headers: { Authorization: "Bearer secret-key" },
    });
    expect(authorized.status).toBe(200);
  });

  it("fails closed on /api/* when API_KEY is not configured", async () => {
    const closed = createEnv(db, { ALLOW_PUBLIC_API: "" });
    const response = await request<ErrorBody>(closed, "/api/generate");
    expect(response.status).toBe(503);
    expect(response.body.code).toBe("api_key_not_configured");

    const health = await request<{ status: string }>(closed, "/health");
    expect(health.status).toBe(200);
    const spec = await request<{ openapi: string }>(closed, "/openapi.json");
    expect(spec.status).toBe(200);
  });

  it("allows /api/* open mode when ALLOW_PUBLIC_API is enabled", async () => {
    const open = createEnv(db, { ALLOW_PUBLIC_API: "true" });
    const { status, body } = await request<GenerateBody>(open, "/api/generate");
    expect(status).toBe(200);
    expect(body.address).toMatch(/^tmp-[a-z0-9]{10}@mail\.example\.com$/);
  });

  it("generates a random address with a custom or default domain", async () => {
    const custom = await request<GenerateBody>(env, "/api/generate?domain=Example.ORG");
    expect(custom.status).toBe(200);
    expect(custom.body.domain).toBe("example.org");
    expect(custom.body.address).toBe(`${custom.body.local}@example.org`);

    const fallback = await request<GenerateBody>(env, "/api/generate");
    expect(fallback.body.domain).toBe("mail.example.com");

    const missing = await request<ErrorBody>(
      createEnv(db, { DEFAULT_DOMAIN: "" }),
      "/api/generate",
    );
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe("missing_domain");

    const invalid = await request<ErrorBody>(env, "/api/generate?domain=not_a_domain");
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe("invalid_domain");

    const tooLongDomain = Array.from({ length: 5 }, () => "a".repeat(50)).join(".");
    const tooLong = await request<ErrorBody>(env, `/api/generate?domain=${tooLongDomain}`);
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.code).toBe("invalid_domain");

    const maxDomain = ["a".repeat(63), "a".repeat(63), "a".repeat(63), "a".repeat(47)].join(".");
    expect(maxDomain).toHaveLength(239);
    const max = await request<GenerateBody>(env, `/api/generate?domain=${maxDomain}`);
    expect(max.status).toBe(200);
    expect(max.body.address).toHaveLength(254);

    const overMaxDomain = `${maxDomain}a`;
    const overMax = await request<ErrorBody>(env, `/api/generate?domain=${overMaxDomain}`);
    expect(overMax.status).toBe(400);
    expect(overMax.body.code).toBe("invalid_domain");
  });

  it("stores parsed email content", async () => {
    await seedEmail(env, {
      subject: "Your login code",
      text: "Your verification code is 482913. Do not share it.",
      html: "<p>Your verification code is <strong>482913</strong>.</p>",
    });

    const { status, body } = await request<ListBody>(env, "/api/messages/inbox%40mail.example.com");
    expect(status).toBe(200);
    expect(body.count).toBe(1);
    expect(body.address).toBe("inbox@mail.example.com");

    const [message] = body.messages;
    expect(message?.sender).toBe("noreply@service.test");
    expect(message?.recipient).toBe("inbox@mail.example.com");
    expect(message?.subject).toBe("Your login code");
    expect(message?.text_body).toContain("482913");
    expect(message?.html_body).toContain("<strong>482913</strong>");
    expect(message).not.toHaveProperty("otp");
    expect(message).not.toHaveProperty("link");
    expect(typeof message?.created_at).toBe("number");
  });

  it("lists messages newest first with a limit", async () => {
    await seedEmail(env, { subject: "First" });
    await seedEmail(env, { subject: "Second" });
    await seedEmail(env, { subject: "Third" });

    const { body } = await request<ListBody>(env, "/api/messages/inbox@mail.example.com?limit=2");
    expect(body.count).toBe(2);
    expect(body.messages.map((message) => message.subject)).toEqual(["Third", "Second"]);

    const invalid = await request<ErrorBody>(env, "/api/messages/inbox@mail.example.com?limit=0");
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe("invalid_limit");

    const tooLarge = await request<ErrorBody>(
      env,
      "/api/messages/inbox@mail.example.com?limit=101",
    );
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body.code).toBe("invalid_limit");
  });

  it("bounds message lists by serialized response bytes", async () => {
    // Quotes double in JSON, so a body-only budget would let the reply overflow.
    const body = '"'.repeat(512 * 1024);
    const total = 30;
    for (let index = 0; index < total; index += 1) {
      db.insert({
        id: `msg-${index}`,
        recipient: "big@mail.example.com",
        sender: "noreply@service.test",
        subject: `Message ${index}`,
        text_body: body,
        html_body: body,
        created_at: index + 1,
      });
    }

    const response = await worker.fetch(
      new Request(`${baseUrl}/api/messages/big%40mail.example.com?limit=100`),
      env,
      context,
    );
    expect(response.status).toBe(200);
    const raw = await response.text();
    expect(new TextEncoder().encode(raw).length).toBeLessThanOrEqual(MAX_LIST_BYTES);
    const listed = JSON.parse(raw) as ListBody;
    expect(listed.count).toBe(4);
    expect(listed.messages[0]?.subject).toBe(`Message ${total - 1}`);
  });

  it("lists messages across multiple keyset pages", async () => {
    const total = 25;
    for (let index = 0; index < total; index += 1) {
      db.insert({
        id: `page-${index}`,
        recipient: "page@mail.example.com",
        sender: "noreply@service.test",
        subject: `Page ${index}`,
        text_body: "hello",
        html_body: null,
        // Pairs share a timestamp to exercise the rowid tie-breaker.
        created_at: 100 + Math.floor(index / 2),
      });
    }

    const { status, body } = await request<ListBody>(
      env,
      "/api/messages/page%40mail.example.com?limit=25",
    );
    expect(status).toBe(200);
    expect(body.count).toBe(total);
    expect(body.messages.map((message) => message.subject)).toEqual(
      Array.from({ length: total }, (_, index) => `Page ${total - 1 - index}`),
    );
  });

  it("returns the latest message", async () => {
    await seedEmail(env, { subject: "First", text: "Code 111111" });
    await seedEmail(env, { subject: "Latest", text: "Your code is 928374." });

    const latest = await request<Message>(env, "/api/messages/inbox@mail.example.com/latest");
    expect(latest.status).toBe(200);
    expect(latest.body.subject).toBe("Latest");
    expect(latest.body.text_body).toContain("928374");
    expect(latest.body).not.toHaveProperty("extracted");
  });

  it("stores and returns html-only messages", async () => {
    await seedEmail(env, {
      subject: "Verify your email",
      text: "",
      html: '<p>Confirm: <a href="https://example.com/verify?token=xyz">Verify</a></p>',
    });

    const { status, body } = await request<Message>(
      env,
      "/api/messages/inbox@mail.example.com/latest",
    );
    expect(status).toBe(200);
    expect(body.html_body).toContain("https://example.com/verify?token=xyz");
    expect(body).not.toHaveProperty("extracted");
  });

  it("returns 404 when an inbox has no messages and validates wait and since", async () => {
    const empty = await request<ErrorBody>(env, "/api/messages/nobody@mail.example.com/latest");
    expect(empty.status).toBe(404);
    expect(empty.body.code).toBe("not_found");

    const invalidWait = await request<ErrorBody>(
      env,
      "/api/messages/nobody@mail.example.com/latest?wait=-1",
    );
    expect(invalidWait.status).toBe(400);
    expect(invalidWait.body.code).toBe("invalid_wait");

    const invalidSince = await request<ErrorBody>(
      env,
      "/api/messages/nobody@mail.example.com/latest?since=abc",
    );
    expect(invalidSince.status).toBe(400);
    expect(invalidSince.body.code).toBe("invalid_since");
  });

  it("long-polls until a message arrives before the deadline", async () => {
    vi.useFakeTimers();
    try {
      const pending = request<Message>(env, "/api/messages/wait%40mail.example.com/latest?wait=5");
      await vi.advanceTimersByTimeAsync(1000);
      expect(db.rows).toHaveLength(0);

      await seedEmail(env, {
        to: "wait@mail.example.com",
        subject: "Arrived",
        text: "Your code is 445566.",
      });
      await vi.advanceTimersByTimeAsync(1000);

      const { status, body } = await pending;
      expect(status).toBe(200);
      expect(body.subject).toBe("Arrived");
      expect(body.text_body).toContain("445566");
    } finally {
      vi.useRealTimers();
    }
  });

  it("times out an empty long-poll and caps wait at 25 seconds", async () => {
    vi.useFakeTimers();
    try {
      const started = Date.now();
      const pending = request<ErrorBody>(
        env,
        "/api/messages/nobody@mail.example.com/latest?wait=100",
      );
      await vi.advanceTimersByTimeAsync(24_999);
      let settled = false;
      void pending.then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(2);
      const { status, body } = await pending;
      expect(status).toBe(404);
      expect(body.code).toBe("not_found");
      expect(Date.now() - started).toBeGreaterThanOrEqual(25_000);
      expect(Date.now() - started).toBeLessThanOrEqual(25_001);
    } finally {
      vi.useRealTimers();
    }
  });

  it("filters latest by since and waits for a newer message", async () => {
    await seedEmail(env, {
      to: "since@mail.example.com",
      subject: "Old",
      text: "Your code is 111111.",
    });
    const old = await request<Message>(env, "/api/messages/since@mail.example.com/latest");
    expect(old.body.subject).toBe("Old");

    vi.useFakeTimers();
    try {
      vi.setSystemTime(old.body.created_at + 1000);
      const pending = request<Message>(
        env,
        `/api/messages/since%40mail.example.com/latest?wait=5&since=${old.body.created_at}`,
      );
      await vi.advanceTimersByTimeAsync(1000);
      await seedEmail(env, {
        to: "since@mail.example.com",
        subject: "New",
        text: "Your code is 222222.",
      });
      await vi.advanceTimersByTimeAsync(1000);

      const { status, body } = await pending;
      expect(status).toBe(200);
      expect(body.subject).toBe("New");
    } finally {
      vi.useRealTimers();
    }
  });

  it("long-poll cursor sees messages inserted within the same millisecond", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_800_000_000_000);
      await seedEmail(env, {
        to: "same-ms@mail.example.com",
        subject: "First",
        text: "Your code is 111111.",
      });
      const first = await request<Message>(env, "/api/messages/same-ms@mail.example.com/latest");
      expect(first.status).toBe(200);

      await seedEmail(env, {
        to: "same-ms@mail.example.com",
        subject: "Second",
        text: "Your code is 222222.",
      });
      const next = await request<Message>(
        env,
        `/api/messages/same-ms@mail.example.com/latest?since=${first.body.created_at}`,
      );
      expect(next.status).toBe(200);
      expect(next.body.subject).toBe("Second");
      expect(next.body.created_at).toBe(first.body.created_at + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the cursor monotonic after deleting the newest message", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_800_000_000_000);
      await seedEmail(env, {
        to: "cursor-delete@mail.example.com",
        subject: "First",
        text: "Your code is 111111.",
      });
      await seedEmail(env, {
        to: "cursor-delete@mail.example.com",
        subject: "Second",
        text: "Your code is 222222.",
      });
      const latest = await request<Message>(
        env,
        "/api/messages/cursor-delete@mail.example.com/latest",
      );
      expect(latest.status).toBe(200);
      const cursor = latest.body.created_at;

      const deleted = await request<DeleteBody>(env, `/api/messages/${latest.body.id}`, {
        method: "DELETE",
      });
      expect(deleted.status).toBe(200);
      expect(deleted.body.deleted).toBe(1);

      await seedEmail(env, {
        to: "cursor-delete@mail.example.com",
        subject: "After delete",
        text: "Your code is 333333.",
      });
      const next = await request<Message>(
        env,
        `/api/messages/cursor-delete%40mail.example.com/latest?since=${cursor}`,
      );
      expect(next.status).toBe(200);
      expect(next.body.subject).toBe("After delete");
      expect(next.body.created_at).toBe(cursor + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the cursor monotonic after clearing an inbox", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_800_000_000_000);
      await seedEmail(env, {
        to: "cursor-clear@mail.example.com",
        subject: "First",
        text: "Your code is 111111.",
      });
      await seedEmail(env, {
        to: "cursor-clear@mail.example.com",
        subject: "Second",
        text: "Your code is 222222.",
      });
      const latest = await request<Message>(
        env,
        "/api/messages/cursor-clear@mail.example.com/latest",
      );
      expect(latest.status).toBe(200);
      const cursor = latest.body.created_at;

      const cleared = await request<DeleteBody>(
        env,
        "/api/messages?address=cursor-clear%40mail.example.com",
        { method: "DELETE" },
      );
      expect(cleared.status).toBe(200);
      expect(cleared.body.deleted).toBe(2);

      await seedEmail(env, {
        to: "cursor-clear@mail.example.com",
        subject: "After clear",
        text: "Your code is 333333.",
      });
      const next = await request<Message>(
        env,
        `/api/messages/cursor-clear%40mail.example.com/latest?since=${cursor}`,
      );
      expect(next.status).toBe(200);
      expect(next.body.subject).toBe("After clear");
      expect(next.body.created_at).toBe(cursor + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("deletes a single message by id", async () => {
    await seedEmail(env, { subject: "Delete me" });
    const list = await request<ListBody>(env, "/api/messages/inbox@mail.example.com");
    const id = list.body.messages[0]?.id;
    expect(id).toBeTruthy();

    const deleted = await request<DeleteBody>(env, `/api/messages/${id}`, { method: "DELETE" });
    expect(deleted.status).toBe(200);
    expect(deleted.body.deleted).toBe(1);
    expect(deleted.body.id).toBe(id);

    const missing = await request<ErrorBody>(env, `/api/messages/${id}`, { method: "DELETE" });
    expect(missing.status).toBe(404);
  });

  it("clears an inbox by address", async () => {
    await seedEmail(env, { to: "inbox@mail.example.com" });
    await seedEmail(env, { to: "inbox@mail.example.com" });
    await seedEmail(env, { to: "other@mail.example.com" });

    const cleared = await request<DeleteBody>(
      env,
      "/api/messages?address=inbox%40mail.example.com",
      { method: "DELETE" },
    );
    expect(cleared.status).toBe(200);
    expect(cleared.body.deleted).toBe(2);

    const remaining = await request<ListBody>(env, "/api/messages/other@mail.example.com");
    expect(remaining.body.count).toBe(1);

    const missingAddress = await request<ErrorBody>(env, "/api/messages", { method: "DELETE" });
    expect(missingAddress.status).toBe(400);
    expect(missingAddress.body.code).toBe("missing_address");
  });

  it("bootstraps the schema on a fresh database", async () => {
    const fresh = new FakeD1();
    expect(fresh.tables.size).toBe(0);
    const freshEnv = createEnv(fresh);

    await seedEmail(freshEnv, {
      to: "fresh@mail.example.com",
      subject: "Fresh",
      text: "Your code is 112233.",
    });
    const listed = await request<ListBody>(freshEnv, "/api/messages/fresh@mail.example.com");
    expect(listed.status).toBe(200);
    expect(listed.body.messages[0]?.text_body).toContain("112233");
  });

  it("keeps percent-escaped addresses distinct from decoded ones", async () => {
    await seedEmail(env, { to: "a%62@mail.example.com", subject: "Percent" });
    await seedEmail(env, { to: "ab@mail.example.com", subject: "Plain" });

    const percent = await request<ListBody>(env, "/api/messages/a%2562%40mail.example.com");
    expect(percent.status).toBe(200);
    expect(percent.body.count).toBe(1);
    expect(percent.body.messages[0]?.subject).toBe("Percent");

    const plain = await request<ListBody>(env, "/api/messages/ab%40mail.example.com");
    expect(plain.status).toBe(200);
    expect(plain.body.count).toBe(1);
    expect(plain.body.messages[0]?.subject).toBe("Plain");
  });

  it("truncates bodies before storage and bounds headers for D1", async () => {
    const hugeText = "a".repeat(600 * 1024);
    const hugeHtml = `<p>${"b".repeat(600 * 1024)}</p><a href="https://example.com/verify">Verify</a>`;
    await seedEmail(env, {
      to: "large@mail.example.com",
      subject: "Large",
      text: hugeText,
      html: hugeHtml,
    });

    const listed = await request<ListBody>(env, "/api/messages/large@mail.example.com");
    expect(listed.status).toBe(200);
    expect(listed.body.count).toBe(1);
    const message = listed.body.messages[0];
    expect(message).toBeDefined();
    expect(message).not.toHaveProperty("otp");
    expect(message).not.toHaveProperty("link");
    expect(new TextEncoder().encode(message?.text_body ?? "").length).toBeLessThanOrEqual(
      512 * 1024,
    );
    expect(new TextEncoder().encode(message?.html_body ?? "").length).toBeLessThanOrEqual(
      512 * 1024,
    );

    await seedEmail(env, {
      to: "headers@mail.example.com",
      from: `${"x".repeat(600 * 1024)}@service.test`,
      subject: "Subject ".repeat(60 * 1024),
      text: "hello",
    });
    const headers = await request<ListBody>(env, "/api/messages/headers@mail.example.com");
    expect(headers.status).toBe(200);
    expect(headers.body.count).toBe(1);
    const headerMessage = headers.body.messages[0];
    expect(headerMessage).toBeDefined();
    expect(new TextEncoder().encode(headerMessage?.subject ?? "").length).toBeLessThanOrEqual(
      8 * 1024,
    );
    expect(new TextEncoder().encode(headerMessage?.sender ?? "").length).toBeLessThanOrEqual(
      8 * 1024,
    );

    let rejectedReason = "";
    const oversized = {
      ...makeEmail({
        from: "noreply@service.test",
        to: "large@mail.example.com",
        subject: "Too large",
        text: "nope",
      }),
      rawSize: 6 * 1024 * 1024,
      setReject(reason: string) {
        rejectedReason = reason;
      },
    } as unknown as ForwardableEmailMessage;
    await handleIncomingEmail(oversized, env);
    expect(rejectedReason).toBe("Message too large");
  });

  it("purges messages older than RETENTION_HOURS", async () => {
    const now = Date.now();
    db.insert({
      id: "old-message",
      recipient: "inbox@mail.example.com",
      sender: "old@service.test",
      subject: "Old",
      text_body: null,
      html_body: null,
      created_at: now - 48 * 60 * 60 * 1000,
    });
    db.insert({
      id: "new-message",
      recipient: "inbox@mail.example.com",
      sender: "new@service.test",
      subject: "New",
      text_body: null,
      html_body: null,
      created_at: now - 60 * 60 * 1000,
    });

    const deleted = await handleScheduled(env, now);
    expect(deleted).toBe(1);

    const remaining = await request<ListBody>(env, "/api/messages/inbox@mail.example.com");
    expect(remaining.body.messages.map((message) => message.id)).toEqual(["new-message"]);
  });

  it("defaults retention hours to 24 when invalid", () => {
    expect(getRetentionHours(undefined)).toBe(24);
    expect(getRetentionHours("")).toBe(24);
    expect(getRetentionHours("0")).toBe(24);
    expect(getRetentionHours("-5")).toBe(24);
    expect(getRetentionHours("not-a-number")).toBe(24);
    expect(getRetentionHours("2")).toBe(2);
  });

  it("returns JSON 404 for unknown routes", async () => {
    const { status, body } = await request<ErrorBody>(env, "/nope");
    expect(status).toBe(404);
    expect(body.code).toBe("not_found");
  });
});
