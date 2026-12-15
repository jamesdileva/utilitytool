mod file_tools;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  use tauri::Manager;
  tauri::Builder::default()
    // Single instance (must be first): a second launch focuses the existing
    // window instead of opening a duplicate app.
    .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
      if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
      }
    }))
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      file_tools::list_installed_apps,
      file_tools::run_uninstaller,
      file_tools::scan_duplicates,
      file_tools::scan_orphans,
      file_tools::scan_project_junk,
      file_tools::scan_registry_leftovers,
      file_tools::export_registry_key,
      file_tools::delete_registry_key,
      file_tools::delete_to_recycle_bin,
      file_tools::create_restore_point,
      file_tools::cancel_scan,
      file_tools::list_dir_entries,
      file_tools::execute_rename,
    ])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
