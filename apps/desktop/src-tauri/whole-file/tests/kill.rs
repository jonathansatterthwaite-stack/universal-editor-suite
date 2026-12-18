//! Kills a process that does nothing but save one file, again and again, and looks at what is left each time.

use std::{
  env, fs,
  path::{Path, PathBuf},
  process::{Command, Stdio},
  thread::sleep,
  time::{Duration, Instant},
};

const DIR: &str = "WHOLE_FILE_TEST_DIR";
const KILLS: u64 = 60;

/// Version `n` of the file: from 1 to 4 MB, and different all the way through, so half of one never passes.
fn version(n: u64) -> String {
  let line = format!("{n}\n");
  line.repeat((1 + n as usize % 4) * 1_000_000 / line.len())
}

fn read_version(path: &Path) -> u64 {
  let text = fs::read_to_string(path).expect("the file is there and is text");
  let n = text.lines().next().and_then(|l| l.parse().ok()).unwrap_or_else(|| panic!("no version in {} bytes", text.len()));
  assert!(text == version(n), "version {n} is not complete: {} bytes", text.len());
  n
}

fn fresh_dir(name: &str) -> PathBuf {
  let dir = env::temp_dir().join(format!("whole-file-{name}-{}", std::process::id()));
  let _ = fs::remove_dir_all(&dir);
  fs::create_dir_all(&dir).unwrap();
  dir
}

/// The process that is killed: this same test program, started by the test below. Does nothing in a normal run.
#[test]
fn saver() {
  let Some(dir) = env::var_os(DIR) else { return };
  let path = PathBuf::from(dir).join("Scene.scene.json");
  for n in read_version(&path) + 1.. {
    whole_file::write(&path, version(n).as_bytes()).unwrap();
  }
}

#[test]
fn a_killed_save_leaves_a_whole_file() {
  let dir = fresh_dir("kill");
  let path = dir.join("Scene.scene.json");
  whole_file::write(&path, version(1).as_bytes()).unwrap();
  let (mut last, mut mid) = (1, 0);
  for k in 0..KILLS {
    let mut child = Command::new(env::current_exe().unwrap()).args(["--exact", "saver"]).env(DIR, &dir).stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap();
    // Wait until it is saving, then a little longer, a different time each round.
    let started = Instant::now();
    while !dir.join(".Scene.scene.json.tmp").exists() && started.elapsed() < Duration::from_secs(10) {
      sleep(Duration::from_micros(200));
    }
    sleep(Duration::from_micros(k * 997 % 23_000));
    child.kill().unwrap();
    child.wait().unwrap();
    let n = read_version(&path);
    assert!(n >= last, "went back from version {last} to {n}");
    last = n;
    mid += u64::from(dir.join(".Scene.scene.json.tmp").exists());
    let _ = fs::remove_file(dir.join(".Scene.scene.json.tmp"));
  }
  println!("{KILLS} kills, {mid} of them in the middle of a write; reached version {last}");
  assert!(last > 1, "it never saved anything");
  assert!(mid > 0, "no kill came in the middle of a write");
  fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_failed_save_keeps_the_old_file() {
  let dir = fresh_dir("fail");
  // A folder is in the way, so the rename fails.
  let path = dir.join("taken");
  fs::create_dir_all(path.join("inside")).unwrap();
  assert!(whole_file::write(&path, b"new").is_err());
  assert!(path.join("inside").is_dir());
  assert_eq!(fs::read_dir(&dir).unwrap().count(), 1, "nothing is left behind");
  fs::remove_dir_all(&dir).unwrap();
}

/// A Document renamed from `scene` to `Scene`: one file or two, as the disk has it, and the new name is always there.
#[test]
fn a_name_changed_only_in_case_is_the_new_name() {
  let dir = fresh_dir("case");
  whole_file::write(&dir.join("scene.json"), b"old").unwrap();
  whole_file::write(&dir.join("Scene.json"), b"new").unwrap();
  let mut names: Vec<String> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
  names.sort();
  println!("{names:?}");
  assert_eq!(fs::read(dir.join("Scene.json")).unwrap(), b"new");
  if names.len() == 1 {
    assert_eq!(names, ["Scene.json"]);
  } else {
    assert_eq!(names, ["Scene.json", "scene.json"]);
  }
  fs::remove_dir_all(&dir).unwrap();
}
