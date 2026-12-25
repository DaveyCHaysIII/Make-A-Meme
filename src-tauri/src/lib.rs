//! Native side of Make-A-Meme. Kept deliberately small: dropped and pasted files, the
//! installed fonts (M5), the clipboard and the Save dialog (M6). All image and text drawing,
//! decoding and encoding happens in the webview.

mod clipboard;
mod project;
mod save;

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use tauri::{DragDropEvent, Emitter, Manager, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use clipboard::SystemClipboard;
use project::{LaunchFile, ProjectTarget};
use save::SaveTarget;

/// Event sent to the webview when files are dropped on the window from the desktop.
/// Only used where native drag-and-drop is on (Linux, see tauri.linux.conf.json): there
/// WebKitGTK gives the page no file data for a desktop drop, so the page reads the
/// files through `read_dropped_file` instead.
const FILES_DROPPED: &str = "make-a-meme://files-dropped";

/// The paths the user has dropped this session. `read_dropped_file` reads only these, so
/// the page can't use it to read arbitrary files.
#[derive(Default)]
struct DroppedFiles(Mutex<HashSet<PathBuf>>);

#[derive(Clone, serde::Serialize)]
struct FilesDropped {
    paths: Vec<PathBuf>,
    /// Drop point in physical pixels, relative to the webview.
    x: f64,
    y: f64,
}

/// Largest dropped file we read. Far above any photo, well below what would exhaust memory.
const MAX_DROPPED_BYTES: u64 = 512 * 1024 * 1024;

/// Returns the bytes of a file, if it is one the user dropped and not absurdly large.
fn read_if_dropped(dropped: &HashSet<PathBuf>, path: &Path, max_bytes: u64) -> Result<Vec<u8>, String> {
    if !dropped.contains(path) {
        return Err(format!("{} was not dropped on the window", path.display()));
    }
    let size = std::fs::metadata(path).map_err(|e| format!("{}: {e}", path.display()))?.len();
    if size > max_bytes {
        return Err(format!("{} is too large ({size} bytes)", path.display()));
    }
    std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))
}

/// Async, so the read runs off the main thread and a big file doesn't freeze the window.
#[tauri::command]
async fn read_dropped_file(path: PathBuf, state: tauri::State<'_, DroppedFiles>) -> Result<tauri::ipc::Response, String> {
    let dropped = state.0.lock().map_err(|e| e.to_string())?.clone();
    tauri::async_runtime::spawn_blocking(move || read_if_dropped(&dropped, &path, MAX_DROPPED_BYTES))
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
}

/// Bytes the page sent: a raw body normally, or an array of numbers where Tauri falls back
/// to its JSON message channel. That happened on every platform while the CSP blocked
/// Tauri's IPC protocol (its `connect-src` must allow `ipc:` and `http://ipc.localhost`),
/// and made every big transfer (clipboard, files, fonts) slow; kept for safety.
fn body_bytes(request: &tauri::ipc::Request<'_>) -> Result<Vec<u8>, String> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        tauri::ipc::InvokeBody::Json(value) => {
            serde_json::from_value::<Vec<u8>>(value.clone()).map_err(|e| format!("Unexpected data from the page: {e}"))
        }
    }
}

/// A whole-number header the page sent with raw bytes.
fn header_usize(request: &tauri::ipc::Request<'_>, name: &str) -> Result<usize, String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or_else(|| format!("Missing {name}"))
}

/// The clipboard image as `clipboard::pack_image` packs it, or no bytes when it holds none.
/// Async: reading a big image off the main thread keeps the window responsive.
#[tauri::command]
async fn read_clipboard_image(app: tauri::AppHandle) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<SystemClipboard>().read_image())
        .await
        .map_err(|e| e.to_string())?
        .map(|bytes| tauri::ipc::Response::new(bytes.unwrap_or_default()))
}

/// Files copied in the file manager. They become readable like dropped files.
#[tauri::command]
async fn read_clipboard_files(app: tauri::AppHandle) -> Result<Vec<PathBuf>, String> {
    let reader = app.clone();
    let paths = tauri::async_runtime::spawn_blocking(move || reader.state::<SystemClipboard>().files())
        .await
        .map_err(|e| e.to_string())??;
    app.state::<DroppedFiles>().0.lock().map_err(|e| e.to_string())?.extend(paths.iter().cloned());
    Ok(paths)
}

/// Puts an image on the clipboard: straight-alpha RGBA rows in the body, with `width` and
/// `height` headers. Returns the clipboard's stamp just after (see `clipboard_stamp`).
#[tauri::command]
async fn write_clipboard_image(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<Option<u32>, String> {
    let (width, height) = (header_usize(&request, "width")?, header_usize(&request, "height")?);
    let rgba = body_bytes(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<SystemClipboard>().write_image(width, height, rgba)?;
        Ok(clipboard::stamp())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// A number that changes whenever anything is put on the clipboard, or None where the system
/// has none. Ctrl+V compares it with the one from copying a layer, so it can paste the layer
/// without reading the picture back (#119 follow-up).
#[tauri::command]
fn clipboard_stamp() -> Option<u32> {
    clipboard::stamp()
}

/// Shows the Save dialog and remembers the path picked, so `write_saved_file` may write it.
/// Returns that path (with `.png` added if it had no image extension), or None if cancelled.
#[tauri::command]
async fn pick_save_path(app: tauri::AppHandle, default_name: String) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Save the meme")
        .set_file_name(default_name)
        .add_filter("PNG image", &["png"])
        .add_filter("JPEG image", &["jpg", "jpeg"])
        .blocking_save_file();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let picked = picked.into_path().map_err(|e| e.to_string())?;
    let path = save::with_image_extension(&picked);
    // The dialog asked about replacing the name as typed; with `.png` added, ask again.
    if path != picked && path.exists() {
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let replace = app
            .dialog()
            .message(format!("{name} already exists. Do you want to replace it?"))
            .title("Save the meme")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Replace".into(), "Cancel".into()))
            .blocking_show();
        if !replace {
            return Ok(None);
        }
    }
    *app.state::<SaveTarget>().0.lock().map_err(|e| e.to_string())? = Some(path.clone());
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Writes the encoded image (the body) to the path the last Save dialog picked.
#[tauri::command]
async fn write_saved_file(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let bytes = body_bytes(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<SaveTarget>();
        let mut target = state.0.lock().map_err(|e| e.to_string())?;
        save::write_target(&mut target, &bytes).map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Shows the Save project dialog and makes the path picked the project's file, which
/// `write_project_file` then writes. Returns that path (with `.meme` added), or None if cancelled.
#[tauri::command]
async fn pick_project_path(app: tauri::AppHandle, default_name: String) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Save the project")
        .set_file_name(default_name)
        .add_filter("Make-A-Meme project", &[project::EXTENSION])
        .blocking_save_file();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let picked = picked.into_path().map_err(|e| e.to_string())?;
    let path = project::with_project_extension(&picked);
    if path != picked && path.exists() {
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let replace = app
            .dialog()
            .message(format!("{name} already exists. Do you want to replace it?"))
            .title("Save the project")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Replace".into(), "Cancel".into()))
            .blocking_show();
        if !replace {
            return Ok(None);
        }
    }
    *app.state::<ProjectTarget>().0.lock().map_err(|e| e.to_string())? = Some(path.clone());
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Makes a project the user opened (and so may be read: see `DroppedFiles`) the project's
/// file, so saving writes back to it.
#[tauri::command]
fn use_project_path(path: PathBuf, app: tauri::AppHandle) -> Result<(), String> {
    let allowed = app.state::<DroppedFiles>().0.lock().map_err(|e| e.to_string())?.contains(&path);
    if !allowed || !project::is_project(&path) {
        return Err(format!("{} wasn't opened as a project", path.display()));
    }
    *app.state::<ProjectTarget>().0.lock().map_err(|e| e.to_string())? = Some(path);
    Ok(())
}

/// Forgets the project's file (a new, unsaved project), so the next save asks where.
#[tauri::command]
fn forget_project_path(app: tauri::AppHandle) -> Result<(), String> {
    *app.state::<ProjectTarget>().0.lock().map_err(|e| e.to_string())? = None;
    Ok(())
}

/// Writes the page's packed project over the project's file. Returns the path written.
#[tauri::command]
async fn write_project_file(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let bytes = body_bytes(&request)?;
    let path = app.state::<ProjectTarget>().0.lock().map_err(|e| e.to_string())?.clone().ok_or("The project has no file yet")?;
    tauri::async_runtime::spawn_blocking(move || project::write_project(&path, &bytes).map(|_| path.to_string_lossy().into_owned()))
        .await
        .map_err(|e| e.to_string())?
}

/// Shows the Open dialog for images and projects. The paths picked become readable like
/// dropped files (`read_dropped_file`).
#[tauri::command]
async fn pick_open_paths(app: tauri::AppHandle) -> Result<Vec<PathBuf>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Open images or a project")
        .add_filter("Images and projects", &["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "ico", project::EXTENSION])
        .add_filter("Make-A-Meme project", &[project::EXTENSION])
        .add_filter("All files", &["*"])
        .blocking_pick_files()
        .unwrap_or_default();
    let paths: Vec<PathBuf> = picked.into_iter().filter_map(|p| p.into_path().ok()).collect();
    app.state::<DroppedFiles>().0.lock().map_err(|e| e.to_string())?.extend(paths.iter().cloned());
    Ok(paths)
}

/// The project the app was opened with (a double-clicked `.meme`), once. It becomes readable
/// like a dropped file.
#[tauri::command]
fn take_launch_file(app: tauri::AppHandle) -> Result<Option<PathBuf>, String> {
    let path = app.state::<LaunchFile>().0.lock().map_err(|e| e.to_string())?.take();
    if let Some(p) = &path {
        app.state::<DroppedFiles>().0.lock().map_err(|e| e.to_string())?.insert(p.clone());
    }
    Ok(path)
}

/// The fonts found by the last `list_fonts`, so `read_font` can hand one to the page. Only
/// fonts in this list can be read.
#[derive(Default)]
struct InstalledFonts(Mutex<Option<Arc<fontdb::Database>>>);

/// The family names of the installed fonts, sorted and without duplicates. Includes
/// per-user fonts (on Windows those installed without admin rights). Reads every font
/// file's name table, which can take a second with many fonts installed, so it runs on a
/// background thread; it is read again each time so newly installed fonts show up.
#[tauri::command]
async fn list_fonts(state: tauri::State<'_, InstalledFonts>) -> Result<Vec<String>, String> {
    let db = tauri::async_runtime::spawn_blocking(|| {
        let mut db = fontdb::Database::new();
        db.load_system_fonts();
        Arc::new(db)
    })
    .await
    .map_err(|e| e.to_string())?;
    let names = family_names(db.faces().map(|face| face.families.as_slice()));
    *state.0.lock().map_err(|e| e.to_string())? = Some(db);
    Ok(names)
}

/// Largest font file handed to the page. Big CJK fonts are 20–30 MB.
const MAX_FONT_BYTES: usize = 64 * 1024 * 1024;

/// The file of an installed family's regular face, for the page to load itself. The webview
/// only knows the fonts that were installed when it started (WebView2 on Windows), so a font
/// installed while the app is open is drawn from this instead. Async: the file is read off
/// the main thread.
#[tauri::command]
async fn read_font(family: String, state: tauri::State<'_, InstalledFonts>) -> Result<tauri::ipc::Response, String> {
    let db = state.0.lock().map_err(|e| e.to_string())?.clone();
    let db = db.ok_or("The font list hasn't been read yet")?;
    tauri::async_runtime::spawn_blocking(move || font_file(&db, &family, MAX_FONT_BYTES))
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
}

/// The bytes of `family`'s regular (or closest) face. A face inside a font collection
/// (.ttc) other than the first can't be loaded by the page, so it is refused.
fn font_file(db: &fontdb::Database, family: &str, max_bytes: usize) -> Result<Vec<u8>, String> {
    let families = [fontdb::Family::Name(family)];
    let query = fontdb::Query { families: &families, ..fontdb::Query::default() };
    let id = db.query(&query).ok_or_else(|| format!("{family} isn't installed"))?;
    db.with_face_data(id, |data, index| {
        if index != 0 {
            Err(format!("{family} is part of a font collection and can't be loaded until the app restarts"))
        } else if data.len() > max_bytes {
            Err(format!("{family}'s font file is too large ({} bytes)", data.len()))
        } else {
            Ok(data.to_vec())
        }
    })
    .ok_or_else(|| format!("Couldn't read the font file for {family}"))?
}

/// One name per family: the first a font gives (its English name, by fontdb's ordering).
/// Hidden system families (starting with '.') are left out.
fn family_names<'a>(faces: impl Iterator<Item = &'a [(String, fontdb::Language)]>) -> Vec<String> {
    let mut names: Vec<String> = faces
        .filter_map(|families| families.first())
        .map(|(name, _)| name.trim().to_string())
        .filter(|name| !name.is_empty() && !name.starts_with('.'))
        .collect();
    names.sort_by_key(|name| name.to_lowercase());
    names.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
    names
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(DroppedFiles::default())
        .manage(InstalledFonts::default())
        .manage(SystemClipboard::default())
        .manage(SaveTarget::default())
        .manage(ProjectTarget::default())
        .manage(LaunchFile(Mutex::new(project::launch_project(std::env::args()))))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            read_dropped_file,
            list_fonts,
            read_font,
            read_clipboard_image,
            read_clipboard_files,
            write_clipboard_image,
            clipboard_stamp,
            pick_save_path,
            write_saved_file,
            pick_project_path,
            use_project_path,
            forget_project_path,
            write_project_file,
            pick_open_paths,
            take_launch_file
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, position }) = event {
                if let Ok(mut dropped) = window.state::<DroppedFiles>().0.lock() {
                    dropped.extend(paths.iter().cloned());
                }
                // Record the paths first, then tell the page, so its reads are allowed.
                let payload = FilesDropped { paths: paths.clone(), x: position.x, y: position.y };
                if let Err(err) = window.emit(FILES_DROPPED, payload) {
                    eprintln!("Couldn't send dropped files to the page: {err}");
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Make-A-Meme");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_dropped_files() {
        let dir = std::env::temp_dir().join(format!("make-a-meme-drop-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let dropped_path = dir.join("dropped.png");
        let other_path = dir.join("other.png");
        std::fs::write(&dropped_path, b"png bytes").unwrap();
        std::fs::write(&other_path, b"secret").unwrap();
        let dropped: HashSet<PathBuf> = [dropped_path.clone()].into();

        assert_eq!(read_if_dropped(&dropped, &dropped_path, 1024).unwrap(), b"png bytes");
        assert!(read_if_dropped(&dropped, &other_path, 1024).unwrap_err().contains("was not dropped"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn lists_each_family_once() {
        let en = fontdb::Language::English_UnitedStates;
        let faces = [
            vec![("Impact".to_string(), en)],
            vec![("Anton".to_string(), en)],
            vec![("impact".to_string(), en)],
            vec![(".Hidden".to_string(), en)],
            vec![],
            vec![("Arial".to_string(), en), ("Arial Localised".to_string(), en)],
        ];
        let names = family_names(faces.iter().map(|f| f.as_slice()));
        assert_eq!(names, ["Anton", "Arial", "Impact"]);
    }

    #[test]
    fn reads_an_installed_font_and_refuses_others() {
        let mut db = fontdb::Database::new();
        db.load_system_fonts();
        assert!(font_file(&db, "Not A Font Anyone Has", usize::MAX).unwrap_err().contains("isn't installed"));
        // Any installed font in its own file (CI's Linux runners have several).
        let face = db.faces().find(|f| f.index == 0 && matches!(f.source, fontdb::Source::File(_)));
        let Some(face) = face else { return };
        let fontdb::Source::File(path) = &face.source else { unreachable!() };
        let family = face.families[0].0.clone();
        let id = db.query(&fontdb::Query { families: &[fontdb::Family::Name(&family)], ..fontdb::Query::default() }).unwrap();
        let expected = db.with_face_data(id, |data, _| data.to_vec()).unwrap();
        assert!(!expected.is_empty(), "{}", path.display());
        assert_eq!(font_file(&db, &family, usize::MAX).unwrap(), expected);
        assert!(font_file(&db, &family, 8).unwrap_err().contains("too large"));
    }

    #[test]
    fn reports_a_missing_dropped_file() {
        let path = std::env::temp_dir().join("make-a-meme-drop-test-missing.png");
        let dropped: HashSet<PathBuf> = [path.clone()].into();
        assert!(read_if_dropped(&dropped, &path, 1024).is_err());
    }

    #[test]
    fn refuses_an_oversized_dropped_file() {
        let path = std::env::temp_dir().join(format!("make-a-meme-drop-test-big-{}.png", std::process::id()));
        std::fs::write(&path, [0u8; 16]).unwrap();
        let dropped: HashSet<PathBuf> = [path.clone()].into();
        assert!(read_if_dropped(&dropped, &path, 8).unwrap_err().contains("too large"));
        assert_eq!(read_if_dropped(&dropped, &path, 16).unwrap().len(), 16);
        std::fs::remove_file(&path).unwrap();
    }
}
