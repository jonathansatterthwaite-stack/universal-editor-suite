//! Folders on disk for the desktop app, through the system's own dialogs (docs/PLAN.md §6.2 `files`, §9).
//!
//! The web side never names a path. It asks for a folder with the system's picker and gets an id back; every
//! later call gives that id and a `/` path inside it, which is checked to stay inside the folder. The folders the
//! user picked are remembered in `folders.json` in the app-data folder, so they open again after a restart without
//! asking, on every platform (WebView2's File System Access API is Windows only).

use serde::{Deserialize, Serialize};
use std::{
  fs,
  path::{Component, Path, PathBuf},
  sync::Mutex,
  time::{SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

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

/// Write the whole file, so a crash never leaves half of one.
fn write_whole(path: &Path, bytes: &[u8]) -> Result<(), String> {
  whole_file::write(path, bytes).map_err(|e| e.to_string())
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

/// Ask the user a question with OK and Cancel. The page's own `confirm` cannot: here it gives no answer to wait for.
#[tauri::command]
pub async fn ask(app: tauri::AppHandle, window: tauri::WebviewWindow, message: String) -> bool {
  app.dialog().message(message).kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::OkCancel).parent(&window).blocking_show()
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

#[tauri::command(async)]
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

#[tauri::command(async)]
pub fn folder_stat(app: tauri::AppHandle, state: State<'_, Folders>, id: String, path: String) -> Result<Stat, String> {
  let (_, p) = resolve(&app, &state, &id, &path, true)?;
  let m = fs::metadata(&p).map_err(|e| e.to_string())?;
  let modified = m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
  Ok(Stat { size: m.len(), modified })
}

#[tauri::command(async)]
pub fn folder_read(app: tauri::AppHandle, state: State<'_, Folders>, id: String, path: String) -> Result<String, String> {
  let (_, p) = resolve(&app, &state, &id, &path, true)?;
  fs::read_to_string(&p).map_err(|e| e.to_string())
}

/// A file's bytes, for one that is not text: they go to the web side as they are.
#[tauri::command(async)]
pub fn folder_read_bytes(app: tauri::AppHandle, state: State<'_, Folders>, id: String, path: String) -> Result<tauri::ipc::Response, String> {
  let (_, p) = resolve(&app, &state, &id, &path, true)?;
  fs::read(&p).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

/// Write a whole file, making the folders on its path.
#[tauri::command]
pub fn folder_write(app: tauri::AppHandle, state: State<'_, Folders>, id: String, path: String, text: String) -> Result<(), String> {
  write_in(&app, &state, &id, &path, text.as_bytes())
}

/// The same for bytes. They are the whole message; the folder and the path (percent-encoded) are in its headers.
#[tauri::command]
pub fn folder_write_bytes(app: tauri::AppHandle, state: State<'_, Folders>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
  write_in(&app, &state, &header(&request, "folder")?, &header(&request, "path")?, &body(&request)?)
}

/// One of a message's headers, as text (they are percent-encoded).
fn header(request: &tauri::ipc::Request<'_>, name: &str) -> Result<String, String> {
  decode(request.headers().get(name).and_then(|v| v.to_str().ok()).ok_or_else(|| format!("no {name}"))?)
}

/// The bytes a message holds.
pub fn body<'a>(request: &'a tauri::ipc::Request<'_>) -> Result<std::borrow::Cow<'a, [u8]>, String> {
  match request.body() {
    tauri::ipc::InvokeBody::Raw(bytes) => Ok(bytes.into()),
    // Where the webview cannot send bytes, they come as a list of numbers.
    tauri::ipc::InvokeBody::Json(v) => serde_json::from_value::<Vec<u8>>(v.clone()).map(Into::into).map_err(|e| e.to_string()),
  }
}

/// Text from JavaScript's `encodeURIComponent`.
fn decode(s: &str) -> Result<String, String> {
  let mut out = Vec::with_capacity(s.len());
  let mut rest = s.as_bytes();
  while let Some((&c, tail)) = rest.split_first() {
    rest = tail;
    if c != b'%' {
      out.push(c);
      continue;
    }
    let hex = tail.get(..2).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok());
    out.push(hex.ok_or_else(|| format!("{s} is not a path"))?);
    rest = &tail[2..];
  }
  String::from_utf8(out).map_err(|e| e.to_string())
}

fn write_in(app: &tauri::AppHandle, state: &State<Folders>, id: &str, path: &str, bytes: &[u8]) -> Result<(), String> {
  let (root, p) = resolve(app, state, id, path, false)?;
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
  write_whole(&p, bytes)
}

/// Delete a file, or with `all` a folder and everything in it. One that is already gone is no error.
#[tauri::command(async)]
pub fn folder_remove(app: tauri::AppHandle, state: State<'_, Folders>, id: String, path: String, all: bool) -> Result<(), String> {
  let (root, p) = resolve(&app, &state, &id, &path, false)?;
  remove_at(&root, &p, all)
}

fn remove_at(root: &Path, p: &Path, all: bool) -> Result<(), String> {
  if !root.is_dir() {
    return Err("The folder is not there any more.".into());
  }
  let Some(kind) = there(p)? else { return Ok(()) };
  own_place(root, p)?;
  if kind.is_symlink() {
    // Only the link: what it leads to is not in the folder. Windows has links that are removed as folders are.
    return fs::remove_file(p).or_else(|_| fs::remove_dir(p)).map_err(|e| e.to_string());
  }
  if !kind.is_dir() {
    return fs::remove_file(p).map_err(|e| e.to_string());
  }
  if !all {
    return Err(format!("“{}” is not a file.", name_of(p)));
  }
  // It does not follow links either.
  fs::remove_dir_all(p).map_err(|e| e.to_string())
}

/// Make a folder, and those on its path.
#[tauri::command(async)]
pub fn folder_make(app: tauri::AppHandle, state: State<'_, Folders>, id: String, path: String) -> Result<(), String> {
  let (root, p) = resolve(&app, &state, &id, &path, false)?;
  if p == root {
    return Ok(());
  }
  // The nearest folder that is there, after links, must be inside, before anything is made in it.
  let near = p.ancestors().skip(1).find(|a| a.exists()).ok_or("no folder")?;
  inside(&root, near)?;
  fs::create_dir_all(&p).map_err(|e| e.to_string())
}

/// Move a file or a folder inside the folder, or rename it. It never takes the place of something else.
#[tauri::command(async)]
pub fn folder_move(app: tauri::AppHandle, state: State<'_, Folders>, id: String, from: String, to: String) -> Result<(), String> {
  let (root, a) = resolve(&app, &state, &id, &from, false)?;
  let (_, b) = resolve(&app, &state, &id, &to, false)?;
  move_at(&root, &a, &b)
}

fn move_at(root: &Path, from: &Path, to: &Path) -> Result<(), String> {
  own_place(root, from)?;
  own_place(root, to)?;
  if there(from)?.is_none() {
    return Err(format!("“{}” is not there any more.", name_of(from)));
  }
  if to.starts_with(from) {
    return Err(format!("“{}” cannot go inside itself.", name_of(from)));
  }
  if there(to)?.is_some() {
    return Err(format!("There is already a “{}” there.", name_of(to)));
  }
  fs::rename(from, to).map_err(|e| e.to_string())
}

fn name_of(p: &Path) -> String {
  p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// What is at a place, without following a link; None if nothing is.
fn there(p: &Path) -> Result<Option<fs::FileType>, String> {
  match fs::symlink_metadata(p) {
    Ok(m) => Ok(Some(m.file_type())),
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
    Err(e) => Err(e.to_string()),
  }
}

/// `dir` must be inside the folder, after following links.
fn inside(root: &Path, dir: &Path) -> Result<(), String> {
  let real_root = fs::canonicalize(root).map_err(|_| "The folder is not there any more.".to_string())?;
  if fs::canonicalize(dir).map_err(|e| e.to_string())?.starts_with(&real_root) {
    return Ok(());
  }
  Err(format!("“{}” leads outside the folder.", name_of(dir)))
}

/// A place something can be moved from or to, or deleted at: not the folder itself, and in a folder that is inside it.
fn own_place(root: &Path, p: &Path) -> Result<(), String> {
  if p == root {
    return Err("That is the folder itself.".into());
  }
  inside(root, p.parent().ok_or("no folder")?)
}

/// Save one file where the user says, with the system's Save dialog. False if they cancel. What it holds is the whole
/// message; its name, its kind and the endings of that kind are in the headers (percent-encoded).
#[tauri::command]
pub async fn file_save(app: tauri::AppHandle, window: tauri::WebviewWindow, request: tauri::ipc::Request<'_>) -> Result<bool, String> {
  let (name, title, extensions) = (header(&request, "name")?, header(&request, "title")?, header(&request, "extensions")?);
  let endings: Vec<&str> = extensions.split(',').collect();
  let Some(picked) = app.dialog().file().set_parent(&window).set_file_name(&name).add_filter(&title, &endings).blocking_save_file() else {
    return Ok(false);
  };
  write_whole(&picked.into_path().map_err(|e| e.to_string())?, &body(&request)?)?;
  Ok(true)
}

/// Open one file the user picks with the system's Open dialog, which offers these kinds (a title and endings each).
/// The answer is the file's name, a zero (no name has one), and what it holds; nothing if the user cancels.
#[tauri::command]
pub async fn file_open(app: tauri::AppHandle, window: tauri::WebviewWindow, types: Vec<(String, Vec<String>)>, many: bool) -> Result<tauri::ipc::Response, String> {
  let mut dialog = app.dialog().file().set_parent(&window);
  for (title, endings) in &types {
    dialog = dialog.add_filter(title, &endings.iter().map(String::as_str).collect::<Vec<_>>());
  }
  let picked = if many { dialog.blocking_pick_files() } else { dialog.blocking_pick_file().map(|f| vec![f]) };
  let mut out = Vec::new();
  for file in picked.unwrap_or_default() {
    let path = file.into_path().map_err(|e| e.to_string())?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let holds = fs::read(&path).map_err(|e| format!("{name}: {e}"))?;
    out.extend(format!("{name}\0{}\0", holds.len()).into_bytes());
    out.extend(holds);
  }
  Ok(tauri::ipc::Response::new(out))
}

#[cfg(test)]
mod tests {
  use super::{decode, move_at, remove_at};
  use std::{fs, path::PathBuf};

  /// A new folder for one test, with a folder beside it that must stay as it is.
  fn place(name: &str) -> (PathBuf, PathBuf) {
    let base = std::env::temp_dir().join(format!("chimerikal-folders-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&base);
    let (root, beside) = (base.join("root"), base.join("beside"));
    for d in [root.join("art/in"), beside.clone()] {
      fs::create_dir_all(d).unwrap();
    }
    fs::write(root.join("a.txt"), "a").unwrap();
    fs::write(root.join("art/in/b.txt"), "b").unwrap();
    fs::write(beside.join("keep.txt"), "keep").unwrap();
    (root, beside)
  }

  #[test]
  fn moves_without_taking_the_place_of_anything() {
    let (root, beside) = place("move");
    move_at(&root, &root.join("a.txt"), &root.join("art/c.txt")).unwrap();
    assert_eq!(fs::read_to_string(root.join("art/c.txt")).unwrap(), "a");
    fs::write(root.join("a.txt"), "new").unwrap();
    assert!(move_at(&root, &root.join("a.txt"), &root.join("art/c.txt")).is_err());
    assert_eq!(fs::read_to_string(root.join("art/c.txt")).unwrap(), "a");
    assert!(move_at(&root, &root.join("art"), &root.join("art/in/art")).is_err());
    assert!(move_at(&root, &root.join("no"), &root.join("yes")).is_err());
    assert!(move_at(&root, &root, &root.join("x")).is_err());
    assert!(move_at(&root, &root.join("a.txt"), &beside.join("a.txt")).is_err());
    move_at(&root, &root.join("art"), &root.join("pictures")).unwrap();
    assert_eq!(fs::read_to_string(root.join("pictures/in/b.txt")).unwrap(), "b");
    fs::remove_dir_all(root.parent().unwrap()).unwrap();
  }

  #[test]
  fn deletes_only_what_it_is_told_to() {
    let (root, beside) = place("remove");
    assert!(remove_at(&root, &root.join("art"), false).is_err());
    assert!(root.join("art/in/b.txt").exists());
    remove_at(&root, &root.join("gone.txt"), false).unwrap();
    assert!(remove_at(&root, &root, true).is_err());
    assert!(remove_at(&root, &beside.join("keep.txt"), false).is_err());
    // A link in it leads outside: the link goes, and what it leads to stays.
    #[cfg(unix)]
    std::os::unix::fs::symlink(&beside, root.join("art/link")).unwrap();
    #[cfg(windows)]
    assert!(std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(root.join("art").join("link")).arg(&beside).status().unwrap().success());
    assert!(remove_at(&root, &root.join("art/link/keep.txt"), false).is_err());
    assert!(move_at(&root, &root.join("a.txt"), &root.join("art/link/a.txt")).is_err());
    remove_at(&root, &root.join("art"), true).unwrap();
    assert!(!root.join("art").exists() && root.join("a.txt").exists());
    assert_eq!(fs::read_to_string(beside.join("keep.txt")).unwrap(), "keep");
    fs::remove_dir_all(root.parent().unwrap()).unwrap();
  }

  #[test]
  fn decodes_paths() {
    assert_eq!(decode("images%2Fmoon%20%E5%B0%8F.png").unwrap(), "images/moon 小.png");
    assert_eq!(decode("plain.png").unwrap(), "plain.png");
    for bad in ["%", "%2", "a%zz", "%ff", "%é"] {
      assert!(decode(bad).is_err(), "{bad}");
    }
  }
}
