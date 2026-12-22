-- Dataview v2 Unified Schema (Node SQLite / Cloudflare D1)
-- Multi-dataset + Email/Password RBAC + Multi-photo + QA/Consensus + Assignments + Notifications

CREATE TABLE IF NOT EXISTS datasets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'table', -- 'news' | 'tag' | 'star' | 'image' | 'table'
  review_mode TEXT NOT NULL DEFAULT 'direct', -- 'direct' | 'qa_review' | 'consensus'
  columns_json TEXT DEFAULT '{}',
  created_by TEXT DEFAULT 'system',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL DEFAULT '',
  invite_token TEXT DEFAULT NULL,
  role TEXT NOT NULL DEFAULT 'annotator', -- 'owner' | 'co_admin' | 'annotator' | 'viewer'
  can_label INTEGER NOT NULL DEFAULT 1,
  can_edit_others INTEGER NOT NULL DEFAULT 0,
  can_import INTEGER NOT NULL DEFAULT 0,
  can_delete_dataset INTEGER NOT NULL DEFAULT 0,
  can_export INTEGER NOT NULL DEFAULT 1,
  allowed_datasets_json TEXT NOT NULL DEFAULT '["*"]',
  allowed_task_types_json TEXT NOT NULL DEFAULT '["*"]',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dataset_id INTEGER NOT NULL,
  external_id TEXT NOT NULL,
  source TEXT DEFAULT '',
  date_label TEXT DEFAULT '',
  title TEXT NOT NULL,
  excerpt TEXT DEFAULT '',
  full_text TEXT DEFAULT '',
  image_url TEXT DEFAULT NULL,
  images_json TEXT NOT NULL DEFAULT '[]', -- supports multiple photos per record
  task_type TEXT NOT NULL DEFAULT 'single_choice',
  options_json TEXT DEFAULT '[]',
  metadata_json TEXT DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'labeled'
  qa_status TEXT NOT NULL DEFAULT 'none', -- 'none' | 'in_review' | 'approved' | 'rejected' | 'agreed' | 'disagreement'
  qa_feedback TEXT DEFAULT '',
  assigned_to TEXT DEFAULT NULL, -- username of assigned member
  locked_by TEXT DEFAULT NULL,
  lock_expires_at INTEGER DEFAULT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(dataset_id, external_id),
  FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS annotations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL UNIQUE,
  reviewer TEXT NOT NULL,
  is_external INTEGER NOT NULL DEFAULT 0, -- 1 for AI/imported non-member labels so Team Performance stays clean
  primary_label TEXT NOT NULL,
  value_json TEXT NOT NULL,
  notes TEXT DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
);

-- Dual-blind / multi-reviewer consensus submissions
CREATE TABLE IF NOT EXISTS review_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL,
  reviewer TEXT NOT NULL,
  primary_label TEXT NOT NULL,
  value_json TEXT NOT NULL,
  notes TEXT DEFAULT '',
  updated_at INTEGER NOT NULL,
  UNIQUE(item_id, reviewer),
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
);

-- In-app notifications (task assignments, QA rejections, ownership transfers)
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'info', -- 'assigned' | 'qa_rejected' | 'qa_approved' | 'disagreement' | 'role'
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  dataset_id INTEGER DEFAULT NULL,
  item_id INTEGER DEFAULT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workspace_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_items_dataset_status ON items(dataset_id, status, qa_status);
CREATE INDEX IF NOT EXISTS idx_items_assigned ON items(assigned_to);
CREATE INDEX IF NOT EXISTS idx_annotations_reviewer ON annotations(reviewer, is_external);
CREATE INDEX IF NOT EXISTS idx_submissions_item ON review_submissions(item_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at);


-- ===================================================
-- DATASET RELEASES (SEMVER SNAPSHOTS: v1.0, v1.1, v2.0)
-- ===================================================
CREATE TABLE IF NOT EXISTS dataset_releases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dataset_id INTEGER NOT NULL,
  version TEXT NOT NULL, -- e.g. 'v1.0', 'v1.1', 'v2.0'
  notes TEXT DEFAULT '',
  total_count INTEGER NOT NULL DEFAULT 0,
  labeled_count INTEGER NOT NULL DEFAULT 0,
  snapshot_json TEXT NOT NULL DEFAULT '[]',
  published_by TEXT NOT NULL DEFAULT 'system',
  created_at INTEGER NOT NULL,
  UNIQUE(dataset_id, version),
  FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
);

-- ===================================================
-- API KEYS (REST API + MCP SERVER AUTH)
-- ===================================================
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL, -- e.g. 'dv_live_8f3a...'
  key_hash TEXT UNIQUE NOT NULL,
  last_used_at INTEGER DEFAULT NULL,
  revoked_at INTEGER DEFAULT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- ===================================================
-- ENTERPRISE AUDIT LOG
-- ===================================================
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  actor_role TEXT DEFAULT '',
  action TEXT NOT NULL,
  target TEXT DEFAULT '',
  details TEXT DEFAULT '',
  created_at INTEGER NOT NULL
);

-- ===================================================
-- MODEL EVALUATION & BENCHMARKS (LINKED TO DATASET RELEASES)
-- ===================================================
CREATE TABLE IF NOT EXISTS model_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dataset_id INTEGER NOT NULL,
  release_id INTEGER DEFAULT NULL,
  release_version TEXT DEFAULT '',
  name TEXT NOT NULL,
  model_family TEXT DEFAULT '',
  source_format TEXT NOT NULL DEFAULT 'predictions',
  metrics_json TEXT NOT NULL DEFAULT '{}',
  notes TEXT DEFAULT '',
  uploaded_by TEXT NOT NULL DEFAULT 'system',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE,
  FOREIGN KEY (release_id) REFERENCES dataset_releases(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS model_predictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL,
  item_id INTEGER NOT NULL,
  external_id TEXT NOT NULL,
  predicted_label TEXT NOT NULL DEFAULT '',
  value_json TEXT NOT NULL DEFAULT '{}',
  confidence REAL DEFAULT NULL,
  UNIQUE(run_id, item_id),
  FOREIGN KEY (run_id) REFERENCES model_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_releases_dataset ON dataset_releases(dataset_id, created_at);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_audit_logs_time ON audit_logs(created_at DESC);

-- ===================================================
-- TEAM BOARD (TEXT-BASED DAILY WORK PLAN PER MEMBER)
-- ===================================================
CREATE TABLE IF NOT EXISTS board_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assignee_username TEXT NOT NULL,
  dataset_id INTEGER DEFAULT NULL,
  text TEXT NOT NULL,
  is_done INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_board_tasks_assignee ON board_tasks(assignee_username, is_done, created_at);
CREATE INDEX IF NOT EXISTS idx_model_runs_dataset ON model_runs(dataset_id, created_at);
CREATE INDEX IF NOT EXISTS idx_model_preds_run ON model_predictions(run_id);
