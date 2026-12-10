//! Native save/open file dialogs + disk writes.
//!
//! The dialogs are driven from Rust (tauri-plugin-dialog's DialogExt API),
//! which needs no frontend ACL permissions and works identically on
//! macOS, Windows, and Linux.

use tauri_plugin_dialog::DialogExt;

/// Show a native "Save as" dialog and write `contents` to the chosen path.
/// Returns the full path written, or None if the user cancelled.
#[tauri::command]
pub fn save_file_dialog(
    app: tauri::AppHandle,
    default_name: String,
    contents: Vec<u8>,
) -> Result<Option<String>, String> {
    let path = app
        .dialog()
        .file()
        .set_file_name(&default_name)
        .blocking_save_file();
    match path {
        Some(p) => {
            let pb = p.into_path().map_err(|e| e.to_string())?;
            std::fs::write(&pb, &contents).map_err(|e| format!("could not write file: {e}"))?;
            Ok(Some(pb.to_string_lossy().into_owned()))
        }
        None => Ok(None),
    }
}

/// Show a native "Open" dialog filtered to JSON and return (file name, text).
/// Returns None if the user cancelled.
#[tauri::command]
pub fn open_file_dialog(app: tauri::AppHandle) -> Result<Option<(String, String)>, String> {
    let path = app
        .dialog()
        .file()
        .add_filter("Risk summary JSON", &["json"])
        .blocking_pick_file();
    match path {
        Some(p) => {
            let pb = p.into_path().map_err(|e| e.to_string())?;
            let text =
                std::fs::read_to_string(&pb).map_err(|e| format!("could not read file: {e}"))?;
            let name = pb
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default();
            Ok(Some((name, text)))
        }
        None => Ok(None),
    }
}
