//! Folders on disk for the desktop app, through the system's own dialogs (docs/PLAN.md §6.2 `files`, §9).
//!
//! The web side never names a path. It asks for a folder with the system's picker and gets an id back; every
//! later call gives that id and a `/` path inside it, which is checked to stay inside the folder. The folders the
//! user picked are remembered in `folders.json` in the app-data folder, so they open again after a restart without
//! asking, on every platform (WebView2's File System Access API is Windows only).

use serde::{Deserialize, Serialize};
use std::{
  fs,
  io::Write,
  path::{Component, Path, PathBuf},
  sync::Mutex,
  time::{SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, State};
use tauri_plugin_dialog::DialogExt;

#[derive(Clone, Serialize, Deserialize)]
pub struct Folder {
  id: String,
  name: String,
  path: PathBuf,
  opened: u64,
}

/// What the web side sees of a folder: never its path.
#[derive(Serialize)]
pub struct FolderInfo {
  id: String,
  name: String,
  opened: u64,
  ready: bool,
}

#[derive(Serialize)]
pub struct Entry {
  name: String,
  kind: &'static str,
}

#[derive(Serialize)]
pub struct Stat {
  size: u64,
  modified: u64,
}

#[derive(Serialize)]
pub struct TextFile {
  name: String,
  text: String,
}

/// The remembered folders, read from `folders.json` the first time they are needed.
#[derive(Default)]
pub struct Folders(Mutex<Option<Vec<Folder>>>);

fn now() -> u64 {
  SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn store_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("folders.json"))
}

fn with<T>(app: &tauri::AppHandle, state: &State<Folders>, f: impl FnOnce(&mut Vec<Folder>) -> Result<T, String>) -> Result<T, String> {
  let mut guard = state.0.lock().map_err(|_| "the folder list is locked".to_string())?;
  if guard.is_none() {
    let list = fs::read_to_string(store_path(app)?).ok().and_then(|t| serde_json::from_str::<Vec<Folder>>(&t).ok()).unwrap_or_default();
    *guard = Some(list);
  }
  f(guard.as_mut().unwrap())
}

fn save(app: &tauri::AppHandle, list: &[Folder]) -> Result<(), String> {
  let path = store_path(app)?;
  if let Some(dir) = path.parent() {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  }
  write_whole(&path, serde_json::to_string_pretty(list).map_err(|e| e.to_string())?.as_bytes())
}

/// Write to a temporary file beside it, then rename it over the old one, so a crash never leaves half a file.
fn write_whole(path: &Path, bytes: &[u8]) -> Result<(), String> {
  let name = path.file_name().ok_or("no file name")?.to_string_lossy().into_owned();
  let tmp = path.with_file_name(format!(".{name}.tmp"));
  {
    let mut f = fs::File::create(&tmp).map_err(|e| e.to_string())?;
    f.write_all(bytes).map_err(|e| e.to_string())?;
    f.sync_all().map_err(|e| e.to_string())?;
  }
  fs::rename(&tmp, path).map_err(|e| {
    let _ = fs::remove_file(&tmp);
    e.to_string()
  })
}

/// One name in a `/` path: not empty, not `.` or `..`, nothing a system reads as a drive, root or separator.
/// Names may start with a dot (`.gitignore`).
fn ok_name(s: &str) -> bool {
  !s.is_empty() && s != "." && s != ".." && !s.chars().any(|c| matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control())
}

/// The place on disk of `path` inside the folder `id`. With `exists`, the place must be there, and is checked,
/// after following links, to be inside the folder.
fn resolve(app: &tauri::AppHandle, state: &State<Folders>, id: &str, path: &str, exists: bool) -> Result<(PathBuf, PathBuf), String> {
  let root = with(app, state, |l| l.iter().find(|f| f.id == id).map(|f| f.path.clone()).ok_or_else(|| "That folder is not open.".to_string()))?;
  let mut p = root.clone();
  for part in path.split('/').filter(|s| !s.is_empty()) {
    if !ok_name(part) {
      return Err(format!("“{path}” is not a path inside the folder."));
    }
    p.push(part);
  }
  if p.components().any(|c| matches!(c, Component::ParentDir)) {
    return Err(format!("“{path}” is not a path inside the folder."));
  }
  if exists {
    let real_root = fs::canonicalize(&root).map_err(|_| "The folder is not there any more.".to_string())?;
    let real = fs::canonicalize(&p).map_err(|e| e.to_string())?;
    if !real.starts_with(&real_root) {
      return Err(format!("“{path}” leads outside the folder."));
    }
  }
  Ok((root, p))
}

fn info(f: &Folder) -> FolderInfo {
  FolderInfo { id: f.id.clone(), name: f.name.clone(), opened: f.opened, ready: f.path.is_dir() }
}

/// Ask the user for a folder with the system's picker. None if they cancel.
#[tauri::command]
pub async fn folder_pick(app: tauri::AppHandle, window: tauri::WebviewWindow, state: State<'_, Folders>) -> Result<Option<FolderInfo>, String> {
  let Some(picked) = app.dialog().file().set_parent(&window).blocking_pick_folder() else {
    return Ok(None);
  };
  let path = picked.into_path().map_err(|e| e.to_string())?;
  with(&app, &state, |list| {
    let t = now();
    // The same folder picked again is the same folder.
    let same = list.iter().position(|f| f.path == path || (fs::canonicalize(&f.path).ok().is_some_and(|a| fs::canonicalize(&path).ok() == Some(a))));
    let f = match same {
      Some(i) => {
        list[i].opened = t;
        list[i].clone()
      }
      None => {
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_string_lossy().into_owned());
        let f = Folder { id: format!("folder{t:x}"), name, path: path.clone(), opened: t };
        list.push(f.clone());
        f
      }
    };
    save(&app, list)?;
    Ok(Some(info(&f)))
  })
}

/// The remembered folders, newest first.
#[tauri::command]
pub fn folder_saved(app: tauri::AppHandle, state: State<'_, Folders>) -> Result<Vec<FolderInfo>, String> {
  with(&app, &state, |list| {
    let mut out: Vec<FolderInfo> = list.iter().map(info).collect();
    out.sort_by(|a, b| b.opened.cmp(&a.opened));
    Ok(out)
  })
}

#[tauri::command]
pub fn folder_forget(app: tauri::AppHandle, state: State<'_, Folders>, id: String) -> Result<(), String> {
  with(&app, &state, |list| {
    list.retain(|f| f.id != id);
    save(&app, list)
  })
}

#[tauri::command]
pub fn folder_entries(app: tauri::AppHandle, state: State<'_, Folders>, id: String, path: String) -> Result<Vec<Entry>, String> {
  let (_, p) = resolve(&app, &state, &id, &path, true)?;
  let mut out = vec![];
  for e in fs::read_dir(&p).map_err(|e| e.to_string())? {
    let e = e.map_err(|e| e.to_string())?;
    let kind = if e.file_type().map(|t| t.is_dir()).unwrap_or(false) { "folder" } else { "file" };
    out.push(Entry { name: e.file_name().to_string_lossy().into_owned(), kind });
  }
  Ok(out)
}

#[tauri::command]
pub fn folder_stat(app: tauri::AppHandle, state: State<'_, Folders>, id: String, path: String) -> Result<Stat, String> {
  let (_, p) = resolve(&app, &state, &id, &path, true)?;
  let m = fs::metadata(&p).map_err(|e| e.to_string())?;
  let modified = m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
  Ok(Stat { size: m.len(), modified })
}

#[tauri::command]
pub fn folder_read(app: tauri::AppHandle, state: State<'_, Folders>, id: String, path: String) -> Result<String, String> {
  let (_, p) = resolve(&app, &state, &id, &path, true)?;
  fs::read_to_string(&p).map_err(|e| e.to_string())
}

/// Write a whole file, making the folders on its path.
#[tauri::command]
pub fn folder_write(app: tauri::AppHandle, state: State<'_, Folders>, id: String, path: String, text: String) -> Result<(), String> {
  let (root, p) = resolve(&app, &state, &id, &path, false)?;
  if p == root {
    return Err(format!("“{path}” is not a file."));
  }
  let dir = p.parent().ok_or("no folder")?;
  fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  // The folder it goes in, after links, must still be inside.
  let real_root = fs::canonicalize(&root).map_err(|e| e.to_string())?;
  if !fs::canonicalize(dir).map_err(|e| e.to_string())?.starts_with(&real_root) {
    return Err(format!("“{path}” leads outside the folder."));
  }
  write_whole(&p, text.as_bytes())
}

#[tauri::command]
pub fn folder_remove(app: tauri::AppHandle, state: State<'_, Folders>, id: String, path: String) -> Result<(), String> {
  let (root, p) = resolve(&app, &state, &id, &path, true)?;
  if p == root || p.is_dir() {
    return Err(format!("“{path}” is not a file."));
  }
  fs::remove_file(&p).map_err(|e| e.to_string())
}

/// Save one text file where the user says, with the system's Save dialog. False if they cancel.
#[tauri::command]
pub async fn text_save(app: tauri::AppHandle, window: tauri::WebviewWindow, name: String, text: String, what: String) -> Result<bool, String> {
  let Some(picked) = app.dialog().file().set_parent(&window).set_file_name(&name).add_filter(&what, &["json"]).blocking_save_file() else {
    return Ok(false);
  };
  let path = picked.into_path().map_err(|e| e.to_string())?;
  write_whole(&path, text.as_bytes())?;
  Ok(true)
}

/// Open one text file the user picks with the system's Open dialog. None if they cancel.
#[tauri::command]
pub async fn text_open(app: tauri::AppHandle, window: tauri::WebviewWindow, what: String) -> Result<Option<TextFile>, String> {
  let Some(picked) = app.dialog().file().set_parent(&window).add_filter(&what, &["json"]).blocking_pick_file() else {
    return Ok(None);
  };
  let path = picked.into_path().map_err(|e| e.to_string())?;
  let text = fs::read_to_string(&path).map_err(|e| e.to_string())?;
  let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
  Ok(Some(TextFile { name, text }))
}
