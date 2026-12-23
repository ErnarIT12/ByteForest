//! Suggestions for cleanup: caches, leftovers and output that can be made again.
//!
//! Nothing here touches the disk or decides anything; it only reads the tree. A folder is
//! suggested because it is a known place ([`places`]) or because its surroundings prove what
//! it is ([`rules`]), never for its name alone.

mod places;
mod rules;

use crate::flags::NodeFlags;
use crate::tree::{NodeId, Tree};
use places::{Position, Spot, Zone};
use rules::Signs;
pub use rules::{CleanupLevel, CleanupRule};

const TICKS_PER_DAY: i64 = 864_000_000_000;
/// Ticks between the starts of the Windows and the Unix time, 1601 and 1970.
const UNIX_EPOCH: i64 = 116_444_736_000_000_000;

/// How to look for suggestions.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SuggestOptions {
    /// The time that ages count up to, as a Windows FILETIME. It is when the tree was read:
    /// nobody knows what has changed since.
    pub as_of: i64,
    /// Items that take less space are left out.
    pub min_bytes: u64,
}

impl SuggestOptions {
    /// Options for a tree that was read at `unix_ms`, in milliseconds since 1970.
    pub fn at_unix_ms(unix_ms: i64, min_bytes: u64) -> Self {
        Self {
            as_of: unix_ms.saturating_mul(10_000).saturating_add(UNIX_EPOCH),
            min_bytes,
        }
    }
}

/// One file or folder that could go.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Suggestion {
    pub id: NodeId,
    /// Space it takes on the disk.
    pub bytes: u64,
    /// The latest known change of anything in it, as a FILETIME; 0 when no date is known.
    pub newest: i64,
}

/// Everything that one rule found, the largest first.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SuggestionGroup {
    pub rule: CleanupRule,
    /// Space all items take together.
    pub bytes: u64,
    pub items: Vec<Suggestion>,
}

/// A folder still to be looked at.
struct Folder {
    id: NodeId,
    at: Position,
    /// A folder above holds a `package.json` with its lock file.
    locked: bool,
}

impl Tree {
    /// What could be cleaned up, in groups in the order of [`CleanupRule::ALL`]. No item lies
    /// inside another one, so the sizes add up. Links, the root and entries that are not on
    /// the disk are never among them.
    pub fn cleanup_suggestions(&self, options: &SuggestOptions) -> Vec<SuggestionGroup> {
        let mut found: Vec<(CleanupRule, Suggestion)> = Vec::new();
        // Explicit stack: trees can be very deep.
        let mut folders = vec![Folder {
            id: self.root(),
            at: Position::of_root(self.name(self.root())),
            locked: false,
        }];
        while let Some(mut folder) = folders.pop() {
            let signs = match folder.at.zone {
                Zone::Closed => Signs::empty(),
                Zone::Open | Zone::Data => self.signs_in(folder.id),
            };
            // A stray uninstaller at the top of a disk or in the downloads says nothing.
            if folder.at.place.is_none() && signs.intersects(Signs::INSTALLED) {
                folder.at.zone = Zone::Closed;
            }
            folder.locked |= signs.contains(Signs::NODE_PACKAGE | Signs::NODE_LOCK);
            for id in self.children_ids(folder.id) {
                let gone = NodeFlags::SYNTHETIC | NodeFlags::REMOVED | NodeFlags::REPARSE;
                if self.flags(id).intersects(gone) {
                    continue;
                }
                let at = folder.at.enter(self.name(id));
                if let Some(rule) = self.rule_for(id, at, &folder, signs) {
                    // What does not qualify, such as a fresh temporary folder, is not searched
                    // either: other rules would take it apart.
                    let item = self.suggestion(id, rule, options);
                    found.extend(item.map(|item| (rule, item)));
                } else if self.flags(id).contains(NodeFlags::DIR) && !at.is_dead_end() {
                    folders.push(Folder {
                        id,
                        at,
                        locked: folder.locked,
                    });
                }
            }
        }
        grouped(found)
    }

    /// The rule that `id` at the position `at` falls under, by itself or by its neighbours.
    fn rule_for(
        &self,
        id: NodeId,
        at: Position,
        folder: &Folder,
        signs: Signs,
    ) -> Option<CleanupRule> {
        let name = self.name(id);
        let is_dir = self.flags(id).contains(NodeFlags::DIR);
        match at.spot() {
            Some(Spot::Take(rule)) => return Some(rule),
            Some(Spot::Download) if !is_dir => return rules::download_rule(name),
            _ => {}
        }
        if !is_dir || folder.at.zone == Zone::Closed {
            return None;
        }
        if signs.contains(Signs::CHROMIUM) && rules::is_chromium_cache(name) {
            return Some(if self.belongs_to_a_browser(folder.id) {
                CleanupRule::BrowserCache
            } else {
                CleanupRule::AppCache
            });
        }
        // In the folder of a user, `.gradle` and `Library` hold much more than one project.
        if folder.at.zone != Zone::Open || at.zone == Zone::Data {
            return None;
        }
        let is_dependencies = match name {
            "node_modules" => signs.contains(Signs::NODE_PACKAGE) && folder.locked,
            ".venv" | "venv" | "env" => {
                signs.contains(Signs::PYTHON_PACKAGES)
                    && self.signs_in(id).contains(Signs::PYTHON_ENVIRONMENT)
            }
            _ => false,
        };
        if is_dependencies {
            return Some(CleanupRule::Dependencies);
        }
        rules::output_beside(name, signs).or_else(|| {
            let is_cmake_output = rules::may_be_cmake_output(name) && {
                let inside = self.signs_in(id);
                // With the sources in it as well, it is a project that is built in place.
                inside.contains(Signs::CMAKE_CACHE) && !inside.contains(Signs::CMAKE_LISTS)
            };
            is_cmake_output.then_some(CleanupRule::BuildOutput)
        })
    }

    /// `id` as an item of `rule`, unless something speaks against it.
    fn suggestion(
        &self,
        id: NodeId,
        rule: CleanupRule,
        options: &SuggestOptions,
    ) -> Option<Suggestion> {
        // The system does not let go of its own files, a file with another name stays on the
        // disk under that one, and what the scan did not see or what is only in a cloud is for
        // the user to judge. For what cannot be moved anyway none of this matters.
        let kept =
            NodeFlags::SYSTEM | NodeFlags::HARDLINK | NodeFlags::INCOMPLETE | NodeFlags::CLOUD;
        if rule.level() != CleanupLevel::Manual && self.flags(id).intersects(kept) {
            return None;
        }
        let bytes = self.total(id).alloc;
        if bytes < options.min_bytes {
            return None;
        }
        let (newest, all_known) = self.latest_change(id);
        if let Some(days) = rule.rest_days() {
            let latest = options.as_of.saturating_sub(days * TICKS_PER_DAY);
            if !all_known || newest > latest {
                return None;
            }
        }
        Some(Suggestion { id, bytes, newest })
    }

    fn signs_in(&self, folder: NodeId) -> Signs {
        self.children_ids(folder)
            .map(|id| Signs::of(self.name(id), self.flags(id).contains(NodeFlags::DIR)))
            .fold(Signs::empty(), Signs::union)
    }

    fn belongs_to_a_browser(&self, profile: NodeId) -> bool {
        std::iter::successors(Some(profile), |&id| self.parent(id)).any(|id| {
            if self.parent(id).is_some() {
                return rules::is_browser(self.name(id));
            }
            // The name of the root is a whole path.
            self.name(id).split(['/', '\\']).any(rules::is_browser)
        })
    }

    /// The latest change in the subtree of `id`, 0 when no date is known, and whether every
    /// date in it is known. Folders count too: they change when something is put into them,
    /// even if that keeps an old date.
    fn latest_change(&self, id: NodeId) -> (i64, bool) {
        let mut newest = 0;
        let mut all_known = true;
        let mut stack = vec![id];
        while let Some(id) = stack.pop() {
            let changed = self.mtime(id);
            newest = newest.max(changed);
            all_known &= changed > 0;
            stack.extend(self.children_ids(id));
        }
        (newest, all_known)
    }
}

/// Sorts what was found into groups.
fn grouped(mut found: Vec<(CleanupRule, Suggestion)>) -> Vec<SuggestionGroup> {
    found.sort_unstable_by_key(|(_, item)| (std::cmp::Reverse(item.bytes), item.id.0));
    CleanupRule::ALL
        .iter()
        .filter_map(|&rule| {
            let items: Vec<Suggestion> = found
                .iter()
                .filter(|(of, _)| *of == rule)
                .map(|(_, item)| *item)
                .collect();
            let bytes = items
                .iter()
                .fold(0u64, |sum, item| sum.saturating_add(item.bytes));
            (!items.is_empty()).then_some(SuggestionGroup { rule, bytes, items })
        })
        .collect()
}
