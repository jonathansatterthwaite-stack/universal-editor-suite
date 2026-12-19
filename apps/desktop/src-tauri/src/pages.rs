//! Printing a page, and making a PDF of one (docs/PLAN.md §7.11). The web side sends a whole HTML page that needs no
//! other file. It is shown in a window of its own, from an address of its own, `page://`, whose policy lets nothing
//! run and nothing load.
use std::{collections::HashMap, sync::{atomic::{AtomicUsize, Ordering}, mpsc, Mutex}, time::Duration};
use tauri::{http, webview::PageLoadEvent, AppHandle, Manager, UriSchemeContext, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry};

/// The pages being printed, by the label of their window.
#[derive(Default)]
pub struct Pages(Mutex<HashMap<String, Vec<u8>>>);

/// `sandbox` also stops what a page can do without scripts, such as sending itself somewhere else.
const POLICY: &str = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";
static COUNT: AtomicUsize = AtomicUsize::new(0);

/// Answer a window of ours with its own page, and nobody else with anything.
pub fn serve(ctx: UriSchemeContext<'_, Wry>, _: http::Request<Vec<u8>>) -> http::Response<Vec<u8>> {
  let page = ctx.app_handle().state::<Pages>().0.lock().ok().and_then(|p| p.get(ctx.webview_label()).cloned());
  http::Response::builder()
    .status(if page.is_some() { 200 } else { 404 })
    .header("Content-Type", "text/html; charset=utf-8")
    .header("Content-Security-Policy", POLICY)
    .body(page.unwrap_or_default())
    .expect("a valid answer")
}

/// The page's own address, which is as far as its window goes. (Windows has no schemes of one's own, so there it is a host.)
fn is_page(url: &tauri::Url) -> bool {
  url.scheme() == "page" || (url.scheme() == "http" && url.host_str() == Some("page.localhost") && url.port().is_none())
}

/// A window with the page in it, once everything in the page is there.
fn open(app: &AppHandle, page: Vec<u8>, visible: bool) -> Result<WebviewWindow, String> {
  let label = format!("page-{}", COUNT.fetch_add(1, Ordering::Relaxed));
  app.state::<Pages>().0.lock().map_err(|e| e.to_string())?.insert(label.clone(), page);
  let (loaded, wait) = mpsc::channel();
  let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::CustomProtocol("page://localhost/".parse().expect("a valid address")))
    .title("Print")
    .visible(visible)
    .skip_taskbar(!visible)
    .on_navigation(is_page)
    .on_page_load(move |_, e| {
      if e.event() == PageLoadEvent::Finished {
        let _ = loaded.send(());
      }
    })
    .build()
    .map_err(|e| e.to_string());
  let done = window.and_then(|w| match wait.recv_timeout(Duration::from_secs(60)) {
    Ok(()) => Ok(w),
    Err(_) => {
      let _ = w.destroy();
      Err("the page did not load.".into())
    }
  });
  if let Ok(mut p) = app.state::<Pages>().0.lock() {
    p.remove(&label);
  }
  done
}

/// The page as a PDF, in base64, with its headings as bookmarks. Only WebView2 can make one without asking the user.
#[cfg(windows)]
#[tauri::command]
pub async fn page_pdf(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
  let page = crate::folders::body(&request)?.into_owned();
  tauri::async_runtime::spawn_blocking(move || {
    let window = open(&app, page, false)?;
    let pdf = pdf_of(&window);
    let _ = window.destroy();
    pdf
  })
  .await
  .map_err(|e| e.to_string())?
}

#[cfg(windows)]
fn pdf_of(window: &WebviewWindow) -> Result<String, String> {
  use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
  use windows::core::HSTRING;
  let options = r#"{"printBackground":true,"preferCSSPageSize":true,"generateTaggedPDF":true,"generateDocumentOutline":true}"#;
  let (done, wait) = mpsc::channel::<Result<String, String>>();
  let failed = done.clone();
  window
    .with_webview(move |w| {
      let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, json| {
        let _ = done.send(result.map(|_| json).map_err(|e| e.message()));
        Ok(())
      }));
      let started = unsafe { w.controller().CoreWebView2().and_then(|core| core.CallDevToolsProtocolMethod(&HSTRING::from("Page.printToPDF"), &HSTRING::from(options), &handler)) };
      if let Err(e) = started {
        let _ = failed.send(Err(e.message()));
      }
    })
    .map_err(|e| e.to_string())?;
  let json = wait.recv_timeout(Duration::from_secs(300)).map_err(|_| "the PDF took too long.".to_string())??;
  let mut answer: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
  match answer["data"].take() {
    serde_json::Value::String(s) if !s.is_empty() => Ok(s),
    _ => Err("the PDF came back empty.".into()),
  }
}

/// Show the page in a window, with the system's print dialog over it. The window stays for the user to close: nothing
/// says when a dialog is done. Only WKWebView needs this: the others can print a frame of the app's own page.
#[cfg(not(windows))]
#[tauri::command]
pub async fn page_print(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
  let page = crate::folders::body(&request)?.into_owned();
  tauri::async_runtime::spawn_blocking(move || open(&app, page, true)?.print().map_err(|e| e.to_string())).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_page_stays_where_it_is() {
    for ok in ["page://localhost/", "http://page.localhost/"] {
      assert!(is_page(&ok.parse().unwrap()), "{ok}");
    }
    for no in ["https://example.com/", "http://page.localhost.example/", "http://page.localhost:81/", "file:///C:/x", "http://tauri.localhost/"] {
      assert!(!is_page(&no.parse().unwrap()), "{no}");
    }
  }
}