//! What each rule stands for, and the signs beside a folder that tell what it is.

use bitflags::bitflags;
use serde::{Deserialize, Serialize};

/// How much thought an item needs before it goes.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "snake_case")]
pub enum CleanupLevel {
    /// Programs create it again by themselves.
    Safe,
    /// It can be had again, but that takes a download or a decision.
    Review,
    /// Only the system, or the program it belongs to, can free this space properly.
    Manual,
}

/// Why something is suggested for cleanup.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum CleanupRule {
    /// Entries of a temporary folder that rest for a week.
    TempFiles,
    BrowserCache,
    AppCache,
    /// Downloads that package managers keep.
    PackageCache,
    /// What build tools make out of a project beside it.
    BuildOutput,
    CrashDumps,
    /// Downloads that broke off a week ago or earlier.
    PartialDownloads,
    /// Packages installed for a project whose list of them is there.
    Dependencies,
    GameEngineCache,
    AiModels,
    /// Installers and disk images that lie in the downloads for a month.
    OldInstallers,
    PreviousWindows,
    Hibernation,
    RecycleBin,
    UpdateDownloads,
    VirtualDisks,
    DeviceBackups,
}

impl CleanupRule {
    /// Every rule, in the order in which groups are listed: by level.
    pub const ALL: &[Self] = &[
        Self::TempFiles,
        Self::BrowserCache,
        Self::AppCache,
        Self::PackageCache,
        Self::BuildOutput,
        Self::CrashDumps,
        Self::PartialDownloads,
        Self::Dependencies,
        Self::GameEngineCache,
        Self::AiModels,
        Self::OldInstallers,
        Self::PreviousWindows,
        Self::Hibernation,
        Self::RecycleBin,
        Self::UpdateDownloads,
        Self::VirtualDisks,
        Self::DeviceBackups,
    ];

    pub fn level(self) -> CleanupLevel {
        match self {
            Self::TempFiles
            | Self::BrowserCache
            | Self::AppCache
            | Self::PackageCache
            | Self::BuildOutput
            | Self::CrashDumps
            | Self::PartialDownloads => CleanupLevel::Safe,
            Self::Dependencies | Self::GameEngineCache | Self::AiModels | Self::OldInstallers => {
                CleanupLevel::Review
            }
            Self::PreviousWindows
            | Self::Hibernation
            | Self::RecycleBin
            | Self::UpdateDownloads
            | Self::VirtualDisks
            | Self::DeviceBackups => CleanupLevel::Manual,
        }
    }

    /// Days without a change before the rule applies.
    pub(super) fn rest_days(self) -> Option<u32> {
        match self {
            Self::TempFiles | Self::PartialDownloads => Some(7),
            Self::OldInstallers => Some(30),
            _ => None,
        }
    }
}

bitflags! {
    /// What a folder has in it, as far as that says something about its other entries.
    #[derive(Clone, Copy, PartialEq, Eq, Debug)]
    pub(super) struct Signs: u32 {
        const NODE_PACKAGE = 1;
        const NODE_LOCK = 1 << 1;
        const CARGO = 1 << 2;
        const MAVEN = 1 << 3;
        const SBT = 1 << 4;
        const GRADLE = 1 << 5;
        const FLUTTER = 1 << 6;
        const DOTNET = 1 << 7;
        const SWIFT = 1 << 8;
        const XCODE = 1 << 9;
        const PYTHON_SOURCE = 1 << 10;
        const PYTHON_PACKAGES = 1 << 11;
        const TOX = 1 << 12;
        const UNITY_ASSETS = 1 << 13;
        const UNITY_SETTINGS = 1 << 14;
        const UNREAL = 1 << 15;
        const GODOT = 1 << 16;
        /// Data of a program built on Chromium.
        const CHROMIUM = 1 << 17;
        const CMAKE_CACHE = 1 << 18;
        const CMAKE_LISTS = 1 << 19;
        const PYTHON_ENVIRONMENT = 1 << 20;
        const CONDA_ENVIRONMENT = 1 << 21;
        /// A program that was installed or unpacked here.
        const PROGRAM = 1 << 22;
        /// Everything inside belongs together, whatever project files are in it.
        const INSTALLED = Self::PYTHON_ENVIRONMENT.bits()
            | Self::CONDA_ENVIRONMENT.bits()
            | Self::PROGRAM.bits();
    }
}

impl Signs {
    /// What an entry of this name says about the folder it is in. Tools look for these names
    /// letter by letter, so case matters.
    pub(super) fn of(name: &str, is_dir: bool) -> Self {
        if is_dir {
            return match name {
                "Local Storage" => Self::CHROMIUM,
                "Assets" => Self::UNITY_ASSETS,
                "ProjectSettings" => Self::UNITY_SETTINGS,
                "conda-meta" => Self::CONDA_ENVIRONMENT,
                _ if name.ends_with(".xcodeproj") || name.ends_with(".xcworkspace") => Self::XCODE,
                _ => Self::empty(),
            };
        }
        match name {
            "package.json" => Self::NODE_PACKAGE,
            "package-lock.json"
            | "npm-shrinkwrap.json"
            | "yarn.lock"
            | "pnpm-lock.yaml"
            | "bun.lock"
            | "bun.lockb" => Self::NODE_LOCK,
            "Cargo.toml" => Self::CARGO,
            "pom.xml" => Self::MAVEN,
            "build.sbt" => Self::SBT,
            "build.gradle" | "build.gradle.kts" | "settings.gradle" | "settings.gradle.kts" => {
                Self::GRADLE
            }
            "pubspec.yaml" => Self::FLUTTER,
            "Package.swift" => Self::SWIFT,
            "requirements.txt" | "pyproject.toml" | "Pipfile" | "setup.py" | "setup.cfg"
            | "environment.yml" | "environment.yaml" => Self::PYTHON_PACKAGES,
            "tox.ini" => Self::TOX,
            "project.godot" => Self::GODOT,
            "CMakeCache.txt" => Self::CMAKE_CACHE,
            "CMakeLists.txt" => Self::CMAKE_LISTS,
            "pyvenv.cfg" => Self::PYTHON_ENVIRONMENT,
            // Every program that brings its own Chromium has these two.
            "resources.pak" | "icudtl.dat" => Self::PROGRAM,
            "python.exe" | "unins000.exe" => Self::PROGRAM,
            _ if name.eq_ignore_ascii_case("uninstall.exe") => Self::PROGRAM,
            _ => match name.rsplit_once('.') {
                Some((_, "csproj" | "fsproj" | "vbproj")) => Self::DOTNET,
                Some((_, "uproject")) => Self::UNREAL,
                Some((_, "py")) => Self::PYTHON_SOURCE,
                _ => Self::empty(),
            },
        }
    }
}

const NODE: &[Signs] = &[Signs::NODE_PACKAGE];
const PYTHON: &[Signs] = &[Signs::PYTHON_SOURCE, Signs::PYTHON_PACKAGES];
const UNITY: &[Signs] = &[Signs::UNITY_ASSETS.union(Signs::UNITY_SETTINGS)];

/// Folders that tools make beside a project, and the signs one set of which must be there.
/// `dist`, `out` and `bin` are missing on purpose: people use these names themselves.
const OUTPUT: &[(&str, &[Signs], CleanupRule)] = {
    use CleanupRule::{BuildOutput, GameEngineCache};
    &[
        (
            "target",
            &[Signs::CARGO, Signs::MAVEN, Signs::SBT],
            BuildOutput,
        ),
        ("build", &[Signs::GRADLE, Signs::FLUTTER], BuildOutput),
        (".gradle", &[Signs::GRADLE], BuildOutput),
        (".cxx", &[Signs::GRADLE], BuildOutput),
        (".dart_tool", &[Signs::FLUTTER], BuildOutput),
        ("obj", &[Signs::DOTNET], BuildOutput),
        (".build", &[Signs::SWIFT], BuildOutput),
        ("DerivedData", &[Signs::XCODE], BuildOutput),
        (".next", NODE, BuildOutput),
        (".nuxt", NODE, BuildOutput),
        (".svelte-kit", NODE, BuildOutput),
        (".angular", NODE, BuildOutput),
        (".turbo", NODE, BuildOutput),
        (".parcel-cache", NODE, BuildOutput),
        ("__pycache__", PYTHON, BuildOutput),
        (".mypy_cache", PYTHON, BuildOutput),
        (".pytest_cache", PYTHON, BuildOutput),
        (".ruff_cache", PYTHON, BuildOutput),
        (".tox", &[Signs::TOX], BuildOutput),
        ("Library", UNITY, GameEngineCache),
        ("Intermediate", &[Signs::UNREAL], GameEngineCache),
        ("DerivedDataCache", &[Signs::UNREAL], GameEngineCache),
        (".godot", &[Signs::GODOT], GameEngineCache),
    ]
};

/// The rule for a folder that a tool made beside a project with these signs.
pub(super) fn output_beside(name: &str, signs: Signs) -> Option<CleanupRule> {
    OUTPUT
        .iter()
        .find(|(folder, ..)| *folder == name)
        .filter(|(_, needed, _)| needed.iter().any(|set| signs.contains(*set)))
        .map(|&(.., rule)| rule)
}

/// Whether a folder of this name may be where CMake builds. What is inside decides.
pub(super) fn may_be_cmake_output(name: &str) -> bool {
    name == "build" || name.starts_with("cmake-build-")
}

/// Caches in the profile of a program that is built on Chromium.
pub(super) fn is_chromium_cache(name: &str) -> bool {
    matches!(
        name,
        "Cache"
            | "Code Cache"
            | "GPUCache"
            | "DawnCache"
            | "DawnGraphiteCache"
            | "DawnWebGPUCache"
            | "CachedData"
            | "CachedExtensionVSIXs"
    )
}

/// Folders that tell a browser from another program built on the same engine.
pub(super) fn is_browser(folder: &str) -> bool {
    const NAMES: &[&str] = &[
        "Chrome",
        "Chromium",
        "google-chrome",
        "Edge",
        "Microsoft Edge",
        "microsoft-edge",
        "BraveSoftware",
        "Vivaldi",
        "Opera Software",
        "com.operasoftware.Opera",
        "YandexBrowser",
        "Arc",
        "Thorium",
    ];
    NAMES.iter().any(|name| name.eq_ignore_ascii_case(folder))
}

/// The rule for a file that lies in the downloads, by its extension.
pub(super) fn download_rule(name: &str) -> Option<CleanupRule> {
    const PARTIAL: &[&str] = &["crdownload", "part", "partial", "opdownload"];
    const INSTALLERS: &[&str] = &[
        "exe",
        "msi",
        "msix",
        "msixbundle",
        "appx",
        "appxbundle",
        "dmg",
        "pkg",
        "iso",
        "deb",
        "rpm",
    ];
    let (_, extension) = name.rsplit_once('.')?;
    let is_one_of = |list: &[&str]| list.iter().any(|item| item.eq_ignore_ascii_case(extension));
    if is_one_of(PARTIAL) {
        Some(CleanupRule::PartialDownloads)
    } else {
        is_one_of(INSTALLERS).then_some(CleanupRule::OldInstallers)
    }
}
