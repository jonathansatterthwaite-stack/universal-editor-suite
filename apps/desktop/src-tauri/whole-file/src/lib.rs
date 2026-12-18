//! Write a file whole or not at all (docs/format.md, "Saving"). Every file the desktop app saves goes through here.
//! A crate of its own, so the test that kills the process mid-write builds in a second, without the app.

use std::{
  fs,
  io::{self, Write},
  path::Path,
};

/// Write to a hidden file beside `path`, then rename it over the old one. Whenever the process dies, `path` holds
/// either all of what it held before or all of `bytes`. A `.name.tmp` left behind is written over by the next save.
pub fn write(path: &Path, bytes: &[u8]) -> io::Result<()> {
  let name = path.file_name().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no file name"))?;
  let tmp = path.with_file_name(format!(".{}.tmp", name.to_string_lossy()));
  let done = (|| {
    let mut f = fs::File::create(&tmp)?;
    f.write_all(bytes)?;
    // On the disk before the rename, so a power cut cannot leave the new name on an empty file.
    f.sync_all()?;
    drop(f);
    fs::rename(&tmp, path)
  })();
  match done {
    Ok(()) if cfg!(target_os = "macos") => take_case(path),
    Ok(()) => {}
    Err(_) => {
      let _ = fs::remove_file(&tmp);
    }
  }
  done
}

/// macOS keeps the old name when a file is renamed over one whose name differs only in case: saving `Scene` over
/// `scene` leaves `scene`. The contents are saved by now, so if giving it the new name fails, only the case is old.
fn take_case(path: &Path) {
  let Ok(real) = fs::canonicalize(path) else { return };
  let (Some(is), Some(want)) = (real.file_name(), path.file_name()) else { return };
  if is != want && is.to_string_lossy().to_lowercase() == want.to_string_lossy().to_lowercase() {
    let _ = fs::rename(real.with_file_name(is), real.with_file_name(want));
  }
}
