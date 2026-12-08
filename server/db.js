import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'tracker.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company TEXT NOT NULL,
  company_key TEXT NOT NULL,
  job_title TEXT,
  applied INTEGER NOT NULL DEFAULT 1,        -- 0 = recruiter outreach only, never applied
  submitted INTEGER NOT NULL DEFAULT 0,      -- a confirmation/received email exists (or manual)
  applied_at INTEGER,
  status TEXT NOT NULL DEFAULT 'Applied',
  status_source TEXT NOT NULL DEFAULT 'ai',  -- ai | manual
  source TEXT NOT NULL DEFAULT 'email',      -- email | manual
  last_email_at INTEGER,
  last_inbound_at INTEGER,                   -- last email that was a real response
  next_interview_at INTEGER,
  recruiter_name TEXT,
  recruiter_email TEXT,
  notes TEXT,
  followup_done_at INTEGER,
  manual_fields TEXT NOT NULL DEFAULT '[]',  -- fields the user edited (confirmed data)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_app_company ON applications(company_key);

CREATE TABLE IF NOT EXISTS emails (
  id TEXT PRIMARY KEY,                -- Gmail message id
  thread_id TEXT,
  from_name TEXT,
  from_email TEXT,
  to_email TEXT,
  subject TEXT,
  snippet TEXT,
  body_text TEXT,
  received_at INTEGER,
  is_unread INTEGER DEFAULT 0,
  labels TEXT,
  is_job_related INTEGER,
  category TEXT,
  confidence REAL,
  needs_review INTEGER DEFAULT 0,
  is_automated INTEGER DEFAULT 0,
  company TEXT,
  job_title TEXT,
  recruiter_name TEXT,
  recruiter_email TEXT,
  application_date INTEGER,
  status TEXT,
  interview_at INTEGER,
  interview_type TEXT,
  meeting_link TEXT,
  action_items TEXT DEFAULT '[]',
  action_required INTEGER DEFAULT 0,
  action_deadline INTEGER,
  summary TEXT,
  classified_by TEXT,                 -- ai | heuristic | manual | filter
  handled INTEGER DEFAULT 0,          -- user dismissed in the dashboard (Gmail untouched)
  application_id INTEGER REFERENCES applications(id) ON DELETE SET NULL,
  processed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_email_thread ON emails(thread_id);
CREATE INDEX IF NOT EXISTS idx_email_app ON emails(application_id);
CREATE INDEX IF NOT EXISTS idx_email_received ON emails(received_at);

CREATE TABLE IF NOT EXISTS interviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER REFERENCES applications(id) ON DELETE CASCADE,
  email_id TEXT REFERENCES emails(id) ON DELETE SET NULL,
  thread_id TEXT,
  type TEXT,                 -- Recruiter Call | Phone Screen | Technical | HR | Final Round | Interview
  scheduled_at INTEGER,
  meeting_link TEXT,
  recruiter TEXT,
  rescheduled INTEGER DEFAULT 0,
  source TEXT DEFAULT 'ai',  -- ai | manual
  notes TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_int_app ON interviews(application_id);
`);

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return row.value; }
}

export function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

export function deleteSetting(key) {
  db.prepare('DELETE FROM settings WHERE key = ?').run(key);
}

export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
