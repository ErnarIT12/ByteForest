//! Finding nodes by the names that lead to them, e.g. again in a newer scan of a location.

use std::collections::HashMap;

use crate::tree::{NodeId, Tree};

/// How often a wanted name occurs in its folder.
#[derive(Clone, Copy)]
enum Match {
    None,
    One(NodeId),
    Many,
}

impl Tree {
    /// The node at each of `paths`, which list the names from a child of the root down; an
    /// empty list is the root itself. Names must match exactly. One that siblings share leads
    /// nowhere: it does not tell which of them is meant.
    ///
    /// Every folder on the way is read once, however many paths lead through it.
    pub fn find_paths(&self, paths: &[Vec<&str>]) -> Vec<Option<NodeId>> {
        let mut found = vec![Some(self.root()); paths.len()];
        let depth = paths.iter().map(Vec::len).max().unwrap_or(0);
        for level in 0..depth {
            // The names to look for in every folder that some path has reached.
            let mut wanted: HashMap<NodeId, HashMap<&str, Match>> = HashMap::new();
            for (at, path) in found.iter().zip(paths) {
                if let (Some(folder), Some(name)) = (at, path.get(level)) {
                    wanted.entry(*folder).or_default().insert(name, Match::None);
                }
            }
            if wanted.is_empty() {
                break;
            }
            for (&folder, names) in &mut wanted {
                for child in self.children_ids(folder) {
                    if let Some(found) = names.get_mut(self.name(child)) {
                        *found = match found {
                            Match::None => Match::One(child),
                            Match::One(_) | Match::Many => Match::Many,
                        };
                    }
                }
            }
            for (at, path) in found.iter_mut().zip(paths) {
                if let (Some(folder), Some(name)) = (*at, path.get(level)) {
                    *at = match wanted[&folder][name] {
                        Match::One(id) => Some(id),
                        Match::None | Match::Many => None,
                    };
                }
            }
        }
        found
    }
}
