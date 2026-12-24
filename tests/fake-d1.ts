import type { Message } from "../src/types.ts";

interface Row extends Message {
  rowid: number;
}

interface FakeMeta {
  changes: number;
}

interface FakeResult<T> {
  results: T[];
  success: true;
  meta: FakeMeta;
}

function normalizeSql(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}

function publicRow(row: Row): Message {
  const { rowid: _rowid, ...message } = row;
  return message;
}

export class FakeD1 {
  rows: Row[] = [];
  tables = new Set<string>();
  columns = new Map<string, Set<string>>();
  messageCursor = -1;
  private nextRowId = 1;

  prepare(sql: string): FakeStatement {
    return new FakeStatement(this, normalizeSql(sql));
  }

  insert(row: Message): void {
    this.rows.push({ ...row, rowid: this.nextRowId++ });
    this.messageCursor = Math.max(this.messageCursor, row.created_at);
  }

  insertFromValues(values: unknown[]): Message {
    const [id, recipient, sender, subject, textBody, htmlBody, createdAt] = values;
    const latestRow =
      this.rows.length > 0 ? Math.max(...this.rows.map((row) => row.created_at)) + 1 : 0;
    const message: Message = {
      id: String(id),
      recipient: String(recipient),
      sender: String(sender),
      subject: String(subject),
      text_body: typeof textBody === "string" ? textBody : null,
      html_body: typeof htmlBody === "string" ? htmlBody : null,
      created_at: Math.max(Number(createdAt), this.messageCursor + 1, latestRow),
    };
    this.insert(message);
    return message;
  }

  assertTable(name: string): void {
    if (!this.tables.has(name)) throw new Error(`no such table: ${name}`);
  }
}

class FakeStatement {
  private readonly db: FakeD1;
  private readonly sql: string;
  private readonly values: unknown[];

  constructor(db: FakeD1, sql: string, values: unknown[] = []) {
    this.db = db;
    this.sql = sql;
    this.values = values;
  }

  bind(...values: unknown[]): FakeStatement {
    return new FakeStatement(this.db, this.sql, values);
  }

  async run(): Promise<FakeResult<never>> {
    const sql = this.sql;

    if (sql.startsWith("CREATE TABLE")) {
      const match = /^CREATE TABLE IF NOT EXISTS\s+(\w+)/i.exec(sql);
      if (match?.[1]) {
        const table = match[1];
        this.db.tables.add(table);
        const body = sql.slice(sql.indexOf("(") + 1, sql.lastIndexOf(")"));
        const columns = new Set<string>();
        for (const part of body.split(",")) {
          const column = /^\s*(\w+)/.exec(part)?.[1];
          if (column) columns.add(column);
        }
        this.db.columns.set(table, columns);
      }
      return { results: [], success: true, meta: { changes: 0 } };
    }

    if (sql.startsWith("CREATE INDEX") || sql.startsWith("CREATE TRIGGER")) {
      return { results: [], success: true, meta: { changes: 0 } };
    }

    if (sql.startsWith("INSERT OR IGNORE INTO app_state")) {
      this.db.assertTable("app_state");
      for (const row of this.db.rows) {
        this.db.messageCursor = Math.max(this.db.messageCursor, row.created_at);
      }
      return { results: [], success: true, meta: { changes: 0 } };
    }

    if (sql.startsWith("INSERT INTO messages")) {
      this.db.assertTable("messages");
      this.db.insertFromValues(this.values);
      return { results: [], success: true, meta: { changes: 1 } };
    }

    if (sql === "DELETE FROM messages WHERE id = ?") {
      this.db.assertTable("messages");
      const before = this.db.rows.length;
      const id = String(this.values[0]);
      this.db.rows = this.db.rows.filter((row) => row.id !== id);
      return { results: [], success: true, meta: { changes: before - this.db.rows.length } };
    }

    if (sql === "DELETE FROM messages WHERE recipient = ?") {
      this.db.assertTable("messages");
      const before = this.db.rows.length;
      const recipient = String(this.values[0]);
      this.db.rows = this.db.rows.filter((row) => row.recipient !== recipient);
      return { results: [], success: true, meta: { changes: before - this.db.rows.length } };
    }

    if (sql === "DELETE FROM messages WHERE created_at < ?") {
      this.db.assertTable("messages");
      const before = this.db.rows.length;
      const cutoff = Number(this.values[0]);
      this.db.rows = this.db.rows.filter((row) => row.created_at >= cutoff);
      return { results: [], success: true, meta: { changes: before - this.db.rows.length } };
    }

    throw new Error(`Unsupported fake D1 run statement: ${sql}`);
  }

  async all<T>(): Promise<FakeResult<T>> {
    if (!this.sql.startsWith("SELECT") || !this.sql.includes("FROM messages")) {
      throw new Error(`Unsupported fake D1 all statement: ${this.sql}`);
    }
    this.db.assertTable("messages");

    const recipient = String(this.values[0]);
    const cursorCreatedAt = Number(this.values[1]);
    const cursorRowid = Number(this.values[2]);
    const limit = Number(this.values[3]);
    const results = this.db.rows
      .filter(
        (row) =>
          row.recipient === recipient &&
          (row.created_at < cursorCreatedAt ||
            (row.created_at === cursorCreatedAt && row.rowid < cursorRowid)),
      )
      .toSorted((a, b) => b.created_at - a.created_at || b.rowid - a.rowid)
      .slice(0, limit)
      .map((row) => ({ ...row })) as unknown as T[];

    return { results, success: true, meta: { changes: 0 } };
  }

  async first<T>(): Promise<T | null> {
    if (this.sql.startsWith("INSERT INTO messages")) {
      this.db.assertTable("messages");
      const message = this.db.insertFromValues(this.values);
      return { created_at: message.created_at } as unknown as T;
    }
    if (!this.sql.startsWith("SELECT") || !this.sql.includes("LIMIT 1")) {
      throw new Error(`Unsupported fake D1 first statement: ${this.sql}`);
    }
    this.db.assertTable("messages");

    const recipient = String(this.values[0]);
    const since = Number(this.values[1] ?? 0);
    const row = this.db.rows
      .filter((candidate) => candidate.recipient === recipient && candidate.created_at > since)
      .toSorted((a, b) => b.created_at - a.created_at || b.rowid - a.rowid)[0];

    return (row ? publicRow(row) : null) as unknown as T | null;
  }
}
