use std::{fs, io::Write, path::PathBuf};
use tauri::Manager;

/// The only files the web side may read or write, all in the app-data folder (docs/PLAN.md §7.3, §8).
const FILES: [&str; 3] = ["userprefs.json", "session.json", "startup.json"];

fn file_path(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
  if !FILES.contains(&name) {
    return Err(format!("{name} is not one of the app's files"));
  }
  let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
  Ok(dir.join(name))
}

/// The file's text, or nothing if it does not exist yet.
#[tauri::command]
fn store_read(app: tauri::AppHandle, name: String) -> Result<Option<String>, String> {
  match fs::read_to_string(file_path(&app, &name)?) {
    Ok(text) => Ok(Some(text)),
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
    Err(e) => Err(e.to_string()),
  }
}

/// Write the whole file: to a temporary file first, then renamed over the old one, so a crash never leaves half a file.
#[tauri::command]
fn store_write(app: tauri::AppHandle, name: String, text: String) -> Result<(), String> {
  let path = file_path(&app, &name)?;
  if let Some(dir) = path.parent() {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  }
  let tmp = path.with_extension("json.tmp");
  {
    let mut f = fs::File::create(&tmp).map_err(|e| e.to_string())?;
    f.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    f.sync_all().map_err(|e| e.to_string())?;
  }
  fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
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
    .invoke_handler(tauri::generate_handler![store_read, store_write])
    // The other windows are drawn by the main one, so they go with it.
    .on_window_event(|window, event| {
      if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
        window.app_handle().exit(0);
      }
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
