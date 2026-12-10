mod db;
mod dictate;
mod files;
mod vault;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        // Dictation needs the mic; everything else keeps platform defaults.
        // (macOS still shows its own one-time prompt — NSMicrophoneUsageDescription
        // in src-tauri/Info.plist, which Tauri merges automatically.)
        .on_permission_request(|_webview, kind| {
            use tauri::webview::{PermissionKind, PermissionResponse};
            match kind {
                PermissionKind::Microphone => PermissionResponse::Allow,
                _ => PermissionResponse::Default,
            }
        })
        .setup(|app| {
            db::init(app)?;
            app.manage(dictate::Dictate::new());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::ws_list,
            db::ws_get,
            db::ws_save,
            db::ws_delete,
            db::meta_get,
            db::meta_set,
            db::ws_history,
            db::ws_history_get,
            db::ws_history_checkpoint,
            dictate::dictate_status,
            dictate::dictate_download,
            dictate::dictate_transcribe,
            vault::attachment_add,
            vault::attachment_list,
            vault::attachment_get,
            vault::attachment_delete,
            vault::attachment_index,
            vault::vault_search,
            vault::vault_delete_ws,
            files::save_file_dialog,
            files::open_file_dialog
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
