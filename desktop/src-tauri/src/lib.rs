mod db;
mod vault;
mod files;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            db::init(app)?;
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
