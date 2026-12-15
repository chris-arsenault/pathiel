//! Inline drawings in authored Markdown, as publication checks them.
//!
//! A fenced `svg` block holds one `<svg>` element. The browser keeps only the elements the shared
//! vocabulary lists and drops everything else, so publication reports what would be dropped
//! before a learner sees a drawing with parts missing.

use crate::markdown_blocks::Problem;
use serde::Deserialize;

/// What a drawing may hold and how large it may be.
#[derive(Debug, Deserialize)]
pub struct DrawingRule {
    max_bytes: usize,
    elements: Vec<String>,
}

impl DrawingRule {
    pub fn max_bytes(&self) -> usize {
        self.max_bytes
    }
}

fn is_one_svg(content: &str) -> bool {
    let after = content.strip_prefix("<svg").and_then(|r| r.chars().next());
    after.is_some_and(|c| c.is_whitespace() || c == '>') && content.ends_with("</svg>")
}

/// The names of the elements opened on one line. Comments can span lines.
fn elements_on<'a>(line: &'a str, in_comment: &mut bool) -> Vec<&'a str> {
    let mut names = Vec::new();
    let mut rest = line;
    loop {
        if *in_comment {
            let Some(end) = rest.find("-->") else {
                return names;
            };
            rest = &rest[end + 3..];
            *in_comment = false;
        }
        let Some(at) = rest.find('<') else {
            return names;
        };
        rest = &rest[at + 1..];
        if let Some(comment) = rest.strip_prefix("!--") {
            *in_comment = true;
            rest = comment;
            continue;
        }
        let len = rest
            .bytes()
            .take_while(|b| b.is_ascii_alphanumeric() || matches!(b, b':' | b'-' | b'_'))
            .count();
        if len > 0 {
            names.push(&rest[..len]);
        }
        rest = &rest[len..];
    }
}

/// What to do instead of using an element a drawing cannot hold.
fn instead_of(element: &str) -> &'static str {
    match element {
        "style" => "Set fill, stroke and font on the elements themselves.",
        "script" => "A drawing does not run code. Use a widget for interaction.",
        "foreignobject" => "Write labels with <text>.",
        "use" => "Repeat the shape where it is needed.",
        "a" => "Link from the caption or from the text around the drawing.",
        "animate" | "animatemotion" | "animatetransform" | "set" => {
            "A drawing does not move. Use a widget for animation."
        }
        _ => {
            "Draw with shapes, paths, text, images, gradients, markers, clipping, masks and filters."
        }
    }
}

/// Check the content of one `svg` fence. `fence_line` is the line the fence opens on.
pub(crate) fn check(rule: &DrawingRule, fence_line: usize, lines: &[&str]) -> Vec<Problem> {
    let content = lines.join("\n");
    let content = content.trim();
    if !is_one_svg(content) {
        return vec![Problem {
            line: fence_line,
            code: "drawing_malformed",
            message: "An svg block holds one drawing and nothing else. Start it with <svg and end it with </svg>.".into(),
        }];
    }
    let mut problems = Vec::new();
    if content.len() > rule.max_bytes {
        problems.push(Problem {
            line: fence_line,
            code: "drawing_too_large",
            message: format!(
                "This drawing is {} bytes and a drawing can be at most {}. Simplify it, or upload it with create_upload and show it with ![description](address).",
                content.len(),
                rule.max_bytes
            ),
        });
    }
    let mut reported: Vec<String> = Vec::new();
    let mut in_comment = false;
    for (offset, line) in lines.iter().enumerate() {
        for name in elements_on(line, &mut in_comment) {
            let name = name.to_ascii_lowercase();
            if rule.elements.contains(&name) || reported.contains(&name) {
                continue;
            }
            problems.push(Problem {
                line: fence_line + 1 + offset,
                code: "drawing_element",
                message: format!(
                    "A drawing cannot hold <{name}>, so the page would drop it. {}",
                    instead_of(&name)
                ),
            });
            reported.push(name);
        }
    }
    problems
}
