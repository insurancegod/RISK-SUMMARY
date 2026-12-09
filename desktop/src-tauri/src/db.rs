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
    Ok(())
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
