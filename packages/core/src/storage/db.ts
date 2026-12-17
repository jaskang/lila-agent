import { DatabaseSync } from "node:sqlite";

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS spaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  template_id TEXT,
  description TEXT,
  config_json TEXT NOT NULL DEFAULT '{}',
  archived_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS space_topics (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#3b82f6',
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS bots (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  role_key TEXT NOT NULL,
  name TEXT NOT NULL,
  is_lead INTEGER NOT NULL DEFAULT 0,
  system_prompt TEXT NOT NULL,
  model_profile TEXT NOT NULL DEFAULT 'lead',
  executor_kind TEXT NOT NULL DEFAULT 'builtin',
  executor_config_json TEXT NOT NULL DEFAULT '{}',
  allowed_tools_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'idle'
);

CREATE TABLE IF NOT EXISTS message_summaries (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  topic_ids_json TEXT NOT NULL DEFAULT '[]',
  first_message_id TEXT NOT NULL,
  last_message_id TEXT NOT NULL,
  summary_text TEXT NOT NULL,
  key_decisions_json TEXT NOT NULL DEFAULT '[]',
  related_task_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  topic_id TEXT REFERENCES space_topics(id) ON DELETE SET NULL,
  sender_type TEXT NOT NULL,
  sender_bot_id TEXT REFERENCES bots(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'chat',
  content TEXT NOT NULL,
  meta_json TEXT,
  archived_in_summary_id TEXT REFERENCES message_summaries(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_space_created ON messages(space_id, created_at);

CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  topic_id TEXT REFERENCES space_topics(id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  source_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  updated_by TEXT NOT NULL DEFAULT 'ai',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  topic_id TEXT REFERENCES space_topics(id) ON DELETE SET NULL,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  brief_json TEXT NOT NULL,
  external_session_id TEXT,
  status TEXT NOT NULL,
  progress_text TEXT,
  result_summary TEXT,
  error_text TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_tasks_space_status ON tasks(space_id, status);

CREATE TABLE IF NOT EXISTS task_steps (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  step_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_task_steps_task_seq ON task_steps(task_id, seq);

CREATE TABLE IF NOT EXISTS pending_items (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  topic_id TEXT REFERENCES space_topics(id) ON DELETE SET NULL,
  task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  preview_json TEXT NOT NULL,
  action_payload_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  user_response_json TEXT,
  executed_at TEXT,
  execution_result_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pending_space_status ON pending_items(space_id, status);

CREATE TABLE IF NOT EXISTS connector_accounts (
  id TEXT PRIMARY KEY,
  connector_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  auth_state TEXT NOT NULL,
  secret_ref TEXT NOT NULL,
  meta_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS space_scopes (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES connector_accounts(id) ON DELETE CASCADE,
  topic_id TEXT REFERENCES space_topics(id) ON DELETE SET NULL,
  scope_external_id TEXT NOT NULL,
  scope_name TEXT NOT NULL,
  scope_type TEXT NOT NULL,
  permissions_json TEXT NOT NULL DEFAULT '{}',
  urgent_rules_json TEXT NOT NULL DEFAULT '{}',
  sync_cursor TEXT,
  last_synced_at TEXT
);

CREATE TABLE IF NOT EXISTS external_events (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES connector_accounts(id) ON DELETE CASCADE,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  scope_id TEXT NOT NULL REFERENCES space_scopes(id) ON DELETE CASCADE,
  topic_id TEXT REFERENCES space_topics(id) ON DELETE SET NULL,
  connector_id TEXT NOT NULL,
  external_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  author TEXT NOT NULL,
  title TEXT,
  body TEXT NOT NULL,
  raw_url TEXT,
  occurred_at TEXT NOT NULL,
  ingested_at TEXT NOT NULL,
  is_urgent INTEGER NOT NULL DEFAULT 0,
  digested_at TEXT,
  UNIQUE(account_id, external_id)
);

CREATE INDEX IF NOT EXISTS idx_events_space_occurred ON external_events(space_id, occurred_at);

-- WhatsApp is account-wide. Only delivery state (digest and urgency) belongs to a space.
CREATE TABLE IF NOT EXISTS whatsapp_sync (
  account_id TEXT PRIMARY KEY REFERENCES connector_accounts(id) ON DELETE CASCADE,
  last_pk INTEGER NOT NULL, anchor TEXT, initialized INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES connector_accounts(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL, jid TEXT NOT NULL, author TEXT NOT NULL,
  title TEXT, body TEXT NOT NULL, occurred_at TEXT NOT NULL, ingested_at TEXT NOT NULL,
  UNIQUE(account_id, external_id)
);
CREATE INDEX IF NOT EXISTS whatsapp_chat ON whatsapp_messages(account_id, jid, occurred_at);
CREATE TABLE IF NOT EXISTS whatsapp_delivery (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES whatsapp_messages(id) ON DELETE CASCADE,
  is_urgent INTEGER NOT NULL DEFAULT 0, digested_at TEXT,
  PRIMARY KEY (space_id, message_id)
);
CREATE INDEX IF NOT EXISTS whatsapp_delivery_message ON whatsapp_delivery(message_id);
CREATE VIEW IF NOT EXISTS space_events AS
  SELECT e.*, e.id AS source_id FROM external_events e WHERE connector_id <> 'whatsapp'
  UNION ALL
  SELECT m.id || ':' || s.space_id, m.account_id, s.space_id, s.id, s.topic_id, 'whatsapp',
         m.external_id, 'message', m.author, m.title, m.body, NULL, m.occurred_at, m.ingested_at,
         COALESCE(d.is_urgent, 0), d.digested_at, m.id
    FROM whatsapp_messages m
    JOIN space_scopes s ON s.account_id=m.account_id AND s.scope_external_id IN (m.jid, '*')
    LEFT JOIN whatsapp_delivery d ON d.message_id=m.id AND d.space_id=s.space_id
   WHERE COALESCE(json_extract(s.permissions_json,'$.enabled'),1)
     AND (s.scope_external_id <> '*' OR NOT EXISTS (
       SELECT 1 FROM space_scopes exact WHERE exact.space_id=s.space_id
         AND exact.account_id=m.account_id AND exact.scope_external_id=m.jid
         AND COALESCE(json_extract(exact.permissions_json,'$.enabled'),1)
     ));

CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  cron_expr TEXT NOT NULL,
  timezone TEXT NOT NULL,
  kind TEXT NOT NULL,
  prompt_template TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run_at TEXT,
  next_run_at TEXT
);

CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  topic_id TEXT REFERENCES space_topics(id) ON DELETE SET NULL,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  file_path TEXT NOT NULL,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_attachments (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  kind TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_attachments_space ON chat_attachments(space_id, created_at);
CREATE INDEX IF NOT EXISTS idx_chat_attachments_message ON chat_attachments(message_id);

CREATE TABLE IF NOT EXISTS model_providers (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  base_url TEXT,
  secret_ref TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS model_profiles (
  profile TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES model_providers(id) ON DELETE CASCADE,
  model_id TEXT NOT NULL,
  temperature REAL,
  reasoning_effort TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS model_usage_logs (
  id TEXT PRIMARY KEY,
  profile TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  provider_kind TEXT NOT NULL,
  model_id TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cached_input_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_model_usage_created ON model_usage_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_model_usage_provider ON model_usage_logs(provider_id, created_at);

CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
  message_id UNINDEXED,
  space_id UNINDEXED,
  content,
  tokenize = 'unicode61'
);

CREATE VIRTUAL TABLE IF NOT EXISTS external_events_fts USING fts5(
  event_id UNINDEXED,
  space_id UNINDEXED,
  title,
  body,
  author,
  tokenize = 'unicode61'
);
CREATE TRIGGER IF NOT EXISTS whatsapp_cleanup AFTER DELETE ON whatsapp_messages
BEGIN DELETE FROM external_events_fts WHERE event_id = OLD.id; END;
`;

export function openCoreDatabase(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA_SQL);
  const profileCols = db
    .prepare("PRAGMA table_info(model_profiles)")
    .all() as Array<{ name?: string }>;
  if (!profileCols.some((col) => col.name === "reasoning_effort")) {
    db.exec("ALTER TABLE model_profiles ADD COLUMN reasoning_effort TEXT");
  }
  return db;
}
