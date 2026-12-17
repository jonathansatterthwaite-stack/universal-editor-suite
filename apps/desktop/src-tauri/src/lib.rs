mod folders;

use std::{collections::HashMap, fs, io::Write, path::PathBuf};
use tauri::Manager;

/// The only files the web side may read or write, all in the app-data folder (docs/PLAN.md §7.3, §8).
const FILES: [&str; 6] = ["userprefs.json", "theme.json", "keymap.json", "session.json", "startup.json", "plugins.json"];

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

// ---- The Plugins folder: `plugins` in the app-data folder, one folder per Plugin (docs/adr/0007) ----

fn plugins_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("plugins"))
}

/// One name in a path: not empty, not hidden, no `..`, nothing Windows would read as a drive or a separator.
fn safe_name(s: &str) -> bool {
  !s.is_empty() && !s.starts_with('.') && !s.chars().any(|c| matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control())
}

/// A file inside a Plugin's folder, from a `/` path.
fn plugin_file(root: &PathBuf, dir: &str, path: &str) -> Result<PathBuf, String> {
  if !safe_name(dir) {
    return Err(format!("{dir} is not a plugin folder name"));
  }
  let mut p = root.join(dir);
  for part in path.split('/') {
    if !safe_name(part) {
      return Err(format!("{path} is not a path inside a plugin folder"));
    }
    p.push(part);
  }
  Ok(p)
}

/// Where the Plugins folder is, to show the user.
#[tauri::command]
fn plugins_where(app: tauri::AppHandle) -> Result<String, String> {
  Ok(plugins_root(&app)?.to_string_lossy().into_owned())
}

/// The folders in the Plugins folder (made if it is missing).
#[tauri::command]
fn plugins_list(app: tauri::AppHandle) -> Result<Vec<String>, String> {
  let root = plugins_root(&app)?;
  fs::create_dir_all(&root).map_err(|e| e.to_string())?;
  let mut out = vec![];
  for e in fs::read_dir(&root).map_err(|e| e.to_string())? {
    let e = e.map_err(|e| e.to_string())?;
    let name = e.file_name().to_string_lossy().into_owned();
    if e.file_type().map(|t| t.is_dir()).unwrap_or(false) && safe_name(&name) {
      out.push(name);
    }
  }
  out.sort();
  Ok(out)
}

#[tauri::command]
fn plugin_read(app: tauri::AppHandle, dir: String, path: String) -> Result<Option<String>, String> {
  match fs::read_to_string(plugin_file(&plugins_root(&app)?, &dir, &path)?) {
    Ok(text) => Ok(Some(text)),
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
    Err(e) => Err(e.to_string()),
  }
}

/// Make a Plugin's folder hold exactly these files: written to a hidden folder first, then swapped in.
#[tauri::command]
fn plugin_write(app: tauri::AppHandle, dir: String, files: HashMap<String, String>) -> Result<(), String> {
  let root = plugins_root(&app)?;
  let target = plugin_file(&root, &dir, "x")?.parent().map(|p| p.to_path_buf()).ok_or("no folder")?;
  let tmp = root.join(format!(".{dir}.tmp"));
  let _ = fs::remove_dir_all(&tmp);
  for (path, text) in &files {
    let f = plugin_file(&root, &dir, path)?;
    let f = tmp.join(f.strip_prefix(&target).map_err(|e| e.to_string())?);
    if let Some(d) = f.parent() {
      fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    fs::write(&f, text).map_err(|e| e.to_string())?;
  }
  if target.exists() {
    fs::remove_dir_all(&target).map_err(|e| e.to_string())?;
  }
  fs::rename(&tmp, &target).map_err(|e| e.to_string())
}

#[tauri::command]
fn plugin_remove(app: tauri::AppHandle, dir: String) -> Result<(), String> {
  let root = plugins_root(&app)?;
  let target = plugin_file(&root, &dir, "x")?.parent().map(|p| p.to_path_buf()).ok_or("no folder")?;
  match fs::remove_dir_all(&target) {
    Ok(()) => Ok(()),
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
    Err(e) => Err(e.to_string()),
  }
}

/// Resolution Scale (docs/PLAN.md §7.4): every window's zoom, as the browser's own zoom would set it, so pointer
/// positions and sizes stay right in every editor. The web side calls it again when it opens a window.
#[tauri::command]
fn set_zoom(app: tauri::AppHandle, scale: f64) -> Result<(), String> {
  if !scale.is_finite() {
    return Err("the scale must be a number".into());
  }
  let s = scale.clamp(0.5, 3.0);
  for w in app.webview_windows().values() {
    w.set_zoom(s).map_err(|e| e.to_string())?;
  }
  Ok(())
}

/// The labels of the app's windows. A new window's label is the one that was not there before it opened.
#[tauri::command]
fn window_labels(app: tauri::AppHandle) -> Vec<String> {
  app.webview_windows().keys().cloned().collect()
}

/// Close one of the other windows for good. A pop-up closed from the page only goes out of sight, and stays in the
/// taskbar until the app quits.
#[tauri::command]
fn window_destroy(app: tauri::AppHandle, label: String) -> Result<(), String> {
  if label == "main" {
    return Err("The main window closes with the app.".into());
  }
  if let Some(w) = app.get_webview_window(&label) {
    w.destroy().map_err(|e| e.to_string())?;
  }
  Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .manage(folders::Folders::default())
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
    .invoke_handler(tauri::generate_handler![store_read, store_write, plugins_where, plugins_list, plugin_read, plugin_write, plugin_remove, set_zoom, window_labels, window_destroy,
      folders::folder_pick, folders::folder_saved, folders::folder_forget, folders::folder_entries, folders::folder_stat,
      folders::folder_read, folders::folder_write, folders::folder_remove, folders::text_save, folders::text_open
    ])
    // The other windows are drawn by the main one, so they go with it.
    .on_window_event(|window, event| {
      if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
        window.app_handle().exit(0);
      }
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
