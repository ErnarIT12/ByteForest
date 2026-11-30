//! Platform-resolved folders exposed to the Settings page.
use std::fs;
use std::io;
use std::path::{Component, Path};

use serde::Deserialize;
use tauri::{AppHandle, Manager};

use crate::settings as store;

/// Fixed application data folders that can be opened in the OS file manager.
#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AppFolder {
    Settings,
    Logs,
    Snapshots,
}

/// Opens one of ByteForest's own data folders in Explorer / Finder, creating it first if needed.
#[tauri::command(async)]
pub fn open_app_folder(app: AppHandle, folder: AppFolder) -> Result<(), String> {
    let (base, dir) = match folder {
        AppFolder::Settings => store::config_base()
            .zip(store::settings_path().and_then(|p| p.parent().map(Path::to_path_buf)))
            .ok_or_else(|| "The settings folder is not available.".to_owned())?,
        AppFolder::Logs => crate::logging::log_base()
            .zip(crate::logging::log_dir())
            .ok_or_else(|| "The logs folder is not available.".to_owned())?,
        AppFolder::Snapshots => (
            app.path().local_data_dir().map_err(|e| e.to_string())?,
            crate::autosnap::auto_dir(&app)?,
        ),
    };
    let prepared =
        prepare_folder(&base, &dir).map_err(|e| format!("Could not prepare folder: {e}"))?;
    prepared.open().map_err(|e| e.to_string())
}

fn invalid_folder() -> io::Error {
    io::Error::other("Expected an application-owned directory")
}

fn prepare_folder(base: &Path, dir: &Path) -> io::Result<platform::Folder> {
    let suffix = dir.strip_prefix(base).map_err(|_| invalid_folder())?;
    if !base.is_absolute() || suffix.as_os_str().is_empty() {
        return Err(invalid_folder());
    }
    fs::create_dir_all(base)?;
    let mut folder = platform::Folder::at(base)?;
    for component in suffix.components() {
        let Component::Normal(name) = component else {
            return Err(invalid_folder());
        };
        folder.enter(name)?;
    }
    Ok(folder)
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::ffi::OsStr;
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    use std::path::PathBuf;
    use windows::Win32::Storage::FileSystem::{
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
        FILE_SHARE_READ,
    };

    pub(super) struct Folder {
        path: PathBuf,
        // Keep the entire app-owned path stable until the shell has opened it.
        directories: Vec<fs::File>,
    }

    impl Folder {
        pub(super) fn at(base: &Path) -> io::Result<Self> {
            Ok(Self {
                path: base.canonicalize()?,
                directories: Vec::new(),
            })
        }

        pub(super) fn enter(&mut self, name: &OsStr) -> io::Result<()> {
            self.path.push(name);
            if let Err(error) = fs::create_dir(&self.path)
                && error.kind() != io::ErrorKind::AlreadyExists
            {
                return Err(error);
            }
            let directory = fs::OpenOptions::new()
                .read(true)
                .share_mode(FILE_SHARE_READ.0)
                .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0)
                .open(&self.path)?;
            let metadata = directory.metadata()?;
            if !metadata.is_dir()
                || metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0
            {
                return Err(invalid_folder());
            }
            self.directories.push(directory);
            Ok(())
        }

        pub(super) fn open(self) -> Result<(), tauri_plugin_opener::Error> {
            tauri_plugin_opener::open_path(self.path, None::<&str>)
        }
    }
}

#[cfg(unix)]
mod platform {
    use super::*;
    use rustix::fs::{Mode, OFlags, mkdirat, openat};
    use std::ffi::OsStr;
    use std::os::unix::process::CommandExt;
    use std::process::Command;

    pub(super) struct Folder(fs::File);

    impl Folder {
        pub(super) fn at(base: &Path) -> io::Result<Self> {
            Ok(Self(fs::File::open(base)?))
        }

        pub(super) fn enter(&mut self, name: &OsStr) -> io::Result<()> {
            match mkdirat(&self.0, name, Mode::RWXU) {
                Ok(()) | Err(rustix::io::Errno::EXIST) => (),
                Err(error) => return Err(error.into()),
            }
            self.0 = openat(
                &self.0,
                name,
                OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
                Mode::empty(),
            )?
            .into();
            Ok(())
        }

        pub(super) fn open(self) -> io::Result<()> {
            #[cfg(target_os = "macos")]
            let mut manager = Command::new("/usr/bin/open");
            #[cfg(target_os = "macos")]
            manager.args(["-a", "Finder"]);
            #[cfg(not(target_os = "macos"))]
            let mut manager = Command::new("xdg-open");
            // SAFETY: fchdir is async-signal-safe. The child receives the verified
            // directory as its working directory without resolving its path again.
            unsafe {
                manager.pre_exec(move || rustix::process::fchdir(&self.0).map_err(Into::into));
            }
            if manager.arg(".").status()?.success() {
                Ok(())
            } else {
                Err(io::Error::other(
                    "The file manager could not open this folder",
                ))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_folder_names() {
        for name in ["settings", "logs", "snapshots"] {
            assert!(serde_json::from_value::<AppFolder>(name.into()).is_ok());
        }
        assert!(serde_json::from_value::<AppFolder>("../outside".into()).is_err());
    }

    #[test]
    fn creates_missing_directories_and_refuses_files() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().join("data");
        let dir = base.join("app/snapshots/auto");
        prepare_folder(&base, &dir).unwrap();
        prepare_folder(&base, &dir).unwrap();
        assert!(dir.is_dir());
        let file = base.join("file");
        fs::write(&file, "").unwrap();
        assert!(prepare_folder(&base, &file).is_err());
        assert!(prepare_folder(&base, &tmp.path().join("outside")).is_err());
    }

    #[test]
    fn refuses_redirected_app_directories_before_creating_children() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path();
        let link = base.join("link");
        let outside = base.join("outside");
        fs::create_dir(&outside).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, &link).unwrap();
        #[cfg(windows)]
        assert!(
            std::process::Command::new("cmd")
                .args(["/D", "/C", "mklink", "/J", "link", "outside"])
                .current_dir(base)
                .output()
                .unwrap()
                .status
                .success()
        );
        assert!(prepare_folder(base, &link).is_err());
        assert!(prepare_folder(base, &link.join("child")).is_err());
        assert!(!outside.join("child").exists());
    }
}
