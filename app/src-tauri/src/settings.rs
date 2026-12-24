//! Small persistent user settings stored as JSON in `%APPDATA%\ByteForest\settings.json`.

use std::fs::{File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Color theme choice (`dark` = Graphite, `light` = Silver, `system` = follow OS).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum ThemePreference {
    #[default]
    Dark,
    Light,
    System,
}

/// Curated metals accent choice.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum AccentPreference {
    #[default]
    Silver,
    Copper,
    Brass,
}

/// Surface background ramp (`graphite` = default, `carbon` = deeper / cool, `neutral` = zero tint / warm).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum BackgroundPreference {
    #[default]
    Graphite,
    Carbon,
    Neutral,
}

/// Disk map color palette.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum MapPalette {
    #[default]
    Metals,
    Monochrome,
    HighContrast,
}

/// How the disk map colors tiles (`depth` = by folder, `category` = by file type, `age` = by the
/// time since the last change).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum MapColorMode {
    #[default]
    Depth,
    Category,
    Age,
}

/// Row height and spacing density.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum Density {
    #[default]
    Comfortable,
    Compact,
}

/// Motion preference (`system` follows OS reduced-motion setting).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum ReduceMotion {
    #[default]
    System,
    On,
    Off,
}

/// Supported interface zoom levels (percent).
pub const UI_SCALE_CHOICES: [u16; 4] = [90, 100, 110, 125];
/// Default interface zoom level (percent).
pub const DEFAULT_UI_SCALE: u16 = 100;

/// Supported Overview polling intervals (seconds).
pub const OVERVIEW_REFRESH_CHOICES: [u8; 3] = [1, 2, 5];
/// Default Overview polling interval (seconds).
pub const DEFAULT_OVERVIEW_REFRESH_SECS: u8 = 2;

/// Automatic snapshots kept unless the user changes it.
pub const DEFAULT_AUTO_SNAPSHOT_KEEP: u8 = 10;
/// Most automatic snapshots that can be kept.
pub const MAX_AUTO_SNAPSHOT_KEEP: u8 = 50;

/// Snaps any percentage to the nearest supported interface scale (`90`, `100`, `110`, or `125`).
pub fn sanitize_ui_scale(value: u16) -> u16 {
    UI_SCALE_CHOICES
        .into_iter()
        .min_by_key(|&choice| (choice.abs_diff(value), std::cmp::Reverse(choice)))
        .unwrap_or(DEFAULT_UI_SCALE)
}

/// Snaps any polling interval (seconds) to the nearest supported step (`1`, `2`, or `5`).
pub fn sanitize_overview_refresh_secs(value: u8) -> u8 {
    OVERVIEW_REFRESH_CHOICES
        .into_iter()
        .min_by_key(|&choice| (choice.abs_diff(value), std::cmp::Reverse(choice)))
        .unwrap_or(DEFAULT_OVERVIEW_REFRESH_SECS)
}

fn de_or_default<'de, D, T>(deserializer: D) -> Result<T, D::Error>
where
    D: Deserializer<'de>,
    T: DeserializeOwned + Default,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(serde_json::from_value(value).unwrap_or_default())
}

fn de_bool_default_true<'de, D>(deserializer: D) -> Result<bool, D::Error>
where
    D: Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(value.as_bool().unwrap_or(true))
}

fn de_exclusions<'de, D>(deserializer: D) -> Result<Vec<String>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    let Some(items) = value.as_array() else {
        return Ok(Vec::new());
    };
    Ok(items
        .iter()
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect())
}

fn de_auto_snapshot_keep<'de, D>(deserializer: D) -> Result<u8, D::Error>
where
    D: Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    if let Some(n) = value.as_i64() {
        Ok(n.clamp(0, i64::from(MAX_AUTO_SNAPSHOT_KEEP)) as u8)
    } else if let Some(n) = value.as_u64() {
        Ok(n.min(u64::from(MAX_AUTO_SNAPSHOT_KEEP)) as u8)
    } else {
        Ok(DEFAULT_AUTO_SNAPSHOT_KEEP)
    }
}

fn de_ui_scale<'de, D>(deserializer: D) -> Result<u16, D::Error>
where
    D: Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    if let Some(n) = value.as_i64() {
        Ok(sanitize_ui_scale(n.clamp(0, i64::from(u16::MAX)) as u16))
    } else if let Some(n) = value.as_u64() {
        Ok(sanitize_ui_scale(n.min(u64::from(u16::MAX)) as u16))
    } else {
        Ok(DEFAULT_UI_SCALE)
    }
}

fn de_overview_refresh_secs<'de, D>(deserializer: D) -> Result<u8, D::Error>
where
    D: Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    if let Some(n) = value.as_i64() {
        Ok(sanitize_overview_refresh_secs(
            n.clamp(0, i64::from(u8::MAX)) as u8,
        ))
    } else if let Some(n) = value.as_u64() {
        Ok(sanitize_overview_refresh_secs(
            n.min(u64::from(u8::MAX)) as u8
        ))
    } else {
        Ok(DEFAULT_OVERVIEW_REFRESH_SECS)
    }
}

/// User settings. Missing or malformed fields fall back safely to their defaults.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(default)]
pub struct Settings {
    /// Ignore legacy webview preferences after the first successful migration.
    #[serde(deserialize_with = "de_or_default")]
    pub legacy_preferences_migrated: bool,
    /// Theme choice: Graphite (`dark`), Silver (`light`), or follow OS (`system`).
    #[serde(deserialize_with = "de_or_default")]
    pub theme: ThemePreference,
    /// Accent color (`silver`, `copper`, or `brass`).
    #[serde(deserialize_with = "de_or_default")]
    pub accent: AccentPreference,
    /// Surface background ramp (`graphite`, `carbon`, or `neutral`).
    #[serde(deserialize_with = "de_or_default")]
    pub background: BackgroundPreference,
    /// Disk map color palette (`metals`, `monochrome`, or `high_contrast`).
    #[serde(deserialize_with = "de_or_default")]
    pub map_palette: MapPalette,
    /// Disk map coloring mode (`depth` for folders, `category` for file types).
    #[serde(deserialize_with = "de_or_default")]
    pub map_color_mode: MapColorMode,
    /// Interface row density (`comfortable` or `compact`).
    #[serde(deserialize_with = "de_or_default")]
    pub density: Density,
    /// Interface zoom percentage (`90`, `100`, `110`, or `125`).
    #[serde(deserialize_with = "de_ui_scale")]
    pub ui_scale: u16,
    /// Motion preference (`system`, `on`, or `off`).
    #[serde(deserialize_with = "de_or_default")]
    pub reduce_motion: ReduceMotion,
    /// Restart as administrator at every start.
    #[serde(deserialize_with = "de_or_default")]
    pub always_elevated: bool,
    /// Names, wildcards and absolute paths left out of every scan; see
    /// [`bf_core::ExclusionSet::from_patterns`] for the syntax.
    #[serde(deserialize_with = "de_exclusions")]
    pub exclusions: Vec<String>,
    /// Default value for including hidden and system files in duplicate searches.
    #[serde(deserialize_with = "de_or_default")]
    pub include_hidden_by_default: bool,
    /// How many automatic snapshots to keep (`0` turns them off).
    #[serde(deserialize_with = "de_auto_snapshot_keep")]
    pub auto_snapshot_keep: u8,
    /// Overview system metrics refresh interval in seconds (`1`, `2`, or `5`).
    #[serde(deserialize_with = "de_overview_refresh_secs")]
    pub overview_refresh_secs: u8,
    /// Pause Overview polling while the window is hidden.
    #[serde(deserialize_with = "de_bool_default_true")]
    pub overview_pause_hidden: bool,
    /// Ask for confirmation before moving items to the Recycle Bin / Trash.
    #[serde(deserialize_with = "de_bool_default_true")]
    pub confirm_before_trash: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            legacy_preferences_migrated: false,
            theme: ThemePreference::default(),
            accent: AccentPreference::default(),
            background: BackgroundPreference::default(),
            map_palette: MapPalette::default(),
            map_color_mode: MapColorMode::default(),
            density: Density::default(),
            ui_scale: DEFAULT_UI_SCALE,
            reduce_motion: ReduceMotion::default(),
            always_elevated: false,
            exclusions: Vec::new(),
            include_hidden_by_default: false,
            auto_snapshot_keep: DEFAULT_AUTO_SNAPSHOT_KEEP,
            overview_refresh_secs: DEFAULT_OVERVIEW_REFRESH_SECS,
            overview_pause_hidden: true,
            confirm_before_trash: true,
        }
    }
}

impl Settings {
    /// The settings with `exclusions` trimmed, deduplicated and capped, snapshot count
    /// clamped to `0..=50`, `ui_scale` snapped to `90|100|110|125`, and
    /// `overview_refresh_secs` snapped to `1|2|5`.
    pub fn sanitized(mut self) -> Self {
        self.exclusions = bf_core::normalize_patterns(&self.exclusions);
        self.auto_snapshot_keep = self.auto_snapshot_keep.min(MAX_AUTO_SNAPSHOT_KEEP);
        self.ui_scale = sanitize_ui_scale(self.ui_scale);
        self.overview_refresh_secs = sanitize_overview_refresh_secs(self.overview_refresh_secs);
        self
    }
}

/// What was found in the settings file.
#[derive(Serialize, Clone, Debug, Default, PartialEq, Eq)]
pub struct LoadedSettings {
    pub settings: Settings,
    /// The file holds no settings any more, so `settings` are the defaults, except that they
    /// keep as many snapshots as possible.
    pub damaged: bool,
}

/// Reads settings from `path`. A missing file gives the defaults, and so does a damaged one. A
/// file that cannot be read is an error, so that nobody takes the defaults for the user's choice.
/// Loaded settings are sanitized so a hand-edited file cannot exceed the configured caps.
pub fn load(path: &Path) -> io::Result<LoadedSettings> {
    let bytes = match read_patiently(path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(LoadedSettings::default()),
        Err(e) => {
            tracing::warn!("cannot read settings {}: {e}", path.display());
            return Err(e);
        }
    };
    // Some text editors put a byte order mark in front.
    let json = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes);
    Ok(match serde_json::from_slice::<Settings>(json) {
        Ok(settings) => LoadedSettings {
            settings: settings.sanitized(),
            damaged: false,
        },
        Err(e) => {
            tracing::warn!("damaged settings {}, using defaults: {e}", path.display());
            // How many snapshots to keep is lost as well. The default could be less than that,
            // and the next scan would delete the others for good.
            let settings = Settings {
                auto_snapshot_keep: MAX_AUTO_SNAPSHOT_KEEP,
                ..Settings::default()
            };
            LoadedSettings {
                settings,
                damaged: true,
            }
        }
    })
}

/// Reads a file, trying again for a moment: virus scanners and sync programs hold files briefly.
fn read_patiently(path: &Path) -> io::Result<Vec<u8>> {
    let mut tries = 0;
    loop {
        match std::fs::read(path) {
            Err(e) if e.kind() != io::ErrorKind::NotFound && tries < 2 => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            outcome => return outcome,
        }
    }
}

/// Creates a uniquely named sibling temp file with `create_new(true)` so pre-existing
/// files or symbolic links at a predictable `.tmp` path are never followed or clobbered.
pub(crate) fn create_unique_temp(path: &Path) -> io::Result<(PathBuf, File)> {
    let pid = std::process::id();
    for _ in 0..128 {
        let seq = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let tmp = with_suffix(path, &format!(".{pid}.{seq}.tmp"));
        match OpenOptions::new().write(true).create_new(true).open(&tmp) {
            Ok(file) => return Ok((tmp, file)),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "could not allocate a unique temporary file",
    ))
}

/// Writes settings to `path`, creating the parent folder if needed. The data goes to a
/// unique temporary file created with `create_new` first and is renamed over `path`, so a
/// crash cannot leave a half-written file and a pre-existing `.tmp` link cannot be followed.
/// A damaged file is kept beside as `settings.json.bad`; one that cannot be read stays.
pub fn save(path: &Path, s: &Settings) -> io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let damaged = load(path)?.damaged;
    let text = serde_json::to_string_pretty(s).map_err(io::Error::other)?;
    let (tmp, mut file) = create_unique_temp(path)?;
    // On the disk before the rename: after a power cut the file would be there, but empty.
    let write_res = file
        .write_all(text.as_bytes())
        .and_then(|()| file.sync_all());
    drop(file);
    if let Err(e) = write_res {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    let set_aside = if damaged {
        std::fs::rename(path, with_suffix(path, ".bad"))
    } else {
        Ok(())
    };
    set_aside
        .and_then(|()| std::fs::rename(&tmp, path))
        .inspect_err(|_| {
            let _ = std::fs::remove_file(&tmp);
        })
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

/// Platform configuration base, or `None` when the configured location is not absolute.
/// There is deliberately no fallback to the current folder: an elevated process often
/// starts in `C:\Windows\System32`.
pub(crate) fn config_base() -> Option<PathBuf> {
    #[cfg(windows)]
    let base = std::env::var_os("APPDATA");
    #[cfg(target_os = "macos")]
    let base = std::env::home_dir().map(|p| p.join("Library/Application Support").into_os_string());
    #[cfg(all(unix, not(target_os = "macos")))]
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .or_else(|| std::env::home_dir().map(|p| p.join(".config").into_os_string()));
    absolute_base(base)
}

fn absolute_base(base: Option<std::ffi::OsString>) -> Option<PathBuf> {
    base.map(PathBuf::from).filter(|path| path.is_absolute())
}

/// Settings file below the given `APPDATA` value.
pub fn settings_path() -> Option<PathBuf> {
    Some(config_base()?.join("ByteForest").join("settings.json"))
}

/// Loads the settings from the default path, or the defaults when there is none.
pub fn load_default_path() -> io::Result<LoadedSettings> {
    settings_path().map_or_else(|| Ok(LoadedSettings::default()), |p| load(&p))
}

/// Saves the settings to the default path. Fails when `APPDATA` is not set.
pub fn save_default_path(s: &Settings) -> io::Result<()> {
    match settings_path() {
        Some(p) => save(&p, s),
        None => {
            tracing::warn!("the user settings folder is not available");
            Err(io::Error::new(
                io::ErrorKind::NotFound,
                "the user settings folder is not available",
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Temp folder under `BF_TEST_TMP` when set, else the system temp folder.
    fn temp_dir() -> tempfile::TempDir {
        match std::env::var_os("BF_TEST_TMP") {
            Some(base) => tempfile::tempdir_in(base).unwrap(),
            None => tempfile::tempdir().unwrap(),
        }
    }

    /// The settings of a file that can be read and is not damaged.
    fn sound(path: &Path) -> Settings {
        let loaded = load(path).unwrap();
        assert!(!loaded.damaged);
        loaded.settings
    }

    #[test]
    fn missing_file_gives_defaults() {
        let dir = temp_dir();
        assert_eq!(sound(&dir.path().join("nope.json")), Settings::default());
    }

    #[test]
    fn damaged_file_gives_defaults_that_cost_no_snapshots_and_says_so() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        let safe = Settings {
            auto_snapshot_keep: MAX_AUTO_SNAPSHOT_KEEP,
            ..Settings::default()
        };
        let broken: [&[u8]; 4] = [b"{garbage", b"", &[0; 40], b"\xff\xfe{\0}\0"];
        for bytes in broken {
            std::fs::write(&path, bytes).unwrap();
            let loaded = load(&path).unwrap();
            assert!(loaded.damaged, "{bytes:?}");
            assert_eq!(loaded.settings, safe);
            // Reading changes nothing.
            assert_eq!(std::fs::read(&path).unwrap(), bytes);
        }
    }

    #[test]
    fn unreadable_file_is_an_error_and_not_the_defaults() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        std::fs::create_dir(&path).unwrap();
        assert!(load(&path).is_err());
    }

    #[test]
    fn nothing_is_saved_over_a_file_that_cannot_be_read() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        std::fs::create_dir(&path).unwrap();
        assert!(save(&path, &Settings::default()).is_err());
        assert!(path.is_dir());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn saving_over_a_damaged_file_keeps_it_aside() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, r#"{"exclusions": ["Archive"],"#).unwrap();
        let chosen = Settings {
            ui_scale: 110,
            ..Settings::default()
        };
        save(&path, &chosen).unwrap();
        assert_eq!(sound(&path), chosen);
        let kept = std::fs::read_to_string(dir.path().join("settings.json.bad")).unwrap();
        assert_eq!(kept, r#"{"exclusions": ["Archive"],"#);
        // A sound file is simply replaced.
        save(&path, &Settings::default()).unwrap();
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
    }

    #[test]
    fn a_file_saved_by_a_text_editor_with_a_byte_order_mark_is_read() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "\u{feff}{\"always_elevated\": true}").unwrap();
        assert!(sound(&path).always_elevated);
    }

    #[test]
    fn empty_object_uses_field_defaults() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "{}").unwrap();
        assert_eq!(sound(&path), Settings::default());
    }

    #[test]
    fn config_base_must_be_absolute() {
        assert_eq!(absolute_base(None), None);
        assert_eq!(absolute_base(Some("".into())), None);
        assert_eq!(absolute_base(Some("relative".into())), None);
        let base = temp_dir();
        assert_eq!(
            absolute_base(Some(base.path().into())),
            Some(base.path().into())
        );
    }

    #[test]
    fn old_file_without_exclusions_loads_with_none() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, r#"{"always_elevated": true}"#).unwrap();
        let s = sound(&path);
        assert!(s.always_elevated);
        assert!(s.exclusions.is_empty());
    }

    #[test]
    fn sanitized_trims_dedupes_and_caps_exclusions() {
        let s = Settings {
            always_elevated: false,
            exclusions: vec![" a ".into(), "a".into(), String::new(), "x".repeat(300)],
            ..Settings::default()
        }
        .sanitized();
        assert_eq!(s.exclusions, vec!["a".to_string()]);
        let many = Settings {
            always_elevated: false,
            exclusions: (0..400).map(|i| format!("p{i}")).collect(),
            ..Settings::default()
        }
        .sanitized();
        assert_eq!(many.exclusions.len(), 200);
    }

    #[test]
    fn save_then_load_round_trips_and_creates_folder() {
        let dir = temp_dir();
        let path = dir.path().join("sub").join("settings.json");
        let s = Settings {
            legacy_preferences_migrated: true,
            theme: ThemePreference::Light,
            accent: AccentPreference::Copper,
            background: BackgroundPreference::Carbon,
            map_palette: MapPalette::HighContrast,
            map_color_mode: MapColorMode::Age,
            density: Density::Compact,
            ui_scale: 110,
            reduce_motion: ReduceMotion::On,
            always_elevated: true,
            exclusions: vec!["node_modules".to_string(), r"C:\Windows\WinSxS".to_string()],
            include_hidden_by_default: true,
            auto_snapshot_keep: 20,
            overview_refresh_secs: 5,
            overview_pause_hidden: false,
            confirm_before_trash: false,
        };
        save(&path, &s).unwrap();
        assert_eq!(sound(&path), s);
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.contains("\"always_elevated\""), "{text}");
        assert!(
            text.contains("\"map_palette\": \"high_contrast\""),
            "{text}"
        );
        assert!(text.contains("\"map_color_mode\": \"age\""), "{text}");
        assert!(text.contains("\"ui_scale\": 110"), "{text}");
    }

    #[test]
    fn old_v05_file_loads_with_new_defaults() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        std::fs::write(
            &path,
            r#"{"always_elevated": true, "exclusions": ["*.tmp"], "auto_snapshot_keep": 15}"#,
        )
        .unwrap();
        let loaded = sound(&path);
        assert_eq!(
            loaded,
            Settings {
                always_elevated: true,
                exclusions: vec!["*.tmp".to_string()],
                auto_snapshot_keep: 15,
                ..Settings::default()
            }
        );
        assert_eq!(loaded.theme, ThemePreference::Dark);
        assert_eq!(loaded.accent, AccentPreference::Silver);
        assert_eq!(loaded.background, BackgroundPreference::Graphite);
        assert_eq!(loaded.map_palette, MapPalette::Metals);
        assert_eq!(loaded.map_color_mode, MapColorMode::Depth);
        assert_eq!(loaded.density, Density::Comfortable);
        assert_eq!(loaded.ui_scale, 100);
        assert_eq!(loaded.reduce_motion, ReduceMotion::System);
        assert!(!loaded.include_hidden_by_default);
        assert_eq!(loaded.overview_refresh_secs, 2);
        assert!(loaded.overview_pause_hidden);
        assert!(loaded.confirm_before_trash);
    }

    #[test]
    fn sanitized_clamps_scale_and_refresh_interval() {
        assert_eq!(sanitize_ui_scale(0), 90);
        assert_eq!(sanitize_ui_scale(50), 90);
        assert_eq!(sanitize_ui_scale(90), 90);
        assert_eq!(sanitize_ui_scale(95), 100);
        assert_eq!(sanitize_ui_scale(100), 100);
        assert_eq!(sanitize_ui_scale(105), 110);
        assert_eq!(sanitize_ui_scale(110), 110);
        assert_eq!(sanitize_ui_scale(118), 125);
        assert_eq!(sanitize_ui_scale(125), 125);
        assert_eq!(sanitize_ui_scale(400), 125);
        assert!(UI_SCALE_CHOICES.contains(&DEFAULT_UI_SCALE));

        assert_eq!(sanitize_overview_refresh_secs(0), 1);
        assert_eq!(sanitize_overview_refresh_secs(1), 1);
        assert_eq!(sanitize_overview_refresh_secs(2), 2);
        assert_eq!(sanitize_overview_refresh_secs(3), 2);
        assert_eq!(sanitize_overview_refresh_secs(4), 5);
        assert_eq!(sanitize_overview_refresh_secs(5), 5);
        assert_eq!(sanitize_overview_refresh_secs(99), 5);
        assert!(OVERVIEW_REFRESH_CHOICES.contains(&DEFAULT_OVERVIEW_REFRESH_SECS));

        let s = Settings {
            ui_scale: 999,
            overview_refresh_secs: 60,
            auto_snapshot_keep: 120,
            ..Settings::default()
        }
        .sanitized();
        assert_eq!(s.ui_scale, 125);
        assert_eq!(s.overview_refresh_secs, 5);
        assert_eq!(s.auto_snapshot_keep, 50);
    }

    #[test]
    fn malformed_fields_fall_back_without_wiping_valid_siblings() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        let raw = serde_json::json!({
            "theme": "neon-blue",
            "accent": 42,
            "background": "rainbow",
            "map_palette": "invalid",
            "map_color_mode": null,
            "density": "ultra",
            "ui_scale": "huge",
            "reduce_motion": 1,
            "always_elevated": true,
            "exclusions": ["node_modules", 123, "  .git  "],
            "include_hidden_by_default": "yes",
            "auto_snapshot_keep": -10,
            "overview_refresh_secs": "fast",
            "overview_pause_hidden": "nope",
            "confirm_before_trash": 0
        });
        std::fs::write(&path, raw.to_string()).unwrap();
        let loaded = sound(&path);
        assert!(loaded.always_elevated);
        assert_eq!(loaded.exclusions, vec!["node_modules", ".git"]);
        assert_eq!(loaded.theme, ThemePreference::Dark);
        assert_eq!(loaded.accent, AccentPreference::Silver);
        assert_eq!(loaded.background, BackgroundPreference::Graphite);
        assert_eq!(loaded.map_palette, MapPalette::Metals);
        assert_eq!(loaded.map_color_mode, MapColorMode::Depth);
        assert_eq!(loaded.density, Density::Comfortable);
        assert_eq!(loaded.ui_scale, 100);
        assert_eq!(loaded.reduce_motion, ReduceMotion::System);
        assert!(!loaded.include_hidden_by_default);
        assert_eq!(loaded.auto_snapshot_keep, 0);
        assert_eq!(loaded.overview_refresh_secs, 2);
        assert!(loaded.overview_pause_hidden);
        assert!(loaded.confirm_before_trash);
    }

    #[test]
    fn numeric_extremes_on_disk_are_clamped_without_panic() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        let raw = serde_json::json!({
            "ui_scale": -50,
            "overview_refresh_secs": 999999,
            "auto_snapshot_keep": 999999
        });
        std::fs::write(&path, raw.to_string()).unwrap();
        let loaded = sound(&path);
        assert_eq!(loaded.ui_scale, 90);
        assert_eq!(loaded.overview_refresh_secs, 5);
        assert_eq!(loaded.auto_snapshot_keep, 50);

        let raw2 = serde_json::json!({
            "ui_scale": 999999,
            "overview_refresh_secs": -5,
            "auto_snapshot_keep": 2.5
        });
        std::fs::write(&path, raw2.to_string()).unwrap();
        let loaded2 = sound(&path);
        assert_eq!(loaded2.ui_scale, 125);
        assert_eq!(loaded2.overview_refresh_secs, 1);
        assert_eq!(loaded2.auto_snapshot_keep, 10);
    }

    #[test]
    fn auto_snapshot_keep_defaults_to_ten_and_is_clamped() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, r#"{"always_elevated": true}"#).unwrap();
        assert_eq!(sound(&path).auto_snapshot_keep, 10);
        std::fs::write(&path, "{}").unwrap();
        assert_eq!(sound(&path).auto_snapshot_keep, 10);
        std::fs::write(&path, r#"{"auto_snapshot_keep": 0}"#).unwrap();
        assert_eq!(sound(&path).auto_snapshot_keep, 0);
        let big = Settings {
            auto_snapshot_keep: 200,
            ..Settings::default()
        };
        assert_eq!(big.sanitized().auto_snapshot_keep, 50);
    }

    #[test]
    fn load_sanitizes_oversized_values_from_disk() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        let many: Vec<String> = (0..300).map(|i| format!(" p{i} ")).collect();
        let raw = serde_json::json!({
            "always_elevated": false,
            "exclusions": many,
            "auto_snapshot_keep": 250,
        });
        std::fs::write(&path, raw.to_string()).unwrap();
        let loaded = sound(&path);
        assert_eq!(loaded.auto_snapshot_keep, MAX_AUTO_SNAPSHOT_KEEP);
        assert_eq!(loaded.exclusions.len(), 200);
        assert_eq!(loaded.exclusions[0], "p0");
    }

    #[test]
    fn save_does_not_clobber_preexisting_predictable_tmp_file() {
        let dir = temp_dir();
        let path = dir.path().join("settings.json");
        let bait = dir.path().join("settings.json.tmp");
        std::fs::write(&bait, b"do not touch").unwrap();
        save(&path, &Settings::default()).unwrap();
        assert_eq!(std::fs::read(&bait).unwrap(), b"do not touch");
        assert!(path.exists());
    }
}
