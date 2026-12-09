-- Risk Summary desktop schema (v2.0.0)
-- Applied idempotently on every app start via db::init().

CREATE TABLE IF NOT EXISTS worksheets (
  id         TEXT PRIMARY KEY,             -- worksheet id (from the app, e.g. "f1w9ix7")
  name       TEXT NOT NULL DEFAULT '',     -- account name, for the list view
  content    TEXT NOT NULL,                -- full worksheet JSON
  created    INTEGER NOT NULL DEFAULT 0,   -- epoch ms
  updated    INTEGER NOT NULL DEFAULT 0    -- epoch ms
);

CREATE INDEX IF NOT EXISTS idx_worksheets_updated ON worksheets (updated DESC);
CREATE INDEX IF NOT EXISTS idx_worksheets_name    ON worksheets (name);

-- Key/value store for app metadata: prefs, mydefaults, collapsed cards,
-- current worksheet id, last tab, last export timestamp.
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Time Machine: dated snapshots of each worksheet. Written automatically
-- (throttled: at most one per 15 minutes per worksheet) plus explicit
-- checkpoints from the File dialog. Pruned to the latest 100 per worksheet.
CREATE TABLE IF NOT EXISTS worksheet_history (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  ws_id    TEXT NOT NULL,
  snapshot TEXT NOT NULL,                -- full worksheet JSON at that moment
  created  INTEGER NOT NULL,             -- epoch ms
  label    TEXT NOT NULL DEFAULT ''      -- '' = automatic, else user label
);

CREATE INDEX IF NOT EXISTS idx_hist_ws ON worksheet_history (ws_id, created DESC);
