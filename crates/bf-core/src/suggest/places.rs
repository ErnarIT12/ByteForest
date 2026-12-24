//! Places where the system and well-known programs keep what can go.
//!
//! A pattern is a path of names. A name that ends in `*` stands for all names with that
//! beginning. An exact name wins over a beginning and a longer beginning over a shorter one,
//! also when the winner leads to no rule: that is how something is kept that a wider pattern
//! would take.

use std::sync::OnceLock;

use super::rules::CleanupRule::{self, *};

/// What a pattern leads to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Spot {
    Take(CleanupRule),
    /// An entry of a downloads folder. Its name and age decide.
    Download,
}

/// A position in the patterns.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Place(u16);

impl Place {
    /// The top of a Unix system.
    pub(super) const SYSTEM: Self = Self(0);
    /// The top of a Windows drive or of another disk.
    pub(super) const DISK: Self = Self(1);
    /// The folder of a user.
    pub(super) const HOME: Self = Self(2);
}

/// What may be found by the signs around it, besides the known places.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Zone {
    /// Ordinary folders: everything.
    Open,
    /// Data of programs: only the caches of programs built on Chromium.
    Data,
    /// The system and installed programs: nothing.
    Closed,
}

const SYSTEM: &[(&str, CleanupRule)] = &[
    ("tmp/*", TempFiles),
    ("var/tmp/*", TempFiles),
    ("private/tmp/*", TempFiles),
    ("private/var/tmp/*", TempFiles),
    ("private/var/folders/*/*/T/*", TempFiles),
    ("Library/Logs/DiagnosticReports/*", CrashDumps),
    ("cores/*", CrashDumps),
    ("var/crash/*", CrashDumps),
    ("var/lib/systemd/coredump/*", CrashDumps),
    ("private/var/vm/sleepimage", Hibernation),
    (".Trashes", RecycleBin),
];

const DISK: &[(&str, CleanupRule)] = &[
    ("Windows/Temp/*", TempFiles),
    ("Windows/Minidump/*", CrashDumps),
    ("Windows/LiveKernelReports/*", CrashDumps),
    ("Windows/MEMORY.DMP", CrashDumps),
    (
        "ProgramData/Microsoft/Windows/WER/ReportArchive/*",
        CrashDumps,
    ),
    (
        "ProgramData/Microsoft/Windows/WER/ReportQueue/*",
        CrashDumps,
    ),
    (".pnpm-store", Dependencies),
    ("Windows.old*", PreviousWindows),
    ("hiberfil.sys", Hibernation),
    ("$Recycle.Bin", RecycleBin),
    (".Trashes", RecycleBin),
    (".Trash-*", RecycleBin),
    ("$Windows.~BT", UpdateDownloads),
    ("$Windows.~WS", UpdateDownloads),
    ("Windows/SoftwareDistribution/Download", UpdateDownloads),
    (
        "Windows/SoftwareDistribution/DeliveryOptimization",
        UpdateDownloads,
    ),
    (
        "Windows/ServiceProfiles/NetworkService/AppData/Local/Microsoft/Windows/DeliveryOptimization/Cache",
        UpdateDownloads,
    ),
];

const HOME: &[(&str, CleanupRule)] = &[
    ("AppData/Local/Temp/*", TempFiles),
    ("AppData/Local/CrashDumps", CrashDumps),
    (
        "AppData/Local/Microsoft/Windows/WER/ReportArchive",
        CrashDumps,
    ),
    (
        "AppData/Local/Microsoft/Windows/WER/ReportQueue",
        CrashDumps,
    ),
    ("Library/Logs/DiagnosticReports", CrashDumps),
    // Browsers that keep their caches apart from the profile.
    (
        "AppData/Local/Mozilla/Firefox/Profiles/*/cache2",
        BrowserCache,
    ),
    ("AppData/Local/Opera Software/*/Cache", BrowserCache),
    ("AppData/Local/Opera Software/*/*/Cache", BrowserCache),
    // Shaders are compiled again when a game or program needs them.
    ("AppData/Local/D3DSCache", AppCache),
    ("AppData/Local/NVIDIA/DXCache", AppCache),
    ("AppData/Local/NVIDIA/GLCache", AppCache),
    ("AppData/LocalLow/NVIDIA/PerDriverVersion/DXCache", AppCache),
    ("AppData/Local/AMD/DxCache", AppCache),
    ("AppData/Local/AMD/DxcCache", AppCache),
    ("AppData/Local/AMD/GLCache", AppCache),
    ("AppData/Local/AMD/VkCache", AppCache),
    ("AppData/Local/Intel/ShaderCache", AppCache),
    ("AppData/LocalLow/Intel/ShaderCache", AppCache),
    // Not the folders beside it: Outlook opens attachments there, and people edit them.
    ("AppData/Local/Microsoft/Windows/INetCache/IE", AppCache),
    ("AppData/Roaming/Adobe/Common/Media Cache", AppCache),
    ("AppData/Roaming/Adobe/Common/Media Cache Files", AppCache),
    ("AppData/Roaming/Adobe/Common/Peak Files", AppCache),
    (
        "Library/Application Support/Adobe/Common/Media Cache",
        AppCache,
    ),
    (
        "Library/Application Support/Adobe/Common/Media Cache Files",
        AppCache,
    ),
    (
        "Library/Application Support/Adobe/Common/Peak Files",
        AppCache,
    ),
    ("Library/Developer/CoreSimulator/Caches", AppCache),
    // Only the index: the local history of files needs what lies beside it.
    ("AppData/Local/JetBrains/*/index", AppCache),
    ("AppData/Local/Google/AndroidStudio*/index", AppCache),
    ("AppData/Local/Microsoft/vscode-cpptools/ipch", AppCache),
    ("AppData/Local/Thunderbird/Profiles/*/cache2", AppCache),
    // Package managers.
    (".npm/_cacache", PackageCache),
    ("AppData/Local/npm-cache/_cacache", PackageCache),
    ("AppData/Roaming/npm-cache/_cacache", PackageCache),
    ("AppData/Local/Yarn/Cache", PackageCache),
    (".bun/install/cache", PackageCache),
    ("AppData/Local/pip/cache", PackageCache),
    ("AppData/Local/uv/cache", PackageCache),
    (".cargo/registry", PackageCache),
    (".cargo/git", PackageCache),
    (".gradle/caches", PackageCache),
    (".gradle/wrapper/dists", PackageCache),
    (".nuget/packages", PackageCache),
    ("AppData/Local/NuGet/v3-cache", PackageCache),
    ("AppData/Local/Microsoft/TypeScript", PackageCache),
    (".nvm/.cache", PackageCache),
    (".ivy2/cache", PackageCache),
    ("go/pkg/mod", PackageCache),
    ("AppData/Local/go-build", PackageCache),
    (".composer/cache", PackageCache),
    ("AppData/Local/Composer/files", PackageCache),
    ("AppData/Local/Coursier/cache", PackageCache),
    ("AppData/Local/Pub/Cache/hosted", PackageCache),
    (".pub-cache/hosted", PackageCache),
    ("AppData/Local/vcpkg/archives", PackageCache),
    ("AppData/Local/electron/Cache", PackageCache),
    ("AppData/Local/electron-builder/Cache", PackageCache),
    ("AppData/Local/node-gyp/Cache", PackageCache),
    ("AppData/Local/deno/npm", PackageCache),
    ("AppData/Local/deno/remote", PackageCache),
    ("scoop/cache", PackageCache),
    ("Library/Developer/Xcode/DerivedData/*", BuildOutput),
    // Projects refer to what is in here, so it has to be installed again.
    ("AppData/Local/pnpm/store", Dependencies),
    ("Library/pnpm/store", Dependencies),
    (".local/share/pnpm/store", Dependencies),
    (".yarn/berry/cache", Dependencies),
    ("AppData/Local/Yarn/Berry/cache", Dependencies),
    ("AppData/Local/ms-playwright", Dependencies),
    ("AppData/Local/Cypress/Cache", Dependencies),
    ("AppData/Local/pypoetry/Cache/virtualenvs/*", Dependencies),
    // Xcode copies it from a connected device again, but only for the version that runs there.
    ("Library/Developer/Xcode/iOS DeviceSupport/*", Dependencies),
    ("AppData/Local/pypoetry/Cache/artifacts", PackageCache),
    ("AppData/Local/pypoetry/Cache/cache", PackageCache),
    ("AppData/Local/Unity/cache", GameEngineCache),
    ("AppData/LocalLow/Unity/Caches", GameEngineCache),
    (
        "AppData/Local/UnrealEngine/Common/DerivedDataCache",
        GameEngineCache,
    ),
    ("Library/Unity/cache", GameEngineCache),
    (
        "Library/Application Support/Epic/UnrealEngine/Common/DerivedDataCache",
        GameEngineCache,
    ),
    (".ollama/models", AiModels),
    (".lmstudio/models/*/*", AiModels),
    (
        "AppData/Local/Google/Chrome/User Data/OptGuideOnDeviceModel",
        AiModels,
    ),
    (
        "Library/Application Support/Google/Chrome/OptGuideOnDeviceModel",
        AiModels,
    ),
    (".Trash", RecycleBin),
    (".local/share/Trash", RecycleBin),
    ("AppData/Local/Docker/wsl/*/*", VirtualDisks),
    (
        "AppData/Local/Packages/*/LocalState/ext4.vhdx",
        VirtualDisks,
    ),
    ("AppData/Local/wsl/*/ext4.vhdx", VirtualDisks),
    (
        "Library/Containers/com.docker.docker/Data/vms/*/data/Docker.raw",
        VirtualDisks,
    ),
    (
        "Library/Application Support/MobileSync/Backup/*",
        DeviceBackups,
    ),
    (
        "AppData/Roaming/Apple Computer/MobileSync/Backup/*",
        DeviceBackups,
    ),
    ("Apple/MobileSync/Backup/*", DeviceBackups),
];

/// The folders of a user that hold nothing but caches: `~/.cache` and, on a Mac,
/// `~/Library/Caches`. Programs put things there that are more than a cache, too.
const CACHE_FOLDERS: &[&str] = &[".cache", "Library/Caches"];
const IN_CACHE_FOLDERS: &[(&str, CleanupRule)] = &[
    ("*", AppCache),
    ("JetBrains/*/index", AppCache),
    ("Google/AndroidStudio*/index", AppCache),
    ("Google/Chrome*", BrowserCache),
    ("google-chrome*", BrowserCache),
    ("Chromium", BrowserCache),
    ("Microsoft Edge*", BrowserCache),
    ("microsoft-edge*", BrowserCache),
    ("BraveSoftware", BrowserCache),
    ("Vivaldi*", BrowserCache),
    ("com.operasoftware.*", BrowserCache),
    ("opera", BrowserCache),
    ("Yandex*", BrowserCache),
    ("Firefox", BrowserCache),
    ("Mozilla", BrowserCache),
    ("Arc", BrowserCache),
    ("company.thebrowser.Browser", BrowserCache),
    ("Homebrew", PackageCache),
    ("CocoaPods", PackageCache),
    ("Coursier", PackageCache),
    ("Yarn", PackageCache),
    ("composer", PackageCache),
    ("electron", PackageCache),
    ("electron-builder", PackageCache),
    ("go-build", PackageCache),
    ("node-gyp", PackageCache),
    ("org.swift.swiftpm", PackageCache),
    ("pip", PackageCache),
    ("pnpm", PackageCache),
    ("typescript", PackageCache),
    ("uv", PackageCache),
    ("deno/npm", PackageCache),
    ("deno/remote", PackageCache),
    ("pypoetry/artifacts", PackageCache),
    ("pypoetry/cache", PackageCache),
    ("pypoetry/virtualenvs/*", Dependencies),
    ("ms-playwright", Dependencies),
    ("Cypress", Dependencies),
    ("puppeteer", Dependencies),
    ("selenium", Dependencies),
    ("huggingface/hub/*", AiModels),
    ("huggingface/datasets/*", AiModels),
    ("huggingface/xet", AiModels),
    ("lm-studio/models/*/*", AiModels),
    ("llama.cpp", AiModels),
    ("torch", AiModels),
    ("whisper", AiModels),
    ("clip", AiModels),
    ("kagglehub", AiModels),
    ("gpt4all", AiModels),
];
/// Some programs keep work there that is not saved or not uploaded yet, and a Mac looks
/// after its own.
const KEPT_IN_CACHE_FOLDERS: &[&str] = &[
    "Adobe InCopy*",
    "Adobe InDesign*",
    "audacity",
    "inkscape",
    "rclone",
    "com.apple.*",
    "CloudKit",
];

/// Never looked into: version control has the only copy of the work, Steam repairs its own
/// library, packages bring project files of their own, and ByteForest is running.
const CLOSED_ANYWHERE: &[&str] = &[
    ".git",
    ".hg",
    ".svn",
    "steamapps",
    "node_modules",
    OWN_FOLDER,
];
/// Where ByteForest keeps its data, also in folders for caches.
const OWN_FOLDER: &str = "dev.byteforest.app";

/// Folders at the top of a Unix system that belong to it or to installed programs.
const CLOSED_ON_SYSTEM: &[&str] = &[
    "Applications",
    "Library",
    "Network",
    "System",
    "bin",
    "boot",
    "cores",
    "dev",
    "etc",
    "lib",
    "lib32",
    "lib64",
    "libx32",
    "nix",
    "opt",
    "private",
    "proc",
    "run",
    "sbin",
    "snap",
    "srv",
    "sys",
    "tmp",
    "usr",
    "var",
];
/// The same on a Windows drive.
const CLOSED_ON_DISK: &[&str] = &[
    "$Recycle.Bin",
    "$WinREAgent",
    "Boot",
    "EFI",
    "MSOCache",
    "PerfLogs",
    "Program Files",
    "Program Files (Arm)",
    "Program Files (x86)",
    "ProgramData",
    "Recovery",
    "System Volume Information",
    "Windows",
    "WindowsApps",
    "XboxGames",
    "inetpub",
];

/// Where a folder is: its position in the patterns, if it has one, and its zone.
#[derive(Clone, Copy, Debug)]
pub(super) struct Position {
    pub(super) place: Option<Place>,
    pub(super) zone: Zone,
}

impl Position {
    /// The position of a scanned folder, from its full path.
    pub(super) fn of_root(path: &str) -> Self {
        let on_unix = path.starts_with('/');
        let mut names = path
            .split(|c| c == '/' || (!on_unix && c == '\\'))
            .filter(|name| !name.is_empty());
        let place = if on_unix {
            Place::SYSTEM
        } else {
            // The letter of the drive, or the server and the folder it shares.
            names.nth(usize::from(path.starts_with(r"\\")));
            Place::DISK
        };
        let top = Self {
            place: Some(place),
            zone: Zone::Open,
        };
        names.fold(top, |at, name| at.enter(name))
    }

    /// The position of the entry `name` in a folder at this one.
    pub(super) fn enter(self, name: &str) -> Self {
        let listed = |names: &[&str]| names.iter().any(|item| item.eq_ignore_ascii_case(name));
        if listed(CLOSED_ANYWHERE) {
            return Self {
                place: None,
                zone: Zone::Closed,
            };
        }
        let place = self
            .place
            .and_then(|place| Places::known().enter(place, name));
        let closed = match self.place {
            Some(Place::SYSTEM) => listed(CLOSED_ON_SYSTEM),
            Some(Place::DISK) => listed(CLOSED_ON_DISK),
            Some(Place::HOME) => listed(&["Applications", "scoop"]),
            _ => false,
        };
        let is_data = self.place == Some(Place::HOME)
            && (name.starts_with('.') || listed(&["AppData", "Library", "snap"]));
        let zone = if matches!(place, Some(Place::DISK | Place::HOME)) {
            // Also below a closed folder: `/run/media/<user>/<disk>`.
            Zone::Open
        } else if self.zone == Zone::Closed || closed || is_app_bundle(name) {
            Zone::Closed
        } else if is_data {
            Zone::Data
        } else {
            self.zone
        };
        Self { place, zone }
    }

    /// Whether nothing in a folder at this position can be suggested.
    pub(super) fn is_dead_end(self) -> bool {
        self.place.is_none() && self.zone == Zone::Closed
    }

    pub(super) fn spot(self) -> Option<Spot> {
        self.place.and_then(|place| Places::known().spot(place))
    }
}

fn is_app_bundle(name: &str) -> bool {
    name.rsplit_once('.')
        .is_some_and(|(_, extension)| extension.eq_ignore_ascii_case("app"))
}

struct Step {
    name: &'static str,
    /// `name` is only the beginning.
    open_end: bool,
    to: Place,
}

#[derive(Default)]
struct Junction {
    steps: Vec<Step>,
    spot: Option<Spot>,
}

/// The patterns as a tree.
struct Places(Vec<Junction>);

impl Places {
    fn known() -> &'static Self {
        static PLACES: OnceLock<Places> = OnceLock::new();
        PLACES.get_or_init(Self::build)
    }

    fn build() -> Self {
        let mut places = Self(vec![
            Junction::default(),
            Junction::default(),
            Junction::default(),
        ]);
        for (list, from) in [
            (SYSTEM, Place::SYSTEM),
            (DISK, Place::DISK),
            (HOME, Place::HOME),
        ] {
            for &(path, rule) in list {
                places.set(from, path, Spot::Take(rule));
            }
        }
        for folder in CACHE_FOLDERS {
            let caches = places.path(Place::HOME, folder);
            for &(path, rule) in IN_CACHE_FOLDERS {
                places.set(caches, path, Spot::Take(rule));
            }
            for name in KEPT_IN_CACHE_FOLDERS {
                places.path(caches, name);
            }
        }
        for from in [Place::DISK, Place::HOME] {
            places.set(from, "Downloads/*", Spot::Download);
        }
        // Where the folders of users and other disks are.
        for (from, path, to) in [
            (Place::SYSTEM, "Users/*", Place::HOME),
            (Place::SYSTEM, "home/*", Place::HOME),
            (Place::SYSTEM, "root", Place::HOME),
            (Place::SYSTEM, "Volumes/*", Place::DISK),
            (Place::SYSTEM, "mnt/*", Place::DISK),
            (Place::SYSTEM, "media/*/*", Place::DISK),
            (Place::SYSTEM, "run/media/*/*", Place::DISK),
            (Place::DISK, "Users/*", Place::HOME),
        ] {
            places.lead(from, path, to);
        }
        places
    }

    fn set(&mut self, from: Place, path: &'static str, spot: Spot) {
        let at = self.path(from, path);
        self.0[usize::from(at.0)].spot = Some(spot);
    }

    /// The position after `path`, made if it is not there yet.
    fn path(&mut self, from: Place, path: &'static str) -> Place {
        path.split('/').fold(from, |at, pattern| {
            let (name, open_end) = parse(pattern);
            let known = self.0[usize::from(at.0)]
                .steps
                .iter()
                .find(|step| step.open_end == open_end && step.name.eq_ignore_ascii_case(name));
            if let Some(step) = known {
                return step.to;
            }
            let to = Place(u16::try_from(self.0.len()).expect("a few hundred patterns"));
            self.0.push(Junction::default());
            self.0[usize::from(at.0)]
                .steps
                .push(Step { name, open_end, to });
            to
        })
    }

    /// Makes the last name of `path` lead to a position that is there already.
    fn lead(&mut self, from: Place, path: &'static str, to: Place) {
        let (at, last) = match path.rsplit_once('/') {
            Some((folder, last)) => (self.path(from, folder), last),
            None => (from, path),
        };
        let (name, open_end) = parse(last);
        self.0[usize::from(at.0)]
            .steps
            .push(Step { name, open_end, to });
    }

    /// The position of the entry `name` in the folder at `place`.
    fn enter(&self, place: Place, name: &str) -> Option<Place> {
        let steps = &self.0[usize::from(place.0)].steps;
        steps
            .iter()
            .find(|step| !step.open_end && step.name.eq_ignore_ascii_case(name))
            .or_else(|| {
                steps
                    .iter()
                    .filter(|step| step.open_end && begins_with(name, step.name))
                    .max_by_key(|step| step.name.len())
            })
            .map(|step| step.to)
    }

    fn spot(&self, place: Place) -> Option<Spot> {
        self.0[usize::from(place.0)].spot
    }
}

/// The name in a pattern, and whether it is only a beginning.
fn parse(pattern: &'static str) -> (&'static str, bool) {
    match pattern.strip_suffix('*') {
        Some(beginning) => (beginning, true),
        None => (pattern, false),
    }
}

fn begins_with(name: &str, beginning: &str) -> bool {
    name.as_bytes()
        .get(..beginning.len())
        .is_some_and(|start| start.eq_ignore_ascii_case(beginning.as_bytes()))
}
