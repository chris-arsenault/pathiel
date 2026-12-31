//! Block structure of authored Markdown, as publication checks it.
//!
//! `:::name[flags] Title` opens a block and `:::` closes the innermost open one, so blocks nest.
//! Fenced code is opaque, except that a fenced `svg` drawing is checked by
//! [`crate::markdown_drawings`]. The browser reads the same grammar leniently in
//! `frontend/src/markdownBlocks.ts`. Both are held to the cases in
//! `frontend/src/markdownBlocks.fixtures.json`, and both take block names and their rules from
//! `frontend/src/markdownBlocks.spec.json`.

use crate::{
    domain::fence_marker,
    markdown_arconis,
    markdown_block_content::Content,
    markdown_drawings::{self, DrawingRule},
    markdown_voltaflora, markdown_volvelle,
};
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
    /// Whether the opener must carry a title.
    #[serde(default)]
    titled: bool,
}

#[derive(Debug, Deserialize)]
pub struct Vocabulary {
    blocks: BTreeMap<String, Rule>,
    drawing: DrawingRule,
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
    /// The check of the block's own text, for the blocks that have one.
    content: Option<Content>,
}

impl<'a> Frame<'a> {
    fn new(block: Option<Block>) -> Self {
        let content = block.as_ref().and_then(|b| Content::of(&b.name, &b.flags));
        Self {
            block,
            children: Vec::new(),
            buf: Vec::new(),
            text_reported: false,
            content,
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

enum CheckedFence<'a> {
    Drawing(Vec<&'a str>),
    Arconis(Vec<&'a str>),
    Voltaflora(Vec<&'a str>),
    Volvelle(Vec<&'a str>),
}

impl<'a> CheckedFence<'a> {
    fn from_info(info: &str) -> Option<Self> {
        match info.split_whitespace().next() {
            Some("svg") => Some(Self::Drawing(Vec::new())),
            Some("arconis") => Some(Self::Arconis(Vec::new())),
            Some("voltaflora") => Some(Self::Voltaflora(Vec::new())),
            Some("volvelle") => Some(Self::Volvelle(Vec::new())),
            _ => None,
        }
    }

    fn push(&mut self, line: &'a str) {
        match self {
            Self::Drawing(lines)
            | Self::Arconis(lines)
            | Self::Voltaflora(lines)
            | Self::Volvelle(lines) => {
                lines.push(line);
            }
        }
    }
}

/// An open code fence.
struct Fence<'a> {
    ch: char,
    count: usize,
    /// The line it opened on.
    line: usize,
    /// The lines inside it, kept when publication checks the fence's content.
    checked: Option<CheckedFence<'a>>,
}

struct Parser<'a> {
    rules: &'a Vocabulary,
    stack: Vec<Frame<'a>>,
    problems: Vec<Problem>,
    fence: Option<Fence<'a>>,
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
        if self.fence.is_some() {
            self.fenced(line);
            return;
        }
        if let Some((ch, count, info)) = fence_marker(line) {
            self.fence = Some(Fence {
                ch,
                count,
                line: number,
                checked: CheckedFence::from_info(info),
            });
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

    /// A line inside a code fence: opaque to blocks, and the end of the fence when it closes it.
    fn fenced(&mut self, line: &'a str) {
        self.top().buf.push(line);
        let Some(fence) = self.fence.as_mut() else {
            return;
        };
        if closes_fence(line, fence.ch, fence.count) {
            self.end_fence();
        } else if let Some(checked) = fence.checked.as_mut() {
            checked.push(line);
        }
    }

    fn end_fence(&mut self) {
        let Some(fence) = self.fence.take() else {
            return;
        };
        match fence.checked {
            Some(CheckedFence::Drawing(lines)) => {
                let found = markdown_drawings::check(&self.rules.drawing, fence.line, &lines);
                self.problems.extend(found);
            }
            Some(CheckedFence::Arconis(lines)) => {
                let found =
                    markdown_arconis::check(self.rules.drawing.max_bytes(), fence.line, &lines);
                self.problems.extend(found);
            }
            Some(CheckedFence::Voltaflora(lines)) => {
                self.problems
                    .extend(markdown_voltaflora::check(fence.line, &lines));
            }
            Some(CheckedFence::Volvelle(lines)) => {
                let found =
                    markdown_volvelle::check(self.rules.drawing.max_bytes(), fence.line, &lines);
                self.problems.extend(found);
            }
            None => {}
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
        if let Some(content) = self.top().content.as_mut() {
            content.line(number, line);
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
        if rule.titled && opener.title.is_empty() {
            self.problem(
                number,
                "missing_title",
                format!("':::{0}' needs a title. Write ':::{0} Title'.", opener.name),
            );
        }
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
        if let Some(content) = frame.content {
            self.problems.extend(content.problems(block.line));
        }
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
            let fence = self.fence.as_ref().map_or(String::new(), |f| {
                format!(" The code fence opened on line {} is never closed.", f.line)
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
        // A drawing whose fence runs to the end of the document is still shown, so check it.
        self.end_fence();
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

/// The largest drawing a document can hold, in bytes.
pub fn drawing_max_bytes() -> usize {
    RULES.drawing.max_bytes()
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
        assert!(cases.len() >= 29);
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
        serde_json::from_value(json!({
            "blocks": {
                "steps": {"children": ["step"]},
                "step": {"parent": "steps"},
                "note": {"flags": ["wide"]},
            },
            "drawing": {"max_bytes": 120, "elements": ["svg", "path"]},
        }))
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
    fn a_drawing_is_one_svg_within_the_size_limit_made_of_listed_elements() {
        let small = "Text.\n```svg\n<svg viewBox=\"0 0 4 4\">\n<path d=\"M0 0h4\"/>\n</svg>\n```";
        assert!(codes(small).is_empty());
        // An unclosed fence still shows as a drawing, so it is checked too.
        assert_eq!(
            codes("```svg\n<svg>\n<circle r=\"1\"/>\n</svg>"),
            ["3 drawing_element"]
        );
        assert_eq!(
            codes("~~~svg\n<p>not a drawing</p>\n~~~"),
            ["1 drawing_malformed"]
        );
        assert_eq!(
            codes("```svg\n<svgfoo></svgfoo></svg>\n```"),
            ["1 drawing_malformed"]
        );
        let long = format!(
            "```svg\n<svg>\n<path d=\"{}\"/>\n</svg>\n```",
            "M0 0".repeat(40)
        );
        let parsed = parse_with(&synthetic(), &long);
        assert_eq!(parsed.problems[0].code, "drawing_too_large");
        assert!(parsed.problems[0].message.contains("at most 120"));
        // Other fences stay opaque: nothing in them is a drawing.
        assert!(codes("```xml\n<svg><script/></svg>\n```").is_empty());
    }

    #[test]
    fn a_dropped_element_is_named_once_with_what_to_do_instead() {
        let body = "```svg\n<svg>\n<!-- <script> in a\ncomment --> <style>a{}</style>\n<use/><USE/><foreignObject/>\n</svg>\n```";
        let parsed = parse_with(&synthetic(), body);
        let found: Vec<(usize, &str)> = parsed
            .problems
            .iter()
            .map(|p| (p.line, p.message.as_str()))
            .collect();
        assert_eq!(found.len(), 3, "{found:?}");
        assert_eq!(found[0].0, 4);
        assert!(found[0].1.contains("cannot hold <style>"));
        assert!(found[0].1.contains("Set fill, stroke and font"));
        assert_eq!(found[1].0, 5);
        assert!(found[1].1.contains("<use>"));
        assert!(found[2].1.contains("<foreignobject>") && found[2].1.contains("<text>"));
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

    #[test]
    fn checks_arconis_fences_for_size_json_schema_and_inline_pictures() {
        assert!(
            codes("```arconis\nnode x \"$x[n]$\"\nnode y \"$y[n]$\" right of x\nx -> y\n```")
                .is_empty()
        );
        assert!(
            codes(
                "```arconis\n{\"url\":\"https://media.example.test/id/flow.arconis\",\"height\":400,\"focus\":\"main\",\"caption\":\"Flow\",\"grid\":true}\n```"
            )
            .is_empty()
        );
        assert_eq!(codes("```arconis\n   \n```"), ["1 arconis_empty"]);
        assert_eq!(
            codes("```arconis\n<svg viewBox=\"0 0 10 10\"></svg>\n```"),
            ["1 arconis_malformed"]
        );
        assert_eq!(codes("```arconis\n{bad json}\n```"), ["1 arconis_json"]);
        assert_eq!(
            codes("```arconis\n{\"url\":\"ftp://bad.example/x.arconis\",\"unknown\":1}\n```"),
            ["1 arconis_unknown_field", "1 arconis_url"]
        );
        assert_eq!(
            codes(
                "```arconis\n{\"url\":\"https://media.example.test/a.arconis\",\"height\":80}\n```"
            ),
            ["1 arconis_height"]
        );
        let hash = "a".repeat(64);
        let with_pic = format!(
            "```arconis\narconis 1\npicture p \"Pic\" hash {hash} format image/png\ndata {hash} image/png \"iVBORw==\"\n```"
        );
        let pic_codes: Vec<String> = parse(&with_pic)
            .problems
            .iter()
            .map(|p| format!("{} {}", p.line, p.code))
            .collect();
        assert_eq!(pic_codes, ["4 arconis_inline_picture"]);
        let huge = format!("```arconis\n{}\n```", "node a \"box\"\n".repeat(20));
        assert_eq!(codes(&huge), ["1 arconis_too_large"]);
    }

    #[test]
    fn checks_voltaflora_fences_for_seedbank_slug_sha256_and_editable_policy() {
        assert!(codes("```voltaflora\nsubtractive-lowpass-intro\n```").is_empty());
        let sha = "a".repeat(64);
        let full = format!(
            "```voltaflora\n{{\"seedbank\":\"subtractive-lowpass-intro\",\"sha256\":\"{sha}\",\"modules\":[\"osc\",\"filter\"],\"editable\":{{\"params\":{{\"filter.Cutoff\":[0.15,0.85],\"filter.Res\":true}},\"wires\":[\"osc.Out\",\"filter.In\"],\"mods\":[\"env.Env->filter.Cutoff\"],\"analog\":[\"filter\"],\"bypass\":[\"filter\"]}},\"inspect\":[\"scope\",\"spectrum\"],\"style\":\"Bass\",\"height\":480,\"caption\":\"Sweep cutoff\"}}\n```"
        );
        assert!(codes(&full).is_empty());
        assert_eq!(codes("```voltaflora\n  \n```"), ["1 voltaflora_empty"]);
        assert_eq!(
            codes("```voltaflora\nNot A Slug!\n```"),
            ["1 voltaflora_seedbank"]
        );
        assert_eq!(codes("```voltaflora\n{bad}\n```"), ["1 voltaflora_json"]);
        assert_eq!(
            codes(
                "```voltaflora\n{\"seedbank\":\"ok-slug\",\"sha256\":\"short\",\"extra\":1}\n```"
            ),
            ["1 voltaflora_unknown_field", "1 voltaflora_sha256"]
        );
        assert_eq!(
            codes(
                "```voltaflora\n{\"seedbank\":\"ok-slug\",\"editable\":{\"params\":{\"filter.Cutoff\":[0.9,0.2]}}}\n```"
            ),
            ["1 voltaflora_editable"]
        );
        assert_eq!(
            codes("```voltaflora\n{\"seedbank\":\"ok-slug\",\"height\":120}\n```"),
            ["1 voltaflora_height"]
        );
    }

    fn full_problem_codes(body: &str) -> Vec<String> {
        parse(body)
            .problems
            .iter()
            .map(|p| format!("{} {}", p.line, p.code))
            .collect()
    }

    #[test]
    fn accepts_valid_inline_and_uploaded_volvelle_fences() {
        let inline_fig = r#"```volvelle
{
  "formatVersion": "1.0",
  "id": "lead-the-moon",
  "title": "Lead the Moon",
  "state": {},
  "layouts": {
    "desktop": { "columns": "1fr", "gapPx": 12, "frameOrder": ["orbit"] },
    "compact": { "columns": "1fr", "gapPx": 12, "frameOrder": ["orbit"] }
  },
  "frames": { "orbit": { "kind": "polar", "title": "Orbit", "angleDomain": [0, 360], "radiusDomain": [0, 100] } },
  "marks": { "earth": { "frame": "orbit", "type": "point", "angleExpr": "0", "radiusExpr": "0", "rPx": 8 } },
  "presentation": {
    "base": { "frames": ["orbit"], "show": [] },
    "order": ["intro"],
    "scenes": { "intro": { "title": "Intro" } }
  }
}
```"#;
        assert!(full_problem_codes(inline_fig).is_empty());

        let inline_suite = r#"```volvelle
{
  "formatVersion": "1.0",
  "id": "apollo-suite",
  "title": "Apollo Suite",
  "figures": [
    {
      "id": "tli",
      "numberLabel": "1",
      "shortLabel": "TLI",
      "document": {
        "formatVersion": "1.0",
        "id": "lead-the-moon",
        "title": "Lead the Moon",
        "state": {},
        "layouts": {
          "desktop": { "columns": "1fr", "gapPx": 12, "frameOrder": ["orbit"] },
          "compact": { "columns": "1fr", "gapPx": 12, "frameOrder": ["orbit"] }
        },
        "frames": { "orbit": { "kind": "polar", "title": "Orbit", "angleDomain": [0, 360], "radiusDomain": [0, 100] } },
        "marks": {},
        "presentation": {
          "base": { "frames": ["orbit"], "show": [] },
          "order": ["intro"],
          "scenes": { "intro": { "title": "Intro" } }
        }
      }
    }
  ]
}
```"#;
        assert!(full_problem_codes(inline_suite).is_empty());

        let descriptor = r#"```volvelle
{"url":"https://media.example.test/id/lead.volvelle","figure":"tli","scene":"aim-transfer","height":480,"caption":"Lead angle","controls":true,"preset":"apollo-nominal","initialState":{"aimLeadDeg":39.5,"mode":"live","follow":false}}
```"#;
        assert!(full_problem_codes(descriptor).is_empty());
    }

    #[test]
    fn rejects_invalid_volvelle_fences_inline_raster_assets_and_oversized_blocks() {
        assert_eq!(codes("```volvelle\n   \n```"), ["1 volvelle_empty"]);
        assert_eq!(codes("```volvelle\n{bad json}\n```"), ["1 volvelle_json"]);
        assert_eq!(codes("```volvelle\n[1,2,3]\n```"), ["1 volvelle_json"]);
        assert_eq!(
            codes("```volvelle\n{\"url\":\"ftp://bad.test/a.volvelle\",\"extra\":1}\n```"),
            ["1 volvelle_unknown_field", "1 volvelle_url"]
        );
        assert_eq!(
            codes("```volvelle\n{\"url\":\"https://a.test/x.volvelle\",\"height\":80}\n```"),
            ["1 volvelle_height"]
        );
        assert_eq!(
            full_problem_codes(
                "```volvelle\n{\"url\":\"https://a.test/x.volvelle\",\"controls\":\"yes\",\"initialState\":{\"bad\":[1]}}\n```"
            ),
            ["1 volvelle_field_type", "1 volvelle_initial_state"]
        );
        assert_eq!(
            full_problem_codes(
                "```volvelle\n{\"formatVersion\":\"1.0\",\"id\":\"broken\",\"title\":\"Broken\",\"state\":{},\"frames\":{\"f\":{\"kind\":\"polar\"}},\"marks\":{},\"presentation\":{\"order\":[\"s\"],\"scenes\":{\"s\":{\"title\":\"S\"}}}}\n```"
            ),
            ["1 volvelle_document"]
        );

        let with_raster = "```volvelle\n{\n  \"formatVersion\": \"1.0\",\n  \"id\": \"raster\",\n  \"title\": \"Raster\",\n  \"state\": {},\n  \"assets\": { \"bg\": { \"kind\": \"image\", \"url\": \"data:image/png;base64,iVBORw==\" } },\n  \"layouts\": { \"desktop\": { \"columns\": \"1fr\", \"frameOrder\": [\"f\"] }, \"compact\": { \"columns\": \"1fr\", \"frameOrder\": [\"f\"] } },\n  \"frames\": { \"f\": { \"kind\": \"cartesian\", \"xDomain\": [0, 1], \"yDomain\": [0, 1] } },\n  \"marks\": {},\n  \"presentation\": { \"base\": { \"frames\": [\"f\"], \"show\": [] }, \"order\": [\"s\"], \"scenes\": { \"s\": { \"title\": \"S\" } } }\n}\n```";
        assert_eq!(full_problem_codes(with_raster), ["7 volvelle_inline_asset"]);

        let huge_url = format!(
            "```volvelle\n{{\"url\":\"https://media.example.test/{}\"}}\n```",
            "a".repeat(120)
        );
        assert_eq!(codes(&huge_url), ["1 volvelle_too_large"]);
    }

    #[test]
    fn rejects_inline_volvelle_missing_layouts_base_or_unique_suite_metadata() {
        let dup_scene = r#"```volvelle
{"formatVersion":"1.0","id":"d","title":"D","state":{},"layouts":{"desktop":{"columns":"1fr","frameOrder":["f"]},"compact":{"columns":"1fr","frameOrder":["f"]}},"frames":{"f":{"kind":"polar"}},"marks":{},"presentation":{"base":{"frames":["f"],"show":[]},"order":["s","s"],"scenes":{"s":{"title":"S"}}}}
```"#;
        assert_eq!(full_problem_codes(dup_scene), ["1 volvelle_document"]);

        let bad_suite = r#"```volvelle
{"formatVersion":"1.0","id":"suite","title":"S","figures":[{"id":"a","numberLabel":"1","shortLabel":"","document":{"formatVersion":"1.0","id":"d","title":"D","state":{},"layouts":{"desktop":{"columns":"1fr","frameOrder":["f"]},"compact":{"columns":"1fr","frameOrder":["f"]}},"frames":{"f":{"kind":"polar"}},"marks":{},"presentation":{"base":{"frames":["f"],"show":[]},"order":["s"],"scenes":{"s":{"title":"S"}}}}}]}
```"#;
        assert_eq!(full_problem_codes(bad_suite), ["1 volvelle_document"]);
    }
}
