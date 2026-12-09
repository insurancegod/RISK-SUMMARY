//! SQLite storage layer.
//!
//! Two tables:
//!   worksheets — one row per risk-summary worksheet (full JSON in `content`)
//!   meta       — key/value pairs for app prefs and state
//!
//! The DB file lives in the platform app-data dir:
//!   macOS:  ~/Library/Application Support/com.risksummary.desktop/risk-summary.db
//!   Windows:%APPDATA%\com.risksummary.desktop\risk-summary.db
//!   Linux:  ~/.local/share/com.risksummary.desktop/risk-summary.db

use rusqlite::{params, Connection};
use serde::Serialize;
use std::sync::Mutex;
use tauri::Manager;

pub struct Db(pub Mutex<Connection>);

const SCHEMA: &str = include_str!("../migrations/001_initial.sql");

/// Open (or create) the database and apply the schema. Called once at startup.
pub fn init(app: &tauri::App) -> tauri::Result<()> {
    let dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&dir)?;
    let conn = Connection::open(dir.join("risk-summary.db"))
        .map_err(|e| std::io::Error::other(format!("could not open database: {e}")))?;
    conn.execute_batch(SCHEMA)
        .map_err(|e| std::io::Error::other(format!("could not apply schema: {e}")))?;
    app.manage(Db(Mutex::new(conn)));
    Ok(())
}

/// One entry of the worksheet index (what the File dialog lists).
#[derive(Serialize)]
pub struct WsIndex {
    pub id: String,
    pub name: String,
    pub updated: i64,
}

#[tauri::command]
pub fn ws_list(db: tauri::State<Db>) -> Result<Vec<WsIndex>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT id, name, updated FROM worksheets ORDER BY updated DESC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(WsIndex {
                id: r.get(0)?,
                name: r.get(1)?,
                updated: r.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// Returns the raw worksheet JSON, or None if the id is unknown.
#[tauri::command]
pub fn ws_get(db: tauri::State<Db>, id: String) -> Result<Option<String>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT content FROM worksheets WHERE id = ?1")
        .map_err(|e| e.to_string())?;
    let mut rows = stmt
        .query_map(params![id], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    match rows.next() {
        Some(v) => Ok(Some(v.map_err(|e| e.to_string())?)),
        None => Ok(None),
    }
}

/// Insert or update a worksheet row.
#[tauri::command]
pub fn ws_save(
    db: tauri::State<Db>,
    id: String,
    name: String,
    created: i64,
    updated: i64,
    content: String,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO worksheets (id, name, content, created, updated)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           content = excluded.content,
           updated = excluded.updated",
        params![id, name, content, created, updated],
    )
    .map_err(|e| e.to_string())?;
    hist_maybe_snapshot(&conn, &id, &content, updated)
        .map_err(|e| format!("history snapshot failed: {e}"))?;
    Ok(())
}

/* ---------- Time Machine: worksheet history ---------- */

pub const HIST_THROTTLE_MS: i64 = 15 * 60 * 1000; // at most one auto-snapshot per 15 min
pub const HIST_KEEP: i64 = 100;                    // latest snapshots kept per worksheet

/// Insert an automatic snapshot if the last one is older than the throttle
/// window (or none exists). Prunes to the latest HIST_KEEP rows.
pub fn hist_maybe_snapshot(
    conn: &Connection,
    ws_id: &str,
    content: &str,
    updated: i64,
) -> rusqlite::Result<()> {
    let last: Option<i64> = conn.query_row(
        "SELECT MAX(created) FROM worksheet_history WHERE ws_id = ?1",
        params![ws_id],
        |r| r.get(0),
    )?;
    let due = match last {
        None => true,
        Some(t) => updated - t >= HIST_THROTTLE_MS,
    };
    if due {
        conn.execute(
            "INSERT INTO worksheet_history (ws_id, snapshot, created, label) VALUES (?1, ?2, ?3, '')",
            params![ws_id, content, updated],
        )?;
        conn.execute(
            "DELETE FROM worksheet_history WHERE ws_id = ?1 AND id NOT IN
             (SELECT id FROM worksheet_history WHERE ws_id = ?1 ORDER BY created DESC LIMIT ?2)",
            params![ws_id, HIST_KEEP],
        )?;
    }
    Ok(())
}

/// Force a labelled snapshot of the worksheet's current content.
pub fn hist_checkpoint(conn: &Connection, ws_id: &str, label: &str) -> rusqlite::Result<()> {
    let content: Option<String> = conn.query_row(
        "SELECT content FROM worksheets WHERE id = ?1",
        params![ws_id],
        |r| r.get(0),
    )?;
    if let Some(c) = content {
        conn.execute(
            "INSERT INTO worksheet_history (ws_id, snapshot, created, label) VALUES (?1, ?2, ?3, ?4)",
            params![ws_id, c, chrono_now_ms(), label],
        )?;
    }
    Ok(())
}

fn chrono_now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[derive(Serialize)]
pub struct HistEntry {
    pub id: i64,
    pub created: i64,
    pub label: String,
}

/// Newest-first list of snapshot metadata for one worksheet.
pub fn hist_list(conn: &Connection, ws_id: &str) -> rusqlite::Result<Vec<HistEntry>> {
    let mut stmt = conn.prepare(
        "SELECT id, created, label FROM worksheet_history WHERE ws_id = ?1 ORDER BY created DESC",
    )?;
    let rows = stmt.query_map(params![ws_id], |r| {
        Ok(HistEntry { id: r.get(0)?, created: r.get(1)?, label: r.get(2)? })
    })?;
    rows.collect()
}

#[tauri::command]
pub fn ws_history(db: tauri::State<Db>, ws_id: String) -> Result<Vec<HistEntry>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    hist_list(&conn, &ws_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn ws_history_get(db: tauri::State<Db>, id: i64) -> Result<Option<String>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT snapshot FROM worksheet_history WHERE id = ?1")
        .map_err(|e| e.to_string())?;
    let mut rows = stmt
        .query_map(params![id], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    match rows.next() {
        Some(v) => Ok(Some(v.map_err(|e| e.to_string())?)),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn ws_history_checkpoint(db: tauri::State<Db>, ws_id: String, label: String) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    hist_checkpoint(&conn, &ws_id, &label).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c
    }

    fn save(conn: &Connection, id: &str, content: &str, updated: i64) {
        conn.execute(
            "INSERT INTO worksheets (id, name, content, created, updated) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET content = excluded.content, updated = excluded.updated",
            params![id, "t", content, 0, updated],
        ).unwrap();
    }

    #[test]
    fn first_save_snapshots_immediately() {
        let c = mem();
        hist_maybe_snapshot(&c, "w1", "{\"v\":1}", 1000).unwrap();
        assert_eq!(hist_list(&c, "w1").unwrap().len(), 1);
    }

    #[test]
    fn throttle_blocks_rapid_snapshots() {
        let c = mem();
        hist_maybe_snapshot(&c, "w1", "a", 1000).unwrap();
        hist_maybe_snapshot(&c, "w1", "b", 1000 + HIST_THROTTLE_MS - 1).unwrap();
        assert_eq!(hist_list(&c, "w1").unwrap().len(), 1, "within throttle window");
        hist_maybe_snapshot(&c, "w1", "c", 1000 + HIST_THROTTLE_MS).unwrap();
        assert_eq!(hist_list(&c, "w1").unwrap().len(), 2, "after throttle window");
    }

    #[test]
    fn prune_keeps_latest_only() {
        let c = mem();
        for i in 0..(HIST_KEEP + 25) {
            // bypass throttle by spacing updates
            hist_maybe_snapshot(&c, "w1", &format!("v{i}"), i * (HIST_THROTTLE_MS + 1)).unwrap();
        }
        let list = hist_list(&c, "w1").unwrap();
        assert_eq!(list.len(), HIST_KEEP as usize);
        // newest first
        assert!(list[0].created >= list[list.len() - 1].created);
    }

    #[test]
    fn checkpoint_labels_and_reads_back() {
        let c = mem();
        save(&c, "w1", "{\"v\":1}", 500);
        hist_checkpoint(&c, "w1", "pre-renewal").unwrap();
        let list = hist_list(&c, "w1").unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].label, "pre-renewal");
    }
}

#[tauri::command]
pub fn ws_delete(db: tauri::State<Db>, id: String) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM worksheets WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn meta_get(db: tauri::State<Db>, key: String) -> Result<Option<String>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT value FROM meta WHERE key = ?1")
        .map_err(|e| e.to_string())?;
    let mut rows = stmt
        .query_map(params![key], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    match rows.next() {
        Some(v) => Ok(Some(v.map_err(|e| e.to_string())?)),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn meta_set(db: tauri::State<Db>, key: String, value: String) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO meta (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}
