import PostalMime from "postal-mime";
import { createApp } from "./app.ts";
import { insertMessage, normalizeAddress, purgeOldMessages } from "./db.ts";
import type { Env } from "./types.ts";

const app = createApp();

// Reject very large messages before buffering them; Email Routing can accept
// messages far larger than a D1 row allows.
const MAX_RAW_EMAIL_BYTES = 5 * 1024 * 1024;
// Keep both stored bodies comfortably below D1's ~2 MB row/string limit.
const MAX_BODY_BYTES = 512 * 1024;
// Bound remaining row columns so a single message can never approach D1's row limit.
const MAX_FIELD_BYTES = 8 * 1024;

const byteEncoder = new TextEncoder();
const byteDecoder = new TextDecoder();

export function truncateToBytes(value: string | null, maxBytes = MAX_BODY_BYTES): string | null {
  if (value === null) return null;
  const bytes = byteEncoder.encode(value);
  if (bytes.length <= maxBytes) return value;
  let end = maxBytes;
  while (end > 0 && (bytes[end]! & 0xc0) === 0x80) end -= 1;
  return byteDecoder.decode(bytes.subarray(0, end));
}

export function getRetentionHours(raw: string | undefined): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24;
}

export async function handleIncomingEmail(
  message: ForwardableEmailMessage,
  env: Env,
): Promise<void> {
  if (Number.isFinite(message.rawSize) && message.rawSize > MAX_RAW_EMAIL_BYTES) {
    message.setReject("Message too large");
    return;
  }

  const raw = await new Response(message.raw).arrayBuffer();
  const parsed = await new PostalMime().parse(raw);

  const rawRecipient = normalizeAddress(message.to || parsed.to?.[0]?.address || "");
  if (!rawRecipient) return;
  const recipient = truncateToBytes(rawRecipient, MAX_FIELD_BYTES) ?? "";

  const rawSubject = parsed.subject ?? "";
  const rawText = parsed.text ?? null;
  const rawHtml = parsed.html ?? null;
  const sender =
    truncateToBytes((parsed.from?.address ?? message.from ?? "").trim(), MAX_FIELD_BYTES) ?? "";
  const subject = truncateToBytes(rawSubject, MAX_FIELD_BYTES) ?? "";
  const textBody = truncateToBytes(rawText);
  const htmlBody = truncateToBytes(rawHtml);

  await insertMessage(env.DB, {
    recipient,
    sender,
    subject,
    text_body: textBody,
    html_body: htmlBody,
  });
}

export async function handleScheduled(env: Env, now = Date.now()): Promise<number> {
  const retentionHours = getRetentionHours(env.RETENTION_HOURS);
  const cutoff = now - retentionHours * 60 * 60 * 1000;
  const deleted = await purgeOldMessages(env.DB, cutoff);
  console.log(`Purged ${deleted} message(s) older than ${retentionHours}h`);
  return deleted;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    return app.fetch(request, env, ctx);
  },

  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    await handleIncomingEmail(message, env);
  },

  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    await handleScheduled(env, controller.scheduledTime || Date.now());
  },
} satisfies ExportedHandler<Env>;
