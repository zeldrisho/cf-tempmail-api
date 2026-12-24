import type { Message, NewMessage } from "./types.ts";

// Keep in sync with migrations/0001_init.sql. This bootstrap lets a fresh
// zero-config deployment work even before `cf d1 migrations apply` is run.
const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    recipient TEXT NOT NULL,
    sender TEXT NOT NULL,
    subject TEXT NOT NULL,
    text_body TEXT,
    html_body TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_messages_recipient_created_at
    ON messages (recipient, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_messages_created_at
    ON messages (created_at)`,
  `CREATE TABLE IF NOT EXISTS app_state (
    key TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  )`,
  `INSERT OR IGNORE INTO app_state (key, value)
    SELECT 'message_cursor', COALESCE(MAX(created_at), -1) FROM messages`,
  `CREATE TRIGGER IF NOT EXISTS messages_cursor_after_insert
    AFTER INSERT ON messages
    BEGIN
      UPDATE app_state
      SET value = MAX(value, NEW.created_at)
      WHERE key = 'message_cursor';
    END`,
];

const schemaReady = new WeakMap<D1Database, Promise<void>>();

export function ensureSchema(db: D1Database): Promise<void> {
  const existing = schemaReady.get(db);
  if (existing) return existing;

  const init = (async () => {
    for (const statement of SCHEMA_STATEMENTS) {
      await db.prepare(statement).run();
    }
  })().catch((error: unknown) => {
    schemaReady.delete(db);
    throw error;
  });

  schemaReady.set(db, init);
  return init;
}

export function normalizeAddress(address: string | null | undefined): string {
  if (!address) return "";
  // Addresses arrive from SMTP as literal text; URL decoding belongs at the
  // HTTP boundary only so percent-escaped local parts remain distinct inboxes.
  return address.trim().toLowerCase();
}

function toMessage(row: Message): Message {
  return {
    id: row.id,
    recipient: row.recipient,
    sender: row.sender,
    subject: row.subject,
    text_body: row.text_body,
    html_body: row.html_body,
    created_at: row.created_at,
  };
}

export async function insertMessage(db: D1Database, input: NewMessage): Promise<Message> {
  await ensureSchema(db);
  const message: Message = {
    id: crypto.randomUUID(),
    recipient: normalizeAddress(input.recipient),
    sender: input.sender,
    subject: input.subject,
    text_body: input.text_body,
    html_body: input.html_body,
    created_at: Date.now(),
  };

  const result = await db
    .prepare(
      `INSERT INTO messages (id, recipient, sender, subject, text_body, html_body, created_at)
       VALUES (
         ?, ?, ?, ?, ?, ?,
         MAX(
           ?,
           COALESCE((SELECT value + 1 FROM app_state WHERE key = 'message_cursor'), 0),
           COALESCE((SELECT MAX(created_at) + 1 FROM messages), 0)
         )
       )
       RETURNING created_at`,
    )
    .bind(
      message.id,
      message.recipient,
      message.sender,
      message.subject,
      message.text_body,
      message.html_body,
      message.created_at,
    )
    .first<{ created_at: number }>();

  message.created_at = result?.created_at ?? message.created_at;
  return message;
}

// D1 caps query results at 50 MB, while a single stored message can carry
// ~1 MiB of bodies (two 512 KiB fields). Page through rows and stop once the
// response reaches this byte budget so `limit=100` can never request an
// oversized result set.
export const MAX_LIST_BYTES = 10 * 1024 * 1024;
const LIST_PAGE_SIZE = 10;

function messageByteSize(message: Message, encoder: TextEncoder): number {
  return (
    encoder.encode(message.id).length +
    encoder.encode(message.recipient).length +
    encoder.encode(message.sender).length +
    encoder.encode(message.subject).length +
    encoder.encode(message.text_body ?? "").length +
    encoder.encode(message.html_body ?? "").length
  );
}

export async function listMessages(
  db: D1Database,
  recipient: string,
  limit = 20,
): Promise<Message[]> {
  await ensureSchema(db);
  const address = normalizeAddress(recipient);
  const encoder = new TextEncoder();
  const messages: Message[] = [];
  let totalBytes = 0;

  while (messages.length < limit) {
    const pageSize = Math.min(LIST_PAGE_SIZE, limit - messages.length);
    const { results } = await db
      .prepare(
        `SELECT id, recipient, sender, subject, text_body, html_body, created_at
         FROM messages
         WHERE recipient = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT ? OFFSET ?`,
      )
      .bind(address, pageSize, messages.length)
      .all<Message>();

    const page = (results ?? []).map(toMessage);
    if (page.length === 0) break;

    let truncated = false;
    for (const message of page) {
      const bytes = messageByteSize(message, encoder);
      // Always return the newest message, even if it alone exceeds the budget.
      if (messages.length > 0 && totalBytes + bytes > MAX_LIST_BYTES) {
        truncated = true;
        break;
      }
      messages.push(message);
      totalBytes += bytes;
    }

    if (truncated || page.length < pageSize) break;
  }

  return messages;
}

export async function getLatestMessage(
  db: D1Database,
  recipient: string,
  since = 0,
): Promise<Message | null> {
  await ensureSchema(db);
  const row = await db
    .prepare(
      `SELECT id, recipient, sender, subject, text_body, html_body, created_at
       FROM messages
       WHERE recipient = ? AND created_at > ?
       ORDER BY created_at DESC, rowid DESC
       LIMIT 1`,
    )
    .bind(normalizeAddress(recipient), since)
    .first<Message>();

  return row ? toMessage(row) : null;
}

export async function deleteMessage(db: D1Database, id: string): Promise<number> {
  await ensureSchema(db);
  const result = await db.prepare("DELETE FROM messages WHERE id = ?").bind(id).run();
  return result.meta.changes ?? 0;
}

export async function deleteMessagesByRecipient(
  db: D1Database,
  recipient: string,
): Promise<number> {
  await ensureSchema(db);
  const result = await db
    .prepare("DELETE FROM messages WHERE recipient = ?")
    .bind(normalizeAddress(recipient))
    .run();
  return result.meta.changes ?? 0;
}

export async function purgeOldMessages(db: D1Database, cutoff: number): Promise<number> {
  await ensureSchema(db);
  const result = await db.prepare("DELETE FROM messages WHERE created_at < ?").bind(cutoff).run();
  return result.meta.changes ?? 0;
}
