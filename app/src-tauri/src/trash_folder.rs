//! Shows the Recycle Bin or the Trash. Emptying it stays with the user and the system:
//! ByteForest only ever moves things there.

/// What the system's file manager knows the bin as.
#[cfg(windows)]
fn location() -> Result<String, String> {
    Ok("shell:RecycleBinFolder".to_owned())
}

#[cfg(target_os = "macos")]
fn location() -> Result<String, String> {
    std::env::home_dir()
        .and_then(|home| home.join(".Trash").into_os_string().into_string().ok())
        .ok_or_else(|| "The home folder is unknown.".to_owned())
}

#[cfg(not(any(windows, target_os = "macos")))]
fn location() -> Result<String, String> {
    Ok("trash:///".to_owned())
}

/// Opens the bin in a window of the file manager.
#[tauri::command(async)]
pub fn open_trash() -> Result<(), String> {
    tauri_plugin_opener::open_url(location()?, None::<&str>).map_err(|err| err.to_string())
}
