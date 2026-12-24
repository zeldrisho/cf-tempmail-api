import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import {
  deleteMessage,
  ensureSchema,
  getLatestMessage,
  insertMessage,
  listMessages,
  normalizeAddress,
} from "../src/db.ts";

const input = {
  recipient: "fresh@mail.example.com",
  sender: "noreply@service.example",
  subject: "Fresh schema",
  text_body: "Your code is 112233.",
  html_body: null,
};

const migration = await readFile(new URL("../migrations/0001_init.sql", import.meta.url), "utf8");

function splitStatements(sql) {
  const statements = [];
  let current = [];
  let inTrigger = false;
  for (const line of sql.split("\n")) {
    const trimmed = line.trim();
    if (!inTrigger && trimmed.startsWith("--")) continue;
    current.push(line);
    if (/^CREATE\s+TRIGGER\b/i.test(trimmed)) inTrigger = true;
    if ((inTrigger && /^END\s*;$/i.test(trimmed)) || (!inTrigger && trimmed.endsWith(";"))) {
      statements.push(current.join("\n"));
      current = [];
      inTrigger = false;
    }
  }
  return statements;
}

async function applyMigrations(db) {
  for (const statement of splitStatements(migration)) {
    await db.prepare(statement).run();
  }
}

const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    script: "export default { fetch() { return new Response('ok'); } }",
    d1Databases: {
      DB: `fresh-test-db-${crypto.randomUUID()}`,
      MIGRATED_FIRST: `migrated-first-db-${crypto.randomUUID()}`,
    },
  }),
);

try {
  const db = await mf.getD1Database("DB");
  assert.equal(normalizeAddress(" Fresh@Mail.Example.com "), "fresh@mail.example.com");

  const originalNow = Date.now;
  let first;
  let second;
  let third;
  try {
    Date.now = () => 1_800_000_000_000;
    // Worker lazy bootstrap runs first, then the documented migration SQL is applied.
    first = await insertMessage(db, input);
    second = await insertMessage(db, { ...input, subject: "Second schema" });
    await applyMigrations(db);
    await deleteMessage(db, second.id);
    third = await insertMessage(db, { ...input, subject: "After delete" });
  } finally {
    Date.now = originalNow;
  }

  assert.equal(first.recipient, "fresh@mail.example.com");
  assert.equal(first.created_at, 1_800_000_000_000);
  assert.equal(second.created_at, first.created_at + 1);
  assert.equal(third.created_at, second.created_at + 1);
  assert.deepEqual(await listMessages(db, first.recipient, 10), [third, first]);
  assert.equal((await getLatestMessage(db, first.recipient))?.id, third.id);
  assert.equal((await getLatestMessage(db, first.recipient, second.created_at))?.id, third.id);

  // Applying migrations first and then letting the Worker ensure the schema is also safe.
  const migratedFirst = await mf.getD1Database("MIGRATED_FIRST");
  await applyMigrations(migratedFirst);
  await ensureSchema(migratedFirst);
  await ensureSchema(migratedFirst);
  const afterMigration = await insertMessage(migratedFirst, {
    ...input,
    recipient: "migrated@mail.example.com",
  });
  assert.equal(afterMigration.recipient, "migrated@mail.example.com");
} finally {
  await mf.dispose();
}
