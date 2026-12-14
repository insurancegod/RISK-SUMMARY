//! Loss Run Vault: PDF attachments per worksheet, extracted page text,
//! and vault-wide search. Files live under <app_data>/attachments/<ws_id>/.

use rusqlite::{params, Connection};
use serde::Serialize;
use std::path::PathBuf;

#[derive(Serialize)]
pub struct AttRow {
    pub att_id: String,
    pub name: String,
    pub size: i64,
    pub added: i64,
    pub searchable: bool,
}

#[derive(Serialize)]
pub struct SearchHit {
    pub att_id: String,
    pub ws_id: String,
    pub name: String,
    pub page: i64,
    pub snippet: String,
}

fn att_dir(base: &std::path::Path, ws_id: &str) -> PathBuf {
    base.join("attachments").join(ws_id)
}

fn safe_ext(name: &str) -> String {
    let ext = name.rsplit('.').next().unwrap_or("pdf").to_lowercase();
    let clean: String = ext.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    if clean.is_empty() {
        "pdf".to_string()
    } else {
        clean
    }
}

/// Insert the attachment row (file write happens in the command wrapper).
pub fn att_insert(
    conn: &Connection,
    ws_id: &str,
    att_id: &str,
    name: &str,
    size: i64,
) -> rusqlite::Result<()> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    conn.execute(
        "INSERT OR REPLACE INTO attachments (ws_id, att_id, name, size, added, searchable)
         VALUES (?1, ?2, ?3, ?4, ?5, 0)",
        params![ws_id, att_id, name, size, now],
    )?;
    Ok(())
}

pub fn att_list(conn: &Connection, ws_id: &str) -> rusqlite::Result<Vec<AttRow>> {
    let mut stmt = conn.prepare(
        "SELECT att_id, name, size, added, searchable FROM attachments WHERE ws_id = ?1 ORDER BY added DESC",
    )?;
    let rows = stmt.query_map(params![ws_id], |r| {
        Ok(AttRow {
            att_id: r.get(0)?,
            name: r.get(1)?,
            size: r.get(2)?,
            added: r.get(3)?,
            searchable: r.get::<_, i64>(4)? != 0,
        })
    })?;
    rows.collect()
}

/// Store extracted page text and flip the searchable flag.
pub fn att_index(conn: &Connection, att_id: &str, pages: &[(i64, String)]) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM attachment_text WHERE att_id = ?1",
        params![att_id],
    )?;
    let mut any = false;
    for (page, text) in pages {
        if !text.trim().is_empty() {
            conn.execute(
                "INSERT INTO attachment_text (att_id, page_no, text) VALUES (?1, ?2, ?3)",
                params![att_id, page, text],
            )?;
            any = true;
        }
    }
    conn.execute(
        "UPDATE attachments SET searchable = ?1 WHERE att_id = ?2",
        params![any as i64, att_id],
    )?;
    Ok(())
}

pub fn att_delete(conn: &Connection, att_id: &str) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM attachment_text WHERE att_id = ?1",
        params![att_id],
    )?;
    conn.execute("DELETE FROM attachments WHERE att_id = ?1", params![att_id])?;
    Ok(())
}

/// Delete every attachment row + text for a worksheet (files removed by
/// the command wrapper via vault_delete_ws).
pub fn purge_rows(conn: &Connection, ws_id: &str) -> rusqlite::Result<()> {
    let ids: Vec<String> = {
        let mut stmt = conn.prepare("SELECT att_id FROM attachments WHERE ws_id = ?1")?;
        let rows = stmt.query_map(params![ws_id], |r| r.get::<_, String>(0))?;
        rows.filter_map(|r| r.ok()).collect()
    };
    for id in &ids {
        conn.execute("DELETE FROM attachment_text WHERE att_id = ?1", params![id])?;
    }
    conn.execute("DELETE FROM attachments WHERE ws_id = ?1", params![ws_id])?;
    Ok(())
}

/// Case-insensitive LIKE search over page text with a ±80-char snippet.
pub fn vault_search_rows(
    conn: &Connection,
    query: &str,
    limit: i64,
) -> rusqlite::Result<Vec<SearchHit>> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let like = format!("%{}%", q);
    let mut stmt = conn.prepare(
        "SELECT a.att_id, a.ws_id, a.name, t.page_no, t.text
         FROM attachment_text t JOIN attachments a ON a.att_id = t.att_id
         WHERE t.text LIKE ?1
         ORDER BY a.added DESC LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![like, limit], |r| {
        let att_id: String = r.get(0)?;
        let ws_id: String = r.get(1)?;
        let name: String = r.get(2)?;
        let page: i64 = r.get(3)?;
        let text: String = r.get(4)?;
        Ok(SearchHit {
            att_id,
            ws_id,
            name,
            page,
            snippet: snippet(&text, q),
        })
    })?;
    rows.collect()
}

/// Snap a byte offset to a character boundary so `text[lo..hi]` can
/// never panic on multibyte input: `lo` floors to the boundary at or
/// before the offset, `hi` ceils to the boundary at or after it. Both
/// are clamped to the string length first.
fn win_start(s: &str, i: usize) -> usize {
    let mut i = i.min(s.len());
    while i > 0 && !s.is_char_boundary(i) {
        i -= 1;
    }
    i
}
fn win_end(s: &str, i: usize) -> usize {
    let mut i = i.min(s.len());
    while i < s.len() && !s.is_char_boundary(i) {
        i += 1;
    }
    i
}

fn snippet(text: &str, q: &str) -> String {
    let lower = text.to_lowercase();
    let ql = q.to_lowercase();
    match lower.find(&ql) {
        None => text.chars().take(160).collect(),
        Some(pos) => {
            // `find` returns a byte offset into `lower`, and lowercasing
            // can shift byte lengths for a few codepoints — so clamp both
            // window ends against `text` and snap them to char boundaries.
            // Multibyte chars (em dash, curly quote — common in loss-run
            // PDFs) can then never be split mid-character.
            let start = win_start(text, pos.saturating_sub(80));
            let end = win_end(text, (pos + ql.len() + 80).min(text.len()));
            let end = end.max(start);
            let mut s = String::new();
            if start > 0 {
                s.push('…');
            }
            s.push_str(&text[start..end].trim());
            if end < text.len() {
                s.push('…');
            }
            s
        }
    }
}

pub fn safe_ext_pub(name: &str) -> String {
    safe_ext(name)
}
pub fn att_dir_pub(base: &std::path::Path, ws_id: &str) -> PathBuf {
    att_dir(base, ws_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(include_str!("../migrations/001_initial.sql"))
            .unwrap();
        c
    }

    #[test]
    fn attach_index_search_roundtrip() {
        let c = mem();
        att_insert(&c, "ws1", "a1", "loss-runs-2024.pdf", 12345).unwrap();
        att_index(
            &c,
            "a1",
            &[
                (
                    1,
                    "Claim 44821 slip and fall at the Fresno distribution center".to_string(),
                ),
                (2, "Products recall — private label goods".to_string()),
            ],
        )
        .unwrap();
        let hits = vault_search_rows(&c, "slip and fall", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].page, 1);
        assert!(hits[0].snippet.contains("slip and fall"));
        let list = att_list(&c, "ws1").unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].searchable);
    }

    #[test]
    fn scanned_pdf_stays_unsearchable() {
        let c = mem();
        att_insert(&c, "ws1", "a2", "scan.pdf", 999).unwrap();
        att_index(&c, "a2", &[(1, "   ".to_string())]).unwrap();
        let list = att_list(&c, "ws1").unwrap();
        assert!(!list[0].searchable);
        assert_eq!(vault_search_rows(&c, "anything", 10).unwrap().len(), 0);
    }

    #[test]
    fn purge_removes_rows_and_text() {
        let c = mem();
        att_insert(&c, "ws1", "a3", "x.pdf", 1).unwrap();
        att_index(&c, "a3", &[(1, "text here".to_string())]).unwrap();
        purge_rows(&c, "ws1").unwrap();
        assert!(att_list(&c, "ws1").unwrap().is_empty());
        assert_eq!(vault_search_rows(&c, "text", 10).unwrap().len(), 0);
    }

    #[test]
    fn snippet_extracts_around_match() {
        let long = "x".repeat(200) + "CLAIM 999 open" + &"y".repeat(200);
        let s = snippet(&long, "claim 999");
        assert!(s.contains("CLAIM 999"));
        assert!(s.starts_with('…'));
    }

    #[test]
    fn snippet_never_splits_multibyte_chars() {
        // Match placed so the -80 window lands inside the 3-byte em dash;
        // a raw byte slice would panic here, char-safe boundaries must not.
        let text = "a".repeat(78) + "—" + &"b".repeat(78) + "CLAIM 999 open";
        let s = snippet(&text, "claim 999");
        assert!(s.contains("CLAIM 999"));
    }
}

/* ---------- tauri command wrappers (file I/O + DB) ---------- */

use crate::db::Db;
use tauri::Manager;

#[derive(serde::Deserialize)]
pub struct PageText {
    pub page: i64,
    pub text: String,
}

#[tauri::command]
pub fn attachment_add(
    app: tauri::AppHandle,
    db: tauri::State<Db>,
    ws_id: String,
    att_id: String,
    name: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let dir = att_dir_pub(&base, &ws_id);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("{}.{}", att_id, safe_ext_pub(&name)));
    std::fs::write(&path, &bytes).map_err(|e| format!("could not write file: {e}"))?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    att_insert(&conn, &ws_id, &att_id, &name, bytes.len() as i64).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn attachment_list(db: tauri::State<Db>, ws_id: String) -> Result<Vec<AttRow>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    att_list(&conn, &ws_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn attachment_get(
    app: tauri::AppHandle,
    db: tauri::State<Db>,
    att_id: String,
) -> Result<Vec<u8>, String> {
    let name: String = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.query_row(
            "SELECT name FROM attachments WHERE att_id = ?1",
            params![&att_id],
            |r| r.get(0),
        )
        .map_err(|e| format!("attachment not found: {e}"))?
    };
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    // ws_id is derivable from the row, but simpler: search both possible dirs
    let mut found = None;
    let att_root = base.join("attachments");
    if let Ok(entries) = std::fs::read_dir(&att_root) {
        for e in entries.flatten() {
            let candidate = e.path().join(format!("{}.{}", att_id, safe_ext_pub(&name)));
            if candidate.exists() {
                found = Some(candidate);
                break;
            }
        }
    }
    let path = found.ok_or("attachment file missing from disk")?;
    std::fs::read(&path).map_err(|e| format!("could not read file: {e}"))
}

#[tauri::command]
pub fn attachment_delete(
    app: tauri::AppHandle,
    db: tauri::State<Db>,
    att_id: String,
) -> Result<(), String> {
    let name: Option<String> = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.query_row(
            "SELECT name FROM attachments WHERE att_id = ?1",
            params![&att_id],
            |r| r.get(0),
        )
        .ok()
    };
    if let Some(n) = name {
        let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
        let att_root = base.join("attachments");
        if let Ok(entries) = std::fs::read_dir(&att_root) {
            for e in entries.flatten() {
                let candidate = e.path().join(format!("{}.{}", att_id, safe_ext_pub(&n)));
                let _ = std::fs::remove_file(&candidate);
            }
        }
    }
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    att_delete(&conn, &att_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn attachment_index(
    db: tauri::State<Db>,
    att_id: String,
    pages: Vec<PageText>,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let pairs: Vec<(i64, String)> = pages.into_iter().map(|p| (p.page, p.text)).collect();
    att_index(&conn, &att_id, &pairs).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn vault_search(
    db: tauri::State<Db>,
    query: String,
    limit: Option<i64>,
) -> Result<Vec<SearchHit>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    vault_search_rows(&conn, &query, limit.unwrap_or(20)).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn vault_delete_ws(
    app: tauri::AppHandle,
    db: tauri::State<Db>,
    ws_id: String,
) -> Result<(), String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let dir = att_dir_pub(&base, &ws_id);
    let _ = std::fs::remove_dir_all(&dir);
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    purge_rows(&conn, &ws_id).map_err(|e| e.to_string())
}
