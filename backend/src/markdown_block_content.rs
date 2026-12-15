//! What a block's own text must hold, for the blocks whose text the page reads.
//!
//! An annotated equation pairs term n of its formula with item n of the list under it, and a tree
//! of parts takes its roots from the concepts it links to. The vocabulary cannot say either, so
//! publication reads the text of those two blocks here.

use crate::markdown_blocks::Problem;

/// The most terms an annotated equation gives a colour of their own.
const MAX_TERMS: usize = 6;

pub(crate) enum Content {
    /// `:::annotate`: each term the formula marks, with its line, and the items of the list.
    Annotation {
        terms: Vec<(usize, String)>,
        items: usize,
    },
    /// `:::tree[parts]`: whether the text links to a library item.
    ConceptTree { linked: bool },
}

/// The numbers given to `\term{n}{...}` on one line, as written.
fn term_marks(line: &str) -> impl Iterator<Item = &str> {
    line.split("\\term{")
        .skip(1)
        .map(|rest| rest.split('}').next().unwrap_or_default().trim())
}

/// Whether a line starts an item of a list written directly in the block.
fn starts_list_item(line: &str) -> bool {
    let text = line.trim_start();
    if line.len() - text.len() > 1 {
        return false;
    }
    let after_number = text.trim_start_matches(|c: char| c.is_ascii_digit());
    let numbered = after_number.len() < text.len()
        && (after_number.starts_with(". ") || after_number.starts_with(") "));
    numbered || ["- ", "* ", "+ "].iter().any(|mark| text.starts_with(mark))
}

fn problem(line: usize, code: &'static str, message: String) -> Problem {
    Problem {
        line,
        code,
        message,
    }
}

/// What is wrong with one term mark, if anything.
fn term_fault(mark: &str, items: usize) -> Option<String> {
    match mark.parse::<usize>() {
        Ok(n) if (1..=MAX_TERMS).contains(&n) && n <= items => None,
        Ok(n) if (1..=MAX_TERMS).contains(&n) => Some(format!(
            "Term {n} has no explanation: the list under the formula has {items} item(s). Add item {n}, or renumber the term."
        )),
        _ => Some(format!(
            "'\\term{{{mark}}}' is not a term number. Number the terms from 1 to {MAX_TERMS}; term n is explained by item n of the list under the formula."
        )),
    }
}

fn annotation_problems(opener: usize, terms: &[(usize, String)], items: usize) -> Vec<Problem> {
    if terms.is_empty() {
        return vec![problem(
            opener,
            "annotation_term",
            "':::annotate' needs a formula that marks its terms. Write \\term{1}{...} around the first term and explain it in the first item of a list under the formula.".into(),
        )];
    }
    let mut reported: Vec<&str> = Vec::new();
    let mut problems = Vec::new();
    for (line, mark) in terms {
        if reported.contains(&mark.as_str()) {
            continue;
        }
        reported.push(mark);
        if let Some(message) = term_fault(mark, items) {
            problems.push(problem(*line, "annotation_term", message));
        }
    }
    problems
}

impl Content {
    /// The check a block needs, if its text is read.
    pub(crate) fn of(name: &str, flags: &[String]) -> Option<Self> {
        match name {
            "annotate" => Some(Self::Annotation {
                terms: Vec::new(),
                items: 0,
            }),
            "tree" if flags.iter().any(|flag| flag == "parts") => {
                Some(Self::ConceptTree { linked: false })
            }
            _ => None,
        }
    }

    /// Read one line of the block's own text, outside code fences and nested blocks.
    pub(crate) fn line(&mut self, number: usize, line: &str) {
        match self {
            Self::Annotation { terms, items } => {
                terms.extend(term_marks(line).map(|mark| (number, mark.to_owned())));
                *items += usize::from(starts_list_item(line));
            }
            Self::ConceptTree { linked } => *linked |= line.contains("](pathiel:"),
        }
    }

    /// What the author must fix. `opener` is the line the block opens on.
    pub(crate) fn problems(&self, opener: usize) -> Vec<Problem> {
        match self {
            Self::Annotation { terms, items } => annotation_problems(opener, terms, *items),
            Self::ConceptTree { linked: true } => Vec::new(),
            Self::ConceptTree { linked: false } => vec![problem(
                opener,
                "tree_without_concept",
                "':::tree[parts]' shows the parts of the concepts it links to. Link one, such as [Title](pathiel:<concept-id>), or drop [parts] and write the tree as a nested list.".into(),
            )],
        }
    }
}
