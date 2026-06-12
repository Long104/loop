-- tasks table
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  directory TEXT NOT NULL DEFAULT '',
  task TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | running | done | failed
  priority INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT,
  exit_code INTEGER,
  output TEXT
);

-- results table
CREATE TABLE IF NOT EXISTS results (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  agent TEXT NOT NULL,        -- opencode | claude-code | custom
  skills_used TEXT,           -- JSON array
  exit_code INTEGER,
  output_summary TEXT,
  files_changed TEXT,         -- JSON array
  created_at TEXT DEFAULT (datetime('now'))
);

-- skills table
CREATE TABLE IF NOT EXISTS skills (
  name TEXT PRIMARY KEY,
  source TEXT NOT NULL,        -- builtin | local | remote
  description TEXT,
  version TEXT,
  installed_at TEXT DEFAULT (datetime('now'))
);
