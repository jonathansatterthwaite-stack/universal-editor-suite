//! Opening a link in the user's own browser, mail or phone app. The app's windows never show other sites.
use tauri::Url;

/// The address to hand over, if it is of a kind that cannot run or open anything on this computer by itself.
/// Documents come from anywhere, so this is checked here too, not only on the web side (packages/shell/src/links.ts).
fn allowed(url: &str) -> Option<Url> {
  Url::parse(url).ok().filter(|u| matches!(u.scheme(), "http" | "https" | "mailto" | "tel"))
}

#[tauri::command]
pub async fn open_url(url: String) -> Result<(), String> {
  let url = allowed(&url).ok_or("this kind of address cannot be opened")?;
  tauri::async_runtime::spawn_blocking(move || open(url.as_str())).await.map_err(|e| e.to_string())?
}

#[cfg(windows)]
fn open(url: &str) -> Result<(), String> {
  use windows::{
    core::{w, HSTRING, PCWSTR},
    Win32::{
      System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE},
      UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
    },
  };
  let url = HSTRING::from(url);
  // SAFETY: the strings outlive the call, and COM is closed only if it was opened here.
  let code = unsafe {
    let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE).is_ok();
    let code = ShellExecuteW(None, w!("open"), &url, PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL).0 as usize;
    if com {
      CoUninitialize();
    }
    code
  };
  // Up to 32 is an error; 31 is that no app is set for this kind of address.
  match code {
    33.. => Ok(()),
    31 => Err("no app on this computer opens this kind of address".into()),
    n => Err(format!("Windows could not open it (error {n})")),
  }
}

#[cfg(not(windows))]
fn open(url: &str) -> Result<(), String> {
  let with = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
  let mut child = std::process::Command::new(with).arg(url).spawn().map_err(|e| format!("{with}: {e}"))?;
  // It may go on for as long as the browser does.
  std::thread::spawn(move || child.wait());
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn only_addresses_that_cannot_run_anything_are_opened() {
    for ok in ["https://example.com/a?b=c#d", "http://example.com", "mailto:someone@example.com", "tel:+4712345678"] {
      assert!(allowed(ok).is_some(), "{ok}");
    }
    for no in ["file:///C:/Windows/System32/calc.exe", "C:\\Windows\\System32\\calc.exe", "calc.exe", "\\\\server\\share", "javascript:alert(1)", "data:text/html,x", "ms-settings:", "-a", ""] {
      assert!(allowed(no).is_none(), "{no}");
    }
  }
}
