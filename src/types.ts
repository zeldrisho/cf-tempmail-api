export interface Env {
  DB: D1Database;
  API_KEY?: string;
  ALLOW_PUBLIC_API?: string;
  DEFAULT_DOMAIN?: string;
  RETENTION_HOURS?: string;
}

export interface Message {
  id: string;
  recipient: string;
  sender: string;
  subject: string;
  text_body: string | null;
  html_body: string | null;
  created_at: number;
}

export interface NewMessage {
  recipient: string;
  sender: string;
  subject: string;
  text_body: string | null;
  html_body: string | null;
}
