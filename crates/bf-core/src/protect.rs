//! Places that must stay where they are: the operating system, installed programs, user
//! profiles and the folders programs keep their data in.
//!
//! The rules are plain path comparisons, so they work the same on every platform and need no
//! disk access. The caller supplies the real locations of the machine it runs on.

use serde::Serialize;

/// Why an item must not be moved to the trash.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Protection {
    /// Part of the operating system.
    System,
    /// A folder installed programs live in.
    Programs,
    /// A user profile, or the folder all profiles live in.
    Profile,
    /// A folder programs keep their data and settings in.
    AppData,
}

/// How paths are written and compared.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PathStyle {
    /// `\` or `/` between names, case ignored, an optional `\\?\` prefix.
    Windows,
    /// `/` between names, case ignored, the data volume shown inside `/System/Volumes/Data`.
    Mac,
    /// `/` between names, case matters.
    Unix,
}

/// How far a protected place reaches. Its ancestors are always covered, because removing one
/// would take the place with it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Reach {
    Itself,
    DirectChildren,
    Everything,
}

#[derive(Debug)]
struct Place {
    parts: Vec<String>,
    reach: Reach,
    why: Protection,
}

/// An exception inside a place that is protected with everything in it.
#[derive(Debug)]
struct Opening {
    parts: Vec<String>,
    itself: bool,
}

/// The protected places of one machine.
#[derive(Debug)]
pub struct ProtectedPlaces {
    style: PathStyle,
    places: Vec<Place>,
    openings: Vec<Opening>,
}

impl ProtectedPlaces {
    pub fn new(style: PathStyle) -> Self {
        Self {
            style,
            places: Vec::new(),
            openings: Vec::new(),
        }
    }

    /// Protects the folder itself; what is inside may still go.
    #[must_use]
    pub fn keep(self, path: &str, why: Protection) -> Self {
        self.place(path, Reach::Itself, why)
    }

    /// Protects the folder and every entry directly inside it.
    #[must_use]
    pub fn keep_children(self, path: &str, why: Protection) -> Self {
        self.place(path, Reach::DirectChildren, why)
    }

    /// Protects the folder with everything in it, except what `allow_*` opens.
    #[must_use]
    pub fn keep_tree(self, path: &str, why: Protection) -> Self {
        self.place(path, Reach::Everything, why)
    }

    /// Lets the contents of a folder go although it lies in a protected tree. The folder
    /// itself stays protected.
    #[must_use]
    pub fn allow_inside(self, path: &str) -> Self {
        self.opening(path, false)
    }

    /// Lets one file go although it lies in a protected tree.
    #[must_use]
    pub fn allow_file(self, path: &str) -> Self {
        self.opening(path, true)
    }

    /// Why the item at the absolute `path` must stay, or `None` when it may be moved.
    pub fn check(&self, path: &str) -> Option<Protection> {
        let parts = self.split(path);
        self.places
            .iter()
            .find(|place| {
                if place.parts.starts_with(&parts) {
                    return true;
                }
                let Some(below) = parts
                    .strip_prefix(place.parts.as_slice())
                    .map(<[String]>::len)
                else {
                    return false;
                };
                match place.reach {
                    Reach::Itself => false,
                    Reach::DirectChildren => below == 1,
                    Reach::Everything => !self.openings.iter().any(|open| open.admits(&parts)),
                }
            })
            .map(|place| place.why)
    }

    fn place(mut self, path: &str, reach: Reach, why: Protection) -> Self {
        let parts = self.split(path);
        // An empty path would be an ancestor of everything.
        if !parts.is_empty() {
            self.places.push(Place { parts, reach, why });
        }
        self
    }

    fn opening(mut self, path: &str, itself: bool) -> Self {
        let parts = self.split(path);
        if !parts.is_empty() {
            self.openings.push(Opening { parts, itself });
        }
        self
    }

    /// The names along `path`, folded so that equal places compare equal.
    fn split(&self, path: &str) -> Vec<String> {
        let windows = self.style == PathStyle::Windows;
        let path = if windows {
            path.strip_prefix(r"\\?\").unwrap_or(path)
        } else {
            path
        };
        let mut parts: Vec<String> = path
            .split(|c| c == '/' || (windows && c == '\\'))
            .filter(|part| !part.is_empty())
            .map(|part| match self.style {
                PathStyle::Unix => part.to_owned(),
                PathStyle::Windows | PathStyle::Mac => part.to_lowercase(),
            })
            .collect();
        // macOS joins its read-only system volume and the data volume into one tree; the data
        // volume is reachable a second time under this path.
        if self.style == PathStyle::Mac
            && parts.len() >= 3
            && parts[..3] == ["system", "volumes", "data"]
        {
            parts.drain(..3);
        }
        parts
    }
}

impl Opening {
    fn admits(&self, parts: &[String]) -> bool {
        if self.itself {
            parts == self.parts
        } else {
            parts.len() > self.parts.len() && parts.starts_with(&self.parts)
        }
    }
}
