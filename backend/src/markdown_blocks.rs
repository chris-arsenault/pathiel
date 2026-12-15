//! Block structure of authored Markdown, as publication checks it.
//!
//! `:::name[flags] Title` opens a block and `:::` closes the innermost open one, so blocks nest.
//! Fenced code is opaque. The browser reads the same grammar leniently in
//! `frontend/src/markdownBlocks.ts`. Both are held to the cases in
//! `frontend/src/markdownBlocks.fixtures.json`, and both take block names and their rules from
//! `frontend/src/markdownBlocks.spec.json`.

use crate::domain::fence_marker;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::LazyLock};

const VOCABULARY: &str = include_str!("../../frontend/src/markdownBlocks.spec.json");

/// What one block name allows.
#[derive(Debug, Default, Deserialize)]
pub struct Rule {
    /// Flags the opener may carry in brackets.
    #[serde(default)]
    flags: Vec<String>,
    /// The block this one must sit directly inside.
    #[serde(default)]
    parent: Option<String>,
    /// When set, the block holds only these blocks and no text of its own.
    #[serde(default)]
    children: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct Vocabulary {
    blocks: BTreeMap<String, Rule>,
}

static RULES: LazyLock<Vocabulary> = LazyLock::new(|| {
    serde_json::from_str(VOCABULARY).unwrap_or_else(|e| panic!("block vocabulary: {e}"))
});

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Node {
    Prose(String),
    Block(Block),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Block {
    pub name: String,
    pub flags: Vec<String>,
    pub title: String,
    /// The 1-based line of the opener.
    pub line: usize,
    pub children: Vec<Node>,
}

/// One thing an author must fix, with the line it is on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Problem {
    pub line: usize,
    pub code: &'static str,
    pub message: String,
}

impl Problem {
    pub fn to_json(&self) -> Value {
        json!({"line": self.line, "code": self.code, "message": self.message})
    }
}

pub struct Parsed {
    pub nodes: Vec<Node>,
    pub problems: Vec<Problem>,
}

struct Opener<'a> {
    name: &'a str,
    flags: Vec<String>,
    title: &'a str,
}

enum Line<'a> {
    Opener(Opener<'a>),
    Closer,
    Malformed,
    Text,
}

fn name_len(rest: &str) -> usize {
    rest.bytes()
        .enumerate()
        .take_while(|(i, b)| {
            b.is_ascii_lowercase() || (*i > 0 && (b.is_ascii_digit() || *b == b'-'))
        })
        .count()
}

fn split_flags(inner: &str) -> Vec<String> {
    inner
        .split(|c: char| c.is_whitespace() || c == ',')
        .filter(|flag| !flag.is_empty())
        .map(str::to_owned)
        .collect()
}

/// `name[flag,flag] Title`, after the colons.
fn parse_opener(rest: &str) -> Option<Opener<'_>> {
    let (name, tail) = rest.split_at(name_len(rest));
    if name.is_empty() {
        return None;
    }
    if let Some(inner) = tail.strip_prefix('[') {
        let end = inner.find(']')?;
        return Some(Opener {
            name,
            flags: split_flags(&inner[..end]),
            title: inner[end + 1..].trim(),
        });
    }
    (tail.is_empty() || tail.starts_with(char::is_whitespace)).then(|| Opener {
        name,
        flags: Vec::new(),
        title: tail.trim(),
    })
}

fn classify(line: &str) -> Line<'_> {
    let trimmed = line.trim();
    let colons = trimmed.bytes().take_while(|&b| b == b':').count();
    if colons < 3 {
        return Line::Text;
    }
    if colons == trimmed.len() {
        return Line::Closer;
    }
    parse_opener(trimmed[colons..].trim_start()).map_or(Line::Malformed, Line::Opener)
}

fn closes_fence(line: &str, ch: char, count: usize) -> bool {
    let trimmed = line.trim();
    trimmed.len() >= count && trimmed.bytes().all(|b| b == ch as u8)
}

struct Frame<'a> {
    block: Option<Block>,
    children: Vec<Node>,
    buf: Vec<&'a str>,
    /// Text directly inside a block that holds only blocks is reported once.
    text_reported: bool,
}

impl<'a> Frame<'a> {
    fn new(block: Option<Block>) -> Self {
        Self {
            block,
            children: Vec::new(),
            buf: Vec::new(),
            text_reported: false,
        }
    }

    fn flush(&mut self) {
        let content = self.buf.join("\n");
        if !content.trim().is_empty() {
            self.children.push(Node::Prose(content.trim().to_owned()));
        }
        self.buf.clear();
    }
}

struct Parser<'a> {
    rules: &'a Vocabulary,
    stack: Vec<Frame<'a>>,
    problems: Vec<Problem>,
    /// The open code fence: its character, its length and the line it started on.
    fence: Option<(char, usize, usize)>,
}

impl<'a> Parser<'a> {
    fn new(rules: &'a Vocabulary) -> Self {
        Self {
            rules,
            stack: vec![Frame::new(None)],
            problems: Vec::new(),
            fence: None,
        }
    }

    fn top(&mut self) -> &mut Frame<'a> {
        let last = self.stack.len() - 1;
        &mut self.stack[last]
    }

    fn open_name(&self) -> Option<&str> {
        self.stack.last()?.block.as_ref().map(|b| b.name.as_str())
    }

    fn open_rule(&self) -> Option<&'a Rule> {
        self.rules.blocks.get(self.open_name()?)
    }

    fn problem(&mut self, line: usize, code: &'static str, message: String) {
        self.problems.push(Problem {
            line,
            code,
            message,
        });
    }

    fn step(&mut self, number: usize, line: &'a str) {
        if let Some((ch, count, _)) = self.fence {
            self.top().buf.push(line);
            if closes_fence(line, ch, count) {
                self.fence = None;
            }
            return;
        }
        if let Some((ch, count, _)) = fence_marker(line) {
            self.fence = Some((ch, count, number));
            self.text(number, line);
            return;
        }
        match classify(line) {
            Line::Opener(opener) => self.open(number, &opener, line),
            Line::Closer => self.close(number, line),
            Line::Malformed => {
                self.problem(
                    number,
                    "malformed_block",
                    format!(
                        "'{}' opens nothing. Write ':::name Title' with a lowercase block name.",
                        line.trim()
                    ),
                );
                self.top().buf.push(line);
            }
            Line::Text => self.text(number, line),
        }
    }

    /// A line of the open block's own text.
    fn text(&mut self, number: usize, line: &'a str) {
        let holds_only_blocks = self.open_rule().is_some_and(|r| !r.children.is_empty());
        if holds_only_blocks && !line.trim().is_empty() && !self.top().text_reported {
            self.top().text_reported = true;
            let message = self.only_holds();
            self.problem(number, "unexpected_content", message);
        }
        self.top().buf.push(line);
    }

    fn only_holds(&self) -> String {
        let name = self.open_name().unwrap_or_default();
        let allowed = self
            .open_rule()
            .map(|r| names(&r.children))
            .unwrap_or_default();
        format!("':::{name}' holds only {allowed} blocks. Move this into one of them.")
    }

    fn open(&mut self, number: usize, opener: &Opener<'a>, line: &'a str) {
        let Some(rule) = self.rules.blocks.get(opener.name) else {
            let known = self
                .rules
                .blocks
                .keys()
                .cloned()
                .collect::<Vec<_>>()
                .join(", ");
            self.problem(
                number,
                "unknown_block",
                format!("':::{}' is not a block. Use one of: {known}.", opener.name),
            );
            self.top().buf.push(line);
            return;
        };
        self.check_flags(number, opener, rule);
        self.check_placement(number, opener.name, rule);
        self.top().flush();
        self.stack.push(Frame::new(Some(Block {
            name: opener.name.to_owned(),
            flags: opener.flags.clone(),
            title: opener.title.to_owned(),
            line: number,
            children: Vec::new(),
        })));
    }

    fn check_flags(&mut self, number: usize, opener: &Opener<'a>, rule: &Rule) {
        let Some(unknown) = opener.flags.iter().find(|f| !rule.flags.contains(f)) else {
            return;
        };
        let takes = if rule.flags.is_empty() {
            "It takes no flags.".to_owned()
        } else {
            format!("It takes: {}.", rule.flags.join(", "))
        };
        self.problem(
            number,
            "unknown_flag",
            format!("':::{}' does not take [{unknown}]. {takes}", opener.name),
        );
    }

    fn check_placement(&mut self, number: usize, name: &str, rule: &Rule) {
        let inside = self.open_name();
        if let Some(parent) = &rule.parent
            && inside != Some(parent.as_str())
        {
            self.problem(
                number,
                "misplaced_block",
                format!("':::{name}' belongs directly inside ':::{parent}'."),
            );
            return;
        }
        let allowed = self.open_rule().map(|r| &r.children);
        if allowed.is_some_and(|a| !a.is_empty() && !a.iter().any(|c| c == name)) {
            let message = self.only_holds();
            self.problem(number, "unexpected_content", message);
        }
    }

    fn close(&mut self, number: usize, line: &'a str) {
        if self.stack.len() == 1 {
            self.problem(
                number,
                "stray_closer",
                "':::' closes nothing. Remove it, or open a block above it.".into(),
            );
            self.top().buf.push(line);
            return;
        }
        self.pop();
    }

    fn pop(&mut self) {
        let Some(mut frame) = self.stack.pop() else {
            return;
        };
        frame.flush();
        let Some(mut block) = frame.block else {
            return;
        };
        block.children = frame.children;
        self.check_filled(&block);
        self.top().children.push(Node::Block(block));
    }

    /// A block that holds only blocks must hold at least one.
    fn check_filled(&mut self, block: &Block) {
        let Some(rule) = self.rules.blocks.get(&block.name) else {
            return;
        };
        let has_child = block.children.iter().any(|n| matches!(n, Node::Block(_)));
        if !rule.children.is_empty() && !has_child {
            self.problem(
                block.line,
                "empty_block",
                format!(
                    "':::{}' needs at least one {} block inside it.",
                    block.name,
                    names(&rule.children)
                ),
            );
        }
    }

    fn finish(mut self) -> Parsed {
        while self.stack.len() > 1 {
            let (name, line) = self
                .top()
                .block
                .as_ref()
                .map(|b| (b.name.clone(), b.line))
                .unwrap_or_default();
            let fence = self.fence.map_or(String::new(), |(_, _, at)| {
                format!(" The code fence opened on line {at} is never closed.")
            });
            self.problem(
                line,
                "unclosed_block",
                format!(
                    "':::{name}' is never closed. Add ':::' on its own line after its content.{fence}"
                ),
            );
            self.pop();
        }
        self.top().flush();
        self.problems.sort_by_key(|p| p.line);
        Parsed {
            nodes: self.stack.pop().map(|f| f.children).unwrap_or_default(),
            problems: self.problems,
        }
    }
}

fn names(list: &[String]) -> String {
    list.iter()
        .map(|n| format!("':::{n}'"))
        .collect::<Vec<_>>()
        .join(" or ")
}

fn parse_with<'a>(rules: &'a Vocabulary, body: &'a str) -> Parsed {
    let mut parser = Parser::new(rules);
    for (index, line) in body.split('\n').enumerate() {
        parser.step(index + 1, line);
    }
    parser.finish()
}

/// Read a body as a tree of blocks, noting everything an author would have to fix.
pub fn parse(body: &str) -> Parsed {
    parse_with(&RULES, body)
}

/// The block names authors can use.
pub fn block_names() -> Vec<&'static str> {
    RULES.blocks.keys().map(String::as_str).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const CASES: &str = include_str!("../../frontend/src/markdownBlocks.fixtures.json");

    #[derive(Deserialize)]
    struct Case {
        name: String,
        markdown: Vec<String>,
        tree: Value,
        problems: Vec<String>,
    }

    /// The tree in the shape the shared cases record: prose as its text, a block as an object.
    fn outline(nodes: &[Node]) -> Value {
        nodes
            .iter()
            .map(|node| match node {
                Node::Prose(text) => json!(text),
                Node::Block(b) => json!({
                    "block": b.name, "flags": b.flags, "title": b.title,
                    "children": outline(&b.children),
                }),
            })
            .collect()
    }

    // The browser parser reads the same cases, so the two cannot drift apart.
    #[test]
    fn agrees_with_the_browser_on_every_shared_case() {
        let cases: Vec<Case> = serde_json::from_str(CASES).unwrap();
        assert!(cases.len() >= 13);
        for case in cases {
            let parsed = parse(&case.markdown.join("\n"));
            assert_eq!(outline(&parsed.nodes), case.tree, "tree of '{}'", case.name);
            let problems: Vec<String> = parsed
                .problems
                .iter()
                .map(|p| format!("{} {}", p.line, p.code))
                .collect();
            assert_eq!(problems, case.problems, "problems of '{}'", case.name);
        }
    }

    fn synthetic() -> Vocabulary {
        serde_json::from_value(json!({"blocks": {
            "steps": {"children": ["step"]},
            "step": {"parent": "steps"},
            "note": {"flags": ["wide"]},
        }}))
        .unwrap()
    }

    fn codes(body: &str) -> Vec<String> {
        parse_with(&synthetic(), body)
            .problems
            .iter()
            .map(|p| format!("{} {}", p.line, p.code))
            .collect()
    }

    #[test]
    fn a_block_with_a_required_parent_must_sit_directly_inside_it() {
        assert!(codes(":::steps\n:::step One\nA\n:::\n:::step\nB\n:::\n:::").is_empty());
        assert_eq!(codes(":::step Alone\nA\n:::"), ["1 misplaced_block"]);
        assert_eq!(
            codes(":::steps\n:::step\n:::note\n:::step\nA\n:::\n:::\n:::\n:::"),
            ["4 misplaced_block"]
        );
    }

    #[test]
    fn a_block_that_holds_only_blocks_rejects_text_other_blocks_and_emptiness() {
        assert_eq!(
            codes(":::steps\nLoose text.\nMore.\n:::step\nA\n:::\n:::"),
            ["2 unexpected_content"]
        );
        assert_eq!(
            codes(":::steps\n:::note\nA\n:::\n:::step\nB\n:::\n:::"),
            ["2 unexpected_content"]
        );
        assert_eq!(codes(":::steps\n\n:::"), ["1 empty_block"]);
    }

    #[test]
    fn messages_name_the_line_the_cause_and_the_fix() {
        let parsed = parse("Intro.\n:::sidebar Extra\nText.\n:::reveal Hint\n```py\nx\n");
        let text: Vec<&str> = parsed.problems.iter().map(|p| p.message.as_str()).collect();
        assert_eq!(parsed.problems[0].line, 2);
        assert!(text[0].contains("':::sidebar' is not a block. Use one of:"));
        assert!(text[0].contains("reveal"));
        assert!(text[1].contains("':::reveal' is never closed"));
        assert!(text[1].contains("code fence opened on line 5"));
        assert!(block_names().contains(&"reveal"));
    }
}
