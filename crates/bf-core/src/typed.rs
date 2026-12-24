//! Comparing what somebody typed with the names on a disk.

use std::borrow::Cow;

use icu_normalizer::ComposingNormalizerBorrowed;

/// `text` with every letter and its marks as one character, as far as there is one.
///
/// Keyboards type "й" as one character, but a Mac stores many names with the marks apart: "и"
/// and then a breve. Both look the same, and there they lead to the same file.
pub(crate) fn composed(text: &str) -> Cow<'_, str> {
    if text.is_ascii() {
        return Cow::Borrowed(text);
    }
    ComposingNormalizerBorrowed::new_nfc().normalize(text)
}

/// A part of a name as it was typed into a search. Upper and lower case do not matter, and
/// neither do spaces around it.
pub(crate) struct Typed {
    lower: String,
}

impl Typed {
    pub(crate) fn new(text: &str) -> Self {
        Self {
            lower: composed(text.trim()).to_lowercase(),
        }
    }

    /// Whether `name` has it somewhere. Every name does if nothing was typed.
    pub(crate) fn is_in(&self, name: &str) -> bool {
        let typed = self.lower.as_bytes();
        if typed.is_ascii() {
            // Such bytes never occur inside of another character.
            return typed.is_empty()
                || name
                    .as_bytes()
                    .windows(typed.len())
                    .any(|part| part.eq_ignore_ascii_case(typed));
        }
        !name.is_ascii() && composed(name).to_lowercase().contains(&self.lower)
    }

    /// Whether every name that has this also has `other`.
    pub(crate) fn implies(&self, other: &Self) -> bool {
        self.lower.contains(&other.lower)
    }
}
