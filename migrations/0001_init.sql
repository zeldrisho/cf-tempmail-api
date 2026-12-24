-- cf-tempmail-api initial schema.
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  recipient TEXT NOT NULL,
  sender TEXT NOT NULL,
  subject TEXT NOT NULL,
  text_body TEXT,
  html_body TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_recipient_created_at
  ON messages (recipient, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_created_at
  ON messages (created_at);

CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

INSERT OR IGNORE INTO app_state (key, value)
  SELECT 'message_cursor', COALESCE(MAX(created_at), -1) FROM messages;

CREATE TRIGGER IF NOT EXISTS messages_cursor_after_insert
  AFTER INSERT ON messages
  BEGIN
    UPDATE app_state
    SET value = MAX(value, NEW.created_at)
    WHERE key = 'message_cursor';
  END;
