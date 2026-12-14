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
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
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
pub const HIST_KEEP: i64 = 100; // latest snapshots kept per worksheet
pub const HIST_GLOBAL_KEEP: i64 = 2000; // global snapshot cap across ALL worksheets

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
        // Normal path: snapshot once the throttle window has elapsed. A
        // backwards delta (updated < last snapshot, e.g. clock skew or a
        // restored worksheet with an older stamp) is also eligible — otherwise
        // the negative difference would never exceed the window and snapshots
        // would silently stall for that worksheet.
        Some(t) => updated < t || updated - t >= HIST_THROTTLE_MS,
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
        hist_prune_global(conn)?;
    }
    Ok(())
}

/// Global snapshot cap: per-worksheet pruning alone lets a book of hundreds of
/// accounts grow the history table without bound (100 snapshots x N worksheets
/// of full JSON). Keep the newest HIST_GLOBAL_KEEP rows overall.
pub fn hist_prune_global(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM worksheet_history WHERE id NOT IN
         (SELECT id FROM worksheet_history ORDER BY created DESC LIMIT ?1)",
        params![HIST_GLOBAL_KEEP],
    )?;
    Ok(())
}

/// Delete a worksheet and everything that references it. Without this cascade,
/// history snapshots and attachment rows for deleted accounts orphaned forever
/// and silently grew the database in large books.
pub fn ws_purge(conn: &Connection, ws_id: &str) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM worksheet_history WHERE ws_id = ?1",
        params![ws_id],
    )?;
    conn.execute(
        "DELETE FROM attachment_text WHERE att_id IN
         (SELECT att_id FROM attachments WHERE ws_id = ?1)",
        params![ws_id],
    )?;
    conn.execute("DELETE FROM attachments WHERE ws_id = ?1", params![ws_id])?;
    conn.execute("DELETE FROM worksheets WHERE id = ?1", params![ws_id])?;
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
        hist_prune_global(conn)?;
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
        Ok(HistEntry {
            id: r.get(0)?,
            created: r.get(1)?,
            label: r.get(2)?,
        })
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
pub fn ws_history_checkpoint(
    db: tauri::State<Db>,
    ws_id: String,
    label: String,
) -> Result<(), String> {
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
    fn ws_purge_removes_history_and_attachments() {
        let c = mem();
        save(&c, "w1", "{\"v\":1}", 1000);
        hist_maybe_snapshot(&c, "w1", "{\"v\":1}", 1000).unwrap();
        c.execute(
            "INSERT INTO attachments (ws_id, att_id, name, size, added, searchable)
             VALUES ('w1','a1','x.pdf',1,0,0)",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO attachment_text (att_id, page_no, text) VALUES ('a1',1,'hi')",
            [],
        )
        .unwrap();
        ws_purge(&c, "w1").unwrap();
        let q = |c: &Connection, t: &str| -> i64 {
            c.query_row(&format!("SELECT COUNT(*) FROM {}", t), [], |r| r.get(0))
                .unwrap()
        };
        assert_eq!(q(&c, "worksheets"), 0);
        assert_eq!(q(&c, "worksheet_history"), 0);
        assert_eq!(q(&c, "attachments"), 0);
        assert_eq!(q(&c, "attachment_text"), 0);
    }

    #[test]
    fn hist_global_prune_caps_total_snapshots() {
        let c = mem();
        for i in 0..(HIST_GLOBAL_KEEP + 10) {
            c.execute(
                "INSERT INTO worksheet_history (ws_id, snapshot, created, label) VALUES (?1, '{}', ?2, '')",
                params![format!("w{}", i % 5), i as i64],
            ).unwrap();
        }
        hist_prune_global(&c).unwrap();
        let n: i64 = c
            .query_row("SELECT COUNT(*) FROM worksheet_history", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, HIST_GLOBAL_KEEP);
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
        assert_eq!(
            hist_list(&c, "w1").unwrap().len(),
            1,
            "within throttle window"
        );
        hist_maybe_snapshot(&c, "w1", "c", 1000 + HIST_THROTTLE_MS).unwrap();
        assert_eq!(
            hist_list(&c, "w1").unwrap().len(),
            2,
            "after throttle window"
        );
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
pub fn ws_delete(app: tauri::AppHandle, db: tauri::State<Db>, id: String) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    ws_purge(&conn, &id).map_err(|e| e.to_string())?;
    drop(conn);
    // attachment files live on disk outside the DB; remove them with the rows
    if let Ok(base) = app.path().app_data_dir() {
        let _ = std::fs::remove_dir_all(crate::vault::att_dir_pub(&base, &id));
    }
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
