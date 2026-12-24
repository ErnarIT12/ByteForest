//! The system's file dialogs. All of them block, so they are opened from a blocking task.

use tauri::{AppHandle, Runtime};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder};

/// A file dialog of the main window: it stays in front of the window, which takes no input
/// until it is closed.
pub(crate) fn file_dialog<R: Runtime>(app: &AppHandle<R>) -> FileDialogBuilder<R> {
    let dialog = app.dialog().file();
    #[cfg(any(windows, target_os = "macos"))]
    let dialog = match tauri::Manager::get_webview_window(app, "main") {
        Some(window) => dialog.set_parent(&window),
        None => dialog,
    };
    dialog
}

/// Lets the user choose a folder; `None` when they cancel.
#[tauri::command]
pub async fn pick_folder(app: AppHandle) -> Result<Option<String>, String> {
    let chosen =
        tauri::async_runtime::spawn_blocking(move || file_dialog(&app).blocking_pick_folder())
            .await
            .map_err(|err| err.to_string())?;
    let Some(folder) = chosen else {
        return Ok(None);
    };
    let path = folder.into_path().map_err(|err| err.to_string())?;
    path.into_os_string()
        .into_string()
        .map(Some)
        .map_err(|_| "This folder name cannot be represented as Unicode.".to_owned())
}
