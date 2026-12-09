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
