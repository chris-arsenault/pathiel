use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Document {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub links: Vec<Link>,
    pub data: Content,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
pub struct Link {
    pub target_id: String,
    #[serde(flatten)]
    pub relation: Relation,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(tag = "relation", rename_all = "snake_case")]
pub enum Relation {
    Prerequisite,
    Related,
    Extension,
    Reference,
    Contains,
    Progression,
    Assesses,
    Embeds,
    Teaches,
    Demonstrates,
    PartOf,
    Aligns,
    Covers {
        #[serde(default, skip_serializing_if = "String::is_empty")]
        locator: String,
        #[serde(default, skip_serializing_if = "String::is_empty")]
        explanation: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        start_seconds: Option<u32>,
        #[serde(skip_serializing_if = "Option::is_none")]
        end_seconds: Option<u32>,
    },
}

impl Relation {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Prerequisite => "prerequisite",
            Self::Related => "related",
            Self::Extension => "extension",
            Self::Reference => "reference",
            Self::Contains => "contains",
            Self::Progression => "progression",
            Self::Assesses => "assesses",
            Self::Embeds => "embeds",
            Self::Teaches => "teaches",
            Self::Demonstrates => "demonstrates",
            Self::PartOf => "part_of",
            Self::Aligns => "aligns",
            Self::Covers { .. } => "covers",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Objective {
    pub id: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub concept_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Exclusion {
    pub id: String,
    pub title: String,
    pub reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub near: Option<String>,
    #[serde(default)]
    pub pointers: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Target {
    pub item_id: String,
    pub objective_id: Option<String>,
    pub dimension: Dimension,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Dimension {
    Recognition,
    Recall,
    Explanation,
    Application,
    Derivation,
    Implementation,
}

impl Dimension {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Recognition => "recognition",
            Self::Recall => "recall",
            Self::Explanation => "explanation",
            Self::Application => "application",
            Self::Derivation => "derivation",
            Self::Implementation => "implementation",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Branch {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub from_topic: Option<String>,
    pub rejoin_topic: Option<String>,
    pub topics: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResourceUse {
    pub resource_id: String,
    pub purpose: String,
    #[serde(default)]
    pub core: bool,
    pub locator: Option<String>,
    pub start_seconds: Option<u32>,
    pub end_seconds: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Choice {
    pub id: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Criterion {
    pub id: String,
    pub description: String,
    pub weight: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QuestionKind {
    SingleChoice,
    MultipleChoice,
    ShortAnswer,
    Mathematical,
    Scenario,
    Explanation,
    Practical,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AnswerKey {
    Choices {
        ids: Vec<String>,
    },
    Exact {
        accepted: Vec<String>,
    },
    Rubric {
        criteria: Vec<Criterion>,
        model_answer: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Diagnostic,
    Practice,
    Quiz,
    Test,
    Review,
}

impl Mode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Diagnostic => "diagnostic",
            Self::Practice => "practice",
            Self::Quiz => "quiz",
            Self::Test => "test",
            Self::Review => "review",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Difficulty {
    Foundational,
    Intermediate,
    Advanced,
    Expert,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Selection {
    #[default]
    Random,
    Review,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Draw {
    pub count: usize,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub difficulty: Option<Difficulty>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub objective_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dimension: Option<Dimension>,
    #[serde(default)]
    pub question_ids: Vec<String>,
    #[serde(default)]
    pub selection: Selection,
}

impl Draw {
    fn validate(&self) -> Result<(), String> {
        if self.count == 0 || self.tags.iter().any(|tag| tag.trim().is_empty()) {
            return Err("draws require a positive count and nonempty tag names".into());
        }
        if self.objective_id.is_some() && self.target_id.is_none() {
            return Err("a draw objective requires target_id".into());
        }
        if !unique(self.question_ids.clone())
            || (!self.question_ids.is_empty() && self.question_ids.len() < self.count)
        {
            return Err("a handpicked pool needs at least count distinct question IDs".into());
        }
        Ok(())
    }
}

fn default_widget_runtime() -> String {
    crate::widget_compiler::RUNTIME_V1.to_owned()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Content {
    Path {
        goal: String,
        primary: Vec<String>,
        #[serde(default)]
        branches: Vec<Branch>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        outcomes: Vec<Objective>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        exclusions: Vec<Exclusion>,
        #[serde(default, skip_serializing_if = "String::is_empty")]
        authoring_emphasis: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        assessments: Vec<String>,
        /// The name the path is listed under, shared by the paths of one department.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        department: String,
    },
    Topic {
        #[serde(default)]
        objectives: Vec<Objective>,
        #[serde(default)]
        materials: Vec<String>,
        #[serde(default)]
        resources: Vec<ResourceUse>,
        #[serde(default)]
        assessments: Vec<String>,
        #[serde(default)]
        depth: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        sections: Vec<crate::instruction::Section>,
    },
    Lesson {
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        assessments: Vec<String>,
        /// The author's plan for the lesson. Only authors read it.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        instructional_design: Option<crate::instructional_design::InstructionalDesign>,
    },
    Concept,
    Term {
        #[serde(default)]
        aliases: Vec<String>,
    },
    Article,
    WorkedExample,
    Resource {
        url: String,
        resource_type: String,
        #[serde(default)]
        authors: Vec<String>,
        publication: Option<String>,
    },
    Question {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        difficulty: Option<Difficulty>,
        question_kind: QuestionKind,
        #[serde(default)]
        choices: Vec<Choice>,
        answer: AnswerKey,
        explanation: String,
        targets: Vec<Target>,
    },
    Assessment {
        mode: Mode,
        #[serde(default)]
        questions: Vec<String>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        draws: Vec<Draw>,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        shuffle: bool,
    },
    Widget {
        #[serde(default = "default_widget_runtime")]
        runtime: String,
        source: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        props_schema: Option<Value>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        default_props: Option<Value>,
        #[serde(default, skip_serializing_if = "String::is_empty")]
        fallback: String,
    },
}

// The exhaustive match keeps the authoring scopes in step with the content model.
macro_rules! content_kinds {
    ($($variant:ident => $kind:literal),+ $(,)?) => {
        pub const GUIDANCE_SCOPES: &[&str] = &["north_star", $($kind),+];

        impl Content {
            pub fn kind(&self) -> &'static str {
                match self {
                    $(Self::$variant { .. } => $kind),+
                }
            }
        }
    };
}

content_kinds! {
    Path => "path",
    Topic => "topic",
    Lesson => "lesson",
    Concept => "concept",
    Term => "term",
    Article => "article",
    WorkedExample => "worked_example",
    Widget => "widget",
    Resource => "resource",
    Question => "question",
    Assessment => "assessment",
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Package {
    pub schema_version: u32,
    pub id: String,
    pub title: String,
    pub version: String,
    pub entries: Vec<Entry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Entry {
    pub expected_revision: Option<i32>,
    pub document: Document,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RevisionProvenance {
    pub actor: String,
    pub kind: String,
    #[serde(default)]
    pub provider: Option<String>,
    #[serde(default)]
    pub rationale: Option<String>,
    #[serde(default)]
    pub citations: Vec<String>,
    #[serde(default)]
    pub draft_id: Option<String>,
}

impl RevisionProvenance {
    pub fn authoring(actor: &str, kind: &str) -> Self {
        Self {
            actor: actor.to_owned(),
            kind: kind.to_owned(),
            provider: None,
            rationale: None,
            citations: Vec::new(),
            draft_id: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Source {
    pub kind: String,
    pub provider: Option<String>,
    pub reference: Option<String>,
    pub excerpt: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArtifactInput {
    pub target_id: Option<String>,
    #[serde(default)]
    pub related_ids: Vec<String>,
    pub kind: String,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub payload: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceInput {
    pub target_id: String,
    pub objective_id: Option<String>,
    #[serde(default = "exposure")]
    pub outcome: String,
    pub dimension: Option<Dimension>,
    pub detail: String,
}

fn exposure() -> String {
    "familiar".into()
}

/// Author operations can target the current document. Imports and edits
/// based on a snapshot must match its revision (None means a new ID).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum RevisionGuard {
    Current,
    Match(Option<i32>),
}

#[derive(Debug, Clone)]
pub struct UpsertItem {
    pub collection: Option<String>,
    pub guard: RevisionGuard,
    pub document: Document,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoteEntryInput {
    #[serde(default)]
    pub target_id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveNoteInput {
    #[serde(default)]
    pub id: Option<uuid::Uuid>,
    #[serde(default)]
    pub target_id: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub source: Option<Source>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionInput {
    pub title: String,
    #[serde(default)]
    pub summary: String,
    pub source: Source,
    #[serde(default)]
    pub idempotency_key: Option<String>,
    #[serde(default)]
    pub notes: Vec<NoteEntryInput>,
    #[serde(default)]
    pub gotchas: Vec<NoteEntryInput>,
    #[serde(default)]
    pub open_questions: Vec<NoteEntryInput>,
    #[serde(default)]
    pub recommendations: Vec<NoteEntryInput>,
    #[serde(default)]
    pub artifacts: Vec<ArtifactInput>,
    #[serde(default)]
    pub evidence: Vec<EvidenceInput>,
}

impl SessionInput {
    pub fn collect_artifacts(&self) -> Vec<ArtifactInput> {
        let mut all = self.artifacts.clone();
        let mut push = |kind: &str, items: &[NoteEntryInput]| {
            for item in items {
                all.push(ArtifactInput {
                    target_id: item.target_id.clone(),
                    related_ids: Vec::new(),
                    kind: kind.to_owned(),
                    title: item.title.clone(),
                    body: item.body.clone(),
                    payload: json!({}),
                });
            }
        };
        push("note", &self.notes);
        push("gotcha", &self.gotchas);
        push("question", &self.open_questions);
        push("recommendation", &self.recommendations);
        all
    }
}

pub fn valid_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 200
        && s.bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"-_.:/".contains(&c))
}

fn unique(ids: impl IntoIterator<Item = String>) -> bool {
    let mut seen = HashSet::new();
    ids.into_iter().all(|id| seen.insert(id))
}

fn validate_branch(branch: &Branch, all: &HashSet<&String>) -> Result<(), String> {
    let bad_anchor = |anchor: &Option<String>| {
        anchor
            .as_ref()
            .is_some_and(|x| !all.contains(x) || branch.topics.contains(x))
    };
    if !valid_id(&branch.id)
        || branch.topics.is_empty()
        || !unique(branch.topics.clone())
        || bad_anchor(&branch.from_topic)
        || bad_anchor(&branch.rejoin_topic)
    {
        return Err(format!("invalid branch {}", branch.id));
    }
    Ok(())
}

fn path_edges(primary: &[String], branches: &[Branch]) -> Vec<(String, String)> {
    let mut edges: Vec<(String, String)> = primary
        .windows(2)
        .map(|pair| (pair[0].clone(), pair[1].clone()))
        .collect();
    for branch in branches {
        let sequence: Vec<String> = branch
            .from_topic
            .iter()
            .chain(branch.topics.iter())
            .chain(branch.rejoin_topic.iter())
            .cloned()
            .collect();
        edges.extend(
            sequence
                .windows(2)
                .map(|pair| (pair[0].clone(), pair[1].clone())),
        );
    }
    edges
}

const DEPARTMENT_MAX_CHARS: usize = 60;

/// A department is a short name on one line, or none.
fn validate_department(department: &str) -> Result<(), String> {
    if department.chars().count() > DEPARTMENT_MAX_CHARS {
        return Err(format!(
            "department must be at most {DEPARTMENT_MAX_CHARS} characters"
        ));
    }
    if department.contains(['\n', '\r']) || department.trim() != department {
        return Err("department must be one line without surrounding spaces".into());
    }
    Ok(())
}

fn validate_path(
    primary: &[String],
    branches: &[Branch],
    outcomes: &[Objective],
    exclusions: &[Exclusion],
) -> Result<(), String> {
    if primary.is_empty()
        || !unique(primary.to_vec())
        || !unique(branches.iter().map(|b| b.id.clone()))
    {
        return Err("path needs distinct primary topics and branch IDs".into());
    }
    let all: HashSet<_> = primary
        .iter()
        .chain(branches.iter().flat_map(|b| b.topics.iter()))
        .collect();
    for branch in branches {
        validate_branch(branch, &all)?;
    }
    validate_objectives(outcomes, "outcomes")?;
    if outcomes.iter().any(|o| !o.concept_ids.is_empty()) {
        return Err("concept_ids belong to topic objectives".into());
    }
    if !unique(exclusions.iter().map(|e| e.id.clone())) {
        return Err("path needs distinct exclusion IDs".into());
    }
    for entry in exclusions {
        if !valid_id(&entry.id) || entry.title.trim().is_empty() || entry.reason.trim().is_empty() {
            return Err("each exclusion needs a valid ID, title and reason".into());
        }
        if let Some(id) = &entry.near
            && !all.contains(id)
        {
            return Err(format!(
                "exclusion {} must anchor to a topic on this path, got {id}",
                entry.id
            ));
        }
        if !unique(entry.pointers.clone()) {
            return Err(format!(
                "exclusion {} needs distinct resource pointers",
                entry.id
            ));
        }
    }
    check_acyclic(&path_edges(primary, branches))
}

fn validate_objectives(objectives: &[Objective], field: &str) -> Result<(), String> {
    if !unique(objectives.iter().map(|x| x.id.clone()))
        || objectives
            .iter()
            .any(|x| !valid_id(&x.id) || x.text.trim().is_empty())
    {
        return Err(format!("{field} need distinct valid IDs and nonempty text"));
    }
    Ok(())
}

fn validate_topic(objectives: &[Objective], resources: &[ResourceUse]) -> Result<(), String> {
    validate_objectives(objectives, "objectives")?;
    if objectives.iter().any(|o| !unique(o.concept_ids.clone())) {
        return Err("objective concept_ids must be distinct".into());
    }
    if resources.iter().any(|r| {
        r.start_seconds
            .zip(r.end_seconds)
            .is_some_and(|(a, b)| a >= b)
    }) {
        return Err("invalid resource time range".into());
    }
    Ok(())
}

fn validate_resource(url: &str) -> Result<(), String> {
    let parsed = url::Url::parse(url).map_err(|_| "invalid URL")?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("resource URL must use HTTP(S)".into());
    }
    Ok(())
}

fn valid_answer_key(kind: &QuestionKind, choices: &[Choice], answer: &AnswerKey) -> bool {
    match (kind, answer) {
        (QuestionKind::SingleChoice, AnswerKey::Choices { ids }) => {
            ids.len() == 1 && choices.len() >= 2 && choices.iter().any(|c| c.id == ids[0])
        }
        (QuestionKind::MultipleChoice, AnswerKey::Choices { ids }) => {
            !ids.is_empty()
                && unique(ids.clone())
                && ids.iter().all(|id| choices.iter().any(|c| &c.id == id))
        }
        (QuestionKind::ShortAnswer, AnswerKey::Exact { accepted }) => {
            !accepted.is_empty() && accepted.iter().all(|s| !s.trim().is_empty())
        }
        (
            QuestionKind::ShortAnswer
            | QuestionKind::Mathematical
            | QuestionKind::Scenario
            | QuestionKind::Explanation
            | QuestionKind::Practical,
            AnswerKey::Rubric { criteria, .. },
        ) => {
            !criteria.is_empty()
                && unique(criteria.iter().map(|c| c.id.clone()))
                && criteria
                    .iter()
                    .all(|c| c.weight.is_finite() && c.weight > 0.0)
        }
        _ => false,
    }
}

fn validate_question(
    body: &str,
    question_kind: &QuestionKind,
    choices: &[Choice],
    answer: &AnswerKey,
    targets: &[Target],
) -> Result<(), String> {
    if body.trim().is_empty() || targets.is_empty() {
        return Err("question requires prompt and targets".into());
    }
    if !unique(choices.iter().map(|c| c.id.clone()))
        || choices
            .iter()
            .any(|c| !valid_id(&c.id) || c.text.trim().is_empty())
    {
        return Err("invalid choices".into());
    }
    if !valid_answer_key(question_kind, choices, answer) {
        return Err("question and answer key are incompatible".into());
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EmbedKind {
    Widget,
    Check,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct EmbedRef {
    kind: EmbedKind,
    id: String,
}

fn validate_widget_content(
    runtime: &str,
    source: &str,
    props_schema: Option<&Value>,
    default_props: Option<&Value>,
) -> Result<(), String> {
    if !crate::widget_compiler::supported_runtime(runtime) {
        return Err(format!(
            "unsupported widget runtime '{runtime}'; expected '{}'",
            crate::widget_compiler::RUNTIME_V1
        ));
    }
    if source.trim().is_empty() || source.len() > crate::widget_compiler::MAX_SOURCE_BYTES {
        return Err(format!(
            "widget source must be non-empty and at most {} bytes",
            crate::widget_compiler::MAX_SOURCE_BYTES
        ));
    }
    if props_schema.is_some_and(|v| !v.is_object()) {
        return Err("widget props_schema must be a JSON object".into());
    }
    if default_props.is_some_and(|v| !v.is_object()) {
        return Err("widget default_props must be a JSON object".into());
    }
    Ok(())
}

pub(crate) fn fence_marker(line: &str) -> Option<(char, usize, &str)> {
    let trimmed = line.trim_start();
    let ch = trimmed.chars().next()?;
    if ch != '`' && ch != '~' {
        return None;
    }
    let count = trimmed.bytes().take_while(|&b| b == ch as u8).count();
    if count < 3 {
        return None;
    }
    Some((ch, count, trimmed[count..].trim()))
}

fn validate_widget_embed_object(obj: &serde_json::Map<String, Value>) -> Result<(), String> {
    if obj
        .get("props")
        .is_some_and(|v| !v.is_null() && !v.is_object())
    {
        return Err("widget embed 'props' must be a JSON object".into());
    }
    if obj
        .get("caption")
        .is_some_and(|v| !v.is_null() && !v.is_string())
    {
        return Err("widget embed 'caption' must be a string".into());
    }
    if obj
        .get("height")
        .is_some_and(|v| !v.is_null() && v.as_u64().is_none_or(|h| !(120..=2400).contains(&h)))
    {
        return Err("widget embed 'height' must be an integer between 120 and 2400".into());
    }
    Ok(())
}

fn parse_embed_block(kind: EmbedKind, raw: &str) -> Result<EmbedRef, String> {
    let trimmed = raw.trim();
    let label = match kind {
        EmbedKind::Widget => "widget",
        EmbedKind::Check => "check",
    };
    if trimmed.is_empty() {
        return Err(format!("{label} embed block must not be empty"));
    }
    if !trimmed.starts_with('{') {
        if valid_id(trimmed) {
            return Ok(EmbedRef {
                kind,
                id: trimmed.to_owned(),
            });
        }
        return Err(format!(
            "invalid {label} embed '{trimmed}'; supply a valid ID or JSON object with \"id\""
        ));
    }
    let parsed: Value = serde_json::from_str(trimmed)
        .map_err(|e| format!("invalid JSON in {label} embed block: {e}"))?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| format!("{label} embed block must be a JSON object"))?;
    let id = obj
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| valid_id(s))
        .ok_or_else(|| format!("{label} embed block requires a valid 'id'"))?;
    match kind {
        EmbedKind::Widget => validate_widget_embed_object(obj)?,
        EmbedKind::Check => {
            if obj
                .get("title")
                .is_some_and(|v| !v.is_null() && !v.is_string())
            {
                return Err("check embed 'title' must be a string".into());
            }
        }
    }
    Ok(EmbedRef {
        kind,
        id: id.to_owned(),
    })
}

fn embed_kind_from_info(info: &str) -> Option<EmbedKind> {
    match info.split_whitespace().next() {
        Some("widget") => Some(EmbedKind::Widget),
        Some("check") => Some(EmbedKind::Check),
        _ => None,
    }
}

fn extract_markdown_embeds(body: &str) -> Result<Vec<EmbedRef>, String> {
    let mut embeds = Vec::new();
    let mut open: Option<(char, usize, Option<EmbedKind>, String)> = None;
    for line in body.lines() {
        if let Some((ch, count, kind, mut buf)) = open.take() {
            let trimmed = line.trim();
            let is_close = trimmed.len() >= count && trimmed.bytes().all(|b| b == ch as u8);
            if is_close {
                if let Some(embed_kind) = kind {
                    embeds.push(parse_embed_block(embed_kind, &buf)?);
                }
            } else {
                if kind.is_some() {
                    buf.push_str(line);
                    buf.push('\n');
                }
                open = Some((ch, count, kind, buf));
            }
        } else if let Some((ch, count, info)) = fence_marker(line) {
            open = Some((ch, count, embed_kind_from_info(info), String::new()));
        }
    }
    Ok(embeds)
}

fn extract_markdown_links(body: &str, links: &mut BTreeSet<Link>) {
    for (index, prefix) in body.match_indices("pathiel:") {
        let rest = &body[index + prefix.len()..];
        let id: String = rest
            .chars()
            .take_while(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "-_.:/".contains(*c))
            .collect();
        if !id.is_empty() {
            links.insert(Link {
                target_id: id,
                relation: Relation::Reference,
            });
        }
    }
}

pub fn validate_answer_for_question(doc: &Document, answer: &Value) -> Result<(), String> {
    let Content::Question {
        question_kind,
        choices,
        ..
    } = &doc.data
    else {
        return Err("document is not a question".into());
    };
    let valid_choice = |id: &str| choices.iter().any(|c| c.id == id);
    match question_kind {
        QuestionKind::SingleChoice => {
            let selected = answer
                .as_str()
                .ok_or_else(|| "single choice answer must be a choice ID string".to_owned())?;
            if !valid_choice(selected) {
                return Err(format!("unknown choice ID: {selected}"));
            }
            Ok(())
        }
        QuestionKind::MultipleChoice => {
            let arr = answer.as_array().ok_or_else(|| {
                "multiple choice answer must be an array of choice IDs".to_owned()
            })?;
            let ids: Vec<String> = arr
                .iter()
                .map(|v| v.as_str().map(str::to_owned))
                .collect::<Option<Vec<_>>>()
                .ok_or_else(|| "multiple choice entries must be strings".to_owned())?;
            if ids.is_empty() || !unique(ids.clone()) || !ids.iter().all(|id| valid_choice(id)) {
                return Err("multiple choice answer requires distinct valid choice IDs".into());
            }
            Ok(())
        }
        QuestionKind::ShortAnswer
        | QuestionKind::Mathematical
        | QuestionKind::Scenario
        | QuestionKind::Explanation
        | QuestionKind::Practical => {
            if answer.as_str().is_some_and(|s| !s.trim().is_empty()) {
                Ok(())
            } else {
                Err("free-form answer must be a non-empty string".into())
            }
        }
    }
}

pub fn validate_rubric_evaluation(
    doc: &Document,
    score: f64,
    criterion_results: &Value,
) -> Result<(), String> {
    let Content::Question {
        answer: AnswerKey::Rubric { criteria, .. },
        ..
    } = &doc.data
    else {
        return Err("deterministic questions cannot be externally graded".into());
    };
    if !score.is_finite() || !(0.0..=1.0).contains(&score) {
        return Err("score must be between 0 and 1".into());
    }
    if criterion_results.is_null() {
        return Ok(());
    }
    let Some(items) = criterion_results.as_array() else {
        return Err("criterion_results must be an array".into());
    };
    let known: HashSet<&str> = criteria.iter().map(|c| c.id.as_str()).collect();
    let mut seen = HashSet::new();
    for item in items {
        let cid = item
            .get("criterion_id")
            .and_then(Value::as_str)
            .ok_or_else(|| "criterion result missing criterion_id".to_owned())?;
        if !known.contains(cid) || !seen.insert(cid) {
            return Err(format!("invalid or duplicate criterion_id: {cid}"));
        }
        let cscore = item
            .get("score")
            .and_then(Value::as_f64)
            .ok_or_else(|| format!("criterion {cid} missing numeric score"))?;
        if !cscore.is_finite() || !(0.0..=1.0).contains(&cscore) {
            return Err(format!("criterion {cid} score must be between 0 and 1"));
        }
    }
    Ok(())
}

fn append_embed_references(data: &Content, body: &str, links: &mut BTreeSet<Link>) {
    if matches!(data, Content::Widget { .. }) {
        return;
    }
    for embed in extract_markdown_embeds(body).unwrap_or_default() {
        let relation = match embed.kind {
            EmbedKind::Widget => Relation::Embeds,
            EmbedKind::Check => Relation::Contains,
        };
        links.insert(Link {
            target_id: embed.id,
            relation,
        });
    }
}

fn append_embed_typed_references(
    data: &Content,
    body: &str,
    result: &mut Vec<(String, &'static [&'static str])>,
) {
    if matches!(data, Content::Widget { .. }) {
        return;
    }
    for embed in extract_markdown_embeds(body).unwrap_or_default() {
        let expected: &'static [&'static str] = match embed.kind {
            EmbedKind::Widget => &["widget"],
            EmbedKind::Check => &["assessment"],
        };
        result.push((embed.id, expected));
    }
}

fn append_data_references(data: &Content, links: &mut BTreeSet<Link>) {
    let mut add = |id: &str, relation: Relation| {
        links.insert(Link {
            target_id: id.to_owned(),
            relation,
        });
    };
    match data {
        Content::Path {
            primary,
            branches,
            exclusions,
            assessments,
            ..
        } => {
            for id in primary.iter().chain(branches.iter().flat_map(|b| {
                b.from_topic
                    .iter()
                    .chain(b.topics.iter())
                    .chain(b.rejoin_topic.iter())
            })) {
                add(id, Relation::Contains);
            }
            assessments
                .iter()
                .for_each(|id| add(id, Relation::Contains));
            for id in exclusions.iter().flat_map(|e| &e.pointers) {
                add(id, Relation::Reference);
            }
        }
        Content::Topic {
            materials,
            resources,
            sections,
            assessments,
            ..
        } => {
            sections
                .iter()
                .flat_map(|s| &s.materials)
                .for_each(|item| add(&item.item_id, item.role.relation()));
            for id in materials
                .iter()
                .chain(assessments)
                .chain(sections.iter().flat_map(|s| &s.assessments))
            {
                add(id, Relation::Contains);
            }
            for resource in resources {
                add(&resource.resource_id, Relation::Reference);
            }
        }
        Content::Lesson { assessments, .. } => {
            for id in assessments {
                add(id, Relation::Contains);
            }
        }
        Content::Question { targets, .. } => {
            for target in targets {
                add(&target.item_id, Relation::Assesses);
            }
        }
        Content::Assessment {
            questions, draws, ..
        } => {
            for id in questions
                .iter()
                .chain(draws.iter().flat_map(|draw| &draw.question_ids))
            {
                add(id, Relation::Contains);
            }
            for target in draws.iter().filter_map(|draw| draw.target_id.as_ref()) {
                add(target, Relation::Assesses);
            }
        }
        _ => {}
    }
}

fn append_section_materials(
    sections: &[crate::instruction::Section],
    result: &mut Vec<(String, &'static [&'static str])>,
) {
    for item in sections.iter().flat_map(|s| &s.materials) {
        result.push((
            item.item_id.clone(),
            &[
                "lesson",
                "concept",
                "term",
                "article",
                "worked_example",
                "resource",
            ][..],
        ));
        if let Some(id) = &item.lesson_id {
            result.push((id.clone(), &["lesson"][..]));
        }
    }
}

fn append_data_typed_references(
    data: &Content,
    result: &mut Vec<(String, &'static [&'static str])>,
) {
    match data {
        Content::Path {
            primary,
            branches,
            exclusions,
            assessments,
            ..
        } => {
            for id in primary.iter().chain(branches.iter().flat_map(|b| {
                b.from_topic
                    .iter()
                    .chain(b.topics.iter())
                    .chain(b.rejoin_topic.iter())
            })) {
                result.push((id.clone(), &["topic"][..]));
            }
            result.extend(
                assessments
                    .iter()
                    .map(|id| (id.clone(), &["assessment"][..])),
            );
            result.extend(
                exclusions
                    .iter()
                    .flat_map(|e| &e.pointers)
                    .map(|id| (id.clone(), &["resource"][..])),
            );
        }
        Content::Topic {
            materials,
            resources,
            sections,
            assessments,
            ..
        } => {
            append_section_materials(sections, result);
            for id in materials {
                result.push((
                    id.clone(),
                    &["lesson", "concept", "term", "article", "worked_example"][..],
                ));
            }
            for resource in resources {
                result.push((resource.resource_id.clone(), &["resource"][..]));
            }
            for id in assessments
                .iter()
                .chain(sections.iter().flat_map(|s| &s.assessments))
            {
                result.push((id.clone(), &["assessment"][..]));
            }
        }
        Content::Lesson { assessments, .. } => {
            for id in assessments {
                result.push((id.clone(), &["assessment"][..]));
            }
        }
        Content::Assessment {
            questions, draws, ..
        } => {
            for id in questions
                .iter()
                .chain(draws.iter().flat_map(|draw| &draw.question_ids))
            {
                result.push((id.clone(), &["question"][..]));
            }
            for target in draws.iter().filter_map(|draw| draw.target_id.as_deref()) {
                result.push((target.to_owned(), &["topic", "concept", "term"][..]));
            }
        }
        Content::Question { targets, .. } => {
            for target in targets {
                result.push((target.item_id.clone(), &["topic", "concept", "term"][..]));
            }
        }
        _ => {}
    }
}

/// Planning fields that authors write for other authors.
const AUTHOR_FIELDS: &[&str] = &["authoring_emphasis", "instructional_design"];

impl Document {
    pub fn validate(&self) -> Result<(), String> {
        if !valid_id(&self.id) || self.title.trim().is_empty() {
            return Err(format!("invalid identity/title: {}", self.id));
        }
        match &self.data {
            Content::Path {
                primary,
                branches,
                outcomes,
                exclusions,
                department,
                ..
            } => {
                validate_department(department)?;
                validate_path(primary, branches, outcomes, exclusions)?;
            }
            Content::Topic {
                objectives,
                resources,
                sections,
                ..
            } => {
                validate_topic(objectives, resources)?;
                crate::instruction::validate_sections(sections, objectives)?;
            }
            Content::Lesson { assessments, .. } => {
                if !unique(assessments.clone()) {
                    return Err("lesson assessments must be distinct".into());
                }
            }
            Content::Resource { url, .. } => validate_resource(url)?,
            Content::Question {
                question_kind,
                choices,
                answer,
                targets,
                ..
            } => validate_question(&self.body, question_kind, choices, answer, targets)?,
            Content::Assessment {
                questions, draws, ..
            } => {
                if (questions.is_empty() && draws.is_empty()) || !unique(questions.clone()) {
                    return Err("assessment needs distinct fixed questions or random draws".into());
                }
                for draw in draws {
                    draw.validate()?;
                }
            }
            Content::Widget {
                runtime,
                source,
                props_schema,
                default_props,
                ..
            } => validate_widget_content(
                runtime,
                source,
                props_schema.as_ref(),
                default_props.as_ref(),
            )?,
            _ => {}
        }
        if !matches!(self.data, Content::Widget { .. }) {
            let embeds = extract_markdown_embeds(&self.body)?;
            if embeds.iter().any(|e| e.id == self.id) {
                return Err("self embeds are not allowed".into());
            }
        }
        crate::concepts::validate_links(self)?;
        if self.links.iter().any(|l| l.target_id == self.id) {
            return Err("self links are not allowed".into());
        }
        Ok(())
    }

    pub fn references(&self) -> BTreeSet<Link> {
        let mut links: BTreeSet<Link> = self.links.iter().cloned().collect();
        if let Content::Topic { objectives, .. } = &self.data {
            links.extend(
                objectives
                    .iter()
                    .flat_map(|o| &o.concept_ids)
                    .map(|id| Link {
                        target_id: id.clone(),
                        relation: Relation::Aligns,
                    }),
            );
        }
        append_data_references(&self.data, &mut links);
        append_embed_references(&self.data, &self.body, &mut links);
        extract_markdown_links(&self.body, &mut links);
        links
    }

    pub fn visible_references(&self) -> impl Iterator<Item = Link> {
        self.references().into_iter().filter(|l| {
            !matches!(self.data, Content::Question { .. }) || l.relation != Relation::Assesses
        })
    }

    pub fn typed_references(&self) -> Vec<(String, &'static [&'static str])> {
        let mut result = Vec::new();
        result.extend(crate::concepts::concept_ids(self).map(|id| (id.clone(), &["concept"][..])));
        append_data_typed_references(&self.data, &mut result);
        append_embed_typed_references(&self.data, &self.body, &mut result);
        result
    }

    /// The document as any reader may see it.
    pub fn public(&self) -> Value {
        self.for_reader(false)
    }

    /// The document as a reader sees it. An author also gets the planning fields. Answer keys
    /// stay out for everyone; `read_questions` is the one way to them.
    pub fn for_reader(&self, author: bool) -> Value {
        let mut value = serde_json::to_value(self).expect("document serialization");
        if let Some(data) = value.get_mut("data").and_then(Value::as_object_mut) {
            if !author {
                for field in AUTHOR_FIELDS {
                    data.remove(*field);
                }
            }
            if matches!(&self.data, Content::Question { .. }) {
                data.remove("targets");
                data.remove("answer");
                data.remove("explanation");
            }
        }
        value
    }

    pub fn search_text(&self) -> String {
        let extra = match &self.data {
            Content::Path { outcomes, .. } => outcomes
                .iter()
                .map(|o| o.text.as_str())
                .collect::<Vec<_>>()
                .join(" "),
            Content::Term { aliases } => aliases.join(" "),
            Content::Widget { fallback, .. } => fallback.clone(),
            _ => String::new(),
        };
        format!(
            "{} {} {} {} {}",
            self.title,
            self.summary,
            self.body,
            self.tags.join(" "),
            extra
        )
    }
}

pub fn check_acyclic(edges: &[(String, String)]) -> Result<(), String> {
    let mut indegree: HashMap<&str, usize> = HashMap::new();
    let mut adj: HashMap<&str, Vec<&str>> = HashMap::new();
    for (a, b) in edges {
        indegree.entry(a).or_default();
        *indegree.entry(b).or_default() += 1;
        adj.entry(a).or_default().push(b);
    }
    let mut queue: VecDeque<_> = indegree
        .iter()
        .filter(|(_, d)| **d == 0)
        .map(|(k, _)| *k)
        .collect();
    let mut count = 0;
    while let Some(node) = queue.pop_front() {
        count += 1;
        for &next in adj.get(node).into_iter().flatten() {
            if let Some(deg) = indegree.get_mut(next) {
                *deg -= 1;
                if *deg == 0 {
                    queue.push_back(next);
                }
            }
        }
    }
    if count != indegree.len() {
        Err("cycle in prerequisite/progression graph".into())
    } else {
        Ok(())
    }
}

fn grade_choices(expected_ids: &[String], answer: &Value) -> Option<f64> {
    let actual: Vec<String> = if let Some(s) = answer.as_str() {
        vec![s.to_owned()]
    } else if let Some(arr) = answer.as_array() {
        arr.iter()
            .map(|v| v.as_str().map(str::to_owned))
            .collect::<Option<Vec<_>>>()?
    } else {
        return Some(0.0);
    };
    let expected: BTreeSet<_> = expected_ids.iter().collect();
    let given: BTreeSet<_> = actual.iter().collect();
    Some(if expected == given && actual.len() == given.len() {
        1.0
    } else {
        0.0
    })
}

pub fn deterministic_grade(key: &AnswerKey, answer: &Value) -> Option<f64> {
    match key {
        AnswerKey::Choices { ids } => grade_choices(ids, answer),
        AnswerKey::Exact { accepted } => {
            let matched = answer.as_str().is_some_and(|given| {
                accepted
                    .iter()
                    .any(|expected| expected.trim().eq_ignore_ascii_case(given.trim()))
            });
            Some(if matched { 1.0 } else { 0.0 })
        }
        AnswerKey::Rubric { .. } => None,
    }
}

pub fn source(kind: &str) -> Value {
    json!({ "kind": kind })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_question(kind: QuestionKind, choices: Vec<Choice>, answer: AnswerKey) -> Document {
        Document {
            id: "test:q1".into(),
            title: "Sample question".into(),
            summary: String::new(),
            body: "Explain [concept](pathiel:test:c1).".into(),
            tags: vec!["test".into()],
            links: vec![],
            data: Content::Question {
                difficulty: None,
                question_kind: kind,
                choices,
                answer,
                explanation: "Secret explanation".into(),
                targets: vec![Target {
                    item_id: "test:c1".into(),
                    objective_id: None,
                    dimension: Dimension::Application,
                }],
            },
        }
    }

    #[test]
    fn valid_id_enforces_character_set() {
        assert!(valid_id("dl:moe-routing_1.0/a"));
        assert!(!valid_id(""));
        assert!(!valid_id("DL:Upper"));
        assert!(!valid_id("has space"));
    }

    #[test]
    fn check_acyclic_detects_cycles() {
        let ok = vec![("a".into(), "b".into()), ("b".into(), "c".into())];
        assert!(check_acyclic(&ok).is_ok());
        let cyclic = vec![("a".into(), "b".into()), ("b".into(), "a".into())];
        assert!(check_acyclic(&cyclic).is_err());
    }

    #[test]
    fn public_redacts_question_answer_and_explanation() {
        let doc = sample_question(
            QuestionKind::SingleChoice,
            vec![
                Choice {
                    id: "a".into(),
                    text: "A".into(),
                },
                Choice {
                    id: "b".into(),
                    text: "B".into(),
                },
            ],
            AnswerKey::Choices {
                ids: vec!["a".into()],
            },
        );
        assert!(doc.validate().is_ok());
        let public = doc.public();
        assert!(public["data"].get("answer").is_none());
        assert!(public["data"].get("explanation").is_none());
        let refs = doc.references();
        assert!(refs.contains(&Link {
            target_id: "test:c1".into(),
            relation: Relation::Reference
        }));
        assert!(refs.contains(&Link {
            target_id: "test:c1".into(),
            relation: Relation::Assesses
        }));
    }

    #[test]
    fn validates_answer_shapes_and_rubric_criteria() {
        let single = sample_question(
            QuestionKind::SingleChoice,
            vec![
                Choice {
                    id: "a".into(),
                    text: "A".into(),
                },
                Choice {
                    id: "b".into(),
                    text: "B".into(),
                },
            ],
            AnswerKey::Choices {
                ids: vec!["a".into()],
            },
        );
        assert!(validate_answer_for_question(&single, &json!("a")).is_ok());
        assert!(validate_answer_for_question(&single, &json!("z")).is_err());
        assert!(validate_answer_for_question(&single, &json!(["a"])).is_err());

        let rubric = sample_question(
            QuestionKind::Scenario,
            vec![],
            AnswerKey::Rubric {
                criteria: vec![Criterion {
                    id: "mech".into(),
                    description: "Explain mechanism".into(),
                    weight: 2.0,
                }],
                model_answer: "Worked answer".into(),
            },
        );
        assert!(validate_answer_for_question(&rubric, &json!("Reasoned answer")).is_ok());
        assert!(validate_answer_for_question(&rubric, &json!("   ")).is_err());
        assert!(
            validate_rubric_evaluation(
                &rubric,
                0.8,
                &json!([{ "criterion_id": "mech", "score": 0.8 }])
            )
            .is_ok()
        );
        assert!(
            validate_rubric_evaluation(
                &rubric,
                0.8,
                &json!([{ "criterion_id": "unknown", "score": 0.8 }])
            )
            .is_err()
        );
        assert!(
            validate_rubric_evaluation(
                &rubric,
                0.8,
                &json!([{ "criterion_id": "mech", "score": 1.5 }])
            )
            .is_err()
        );
    }

    #[test]
    fn deterministic_grading_handles_choices_exact_and_rubric() {
        let single = AnswerKey::Choices {
            ids: vec!["a".into()],
        };
        assert_eq!(deterministic_grade(&single, &json!("a")), Some(1.0));
        assert_eq!(deterministic_grade(&single, &json!("b")), Some(0.0));

        let multi = AnswerKey::Choices {
            ids: vec!["a".into(), "c".into()],
        };
        assert_eq!(deterministic_grade(&multi, &json!(["c", "a"])), Some(1.0));
        assert_eq!(deterministic_grade(&multi, &json!(["a", "a"])), Some(0.0));

        let exact = AnswerKey::Exact {
            accepted: vec!["Softmax".into()],
        };
        assert_eq!(deterministic_grade(&exact, &json!("  softmax ")), Some(1.0));
        assert_eq!(deterministic_grade(&exact, &json!("sigmoid")), Some(0.0));

        let rubric = AnswerKey::Rubric {
            criteria: vec![Criterion {
                id: "c".into(),
                description: "Explain".into(),
                weight: 1.0,
            }],
            model_answer: "Answer".into(),
        };
        assert_eq!(deterministic_grade(&rubric, &json!("My answer")), None);
    }

    #[test]
    fn lesson_deserializes_legacy_form_and_extracts_widget_and_check_embeds() {
        let legacy: Document = serde_json::from_value(json!({
            "id": "dl:legacy-lesson",
            "title": "Legacy",
            "body": "Plain text",
            "data": { "type": "lesson" }
        }))
        .unwrap();
        assert!(legacy.validate().is_ok());
        assert_eq!(
            serde_json::to_value(&legacy.data).unwrap(),
            json!({"type": "lesson"})
        );

        let interactive = Document {
            id: "dl:oscillation".into(),
            title: "Can a stable optimizer oscillate?".into(),
            summary: "Explore sign vs magnitude".into(),
            body: concat!(
                "Predict before revealing.\n\n",
                ":::reveal Multiplier formula\n",
                "```widget\n",
                "{\"id\":\"dl:opt-lab\",\"props\":{\"lr\":0.9,\"curvature\":2.0},\"height\":380}\n",
                "```\n",
                ":::\n\n",
                "```check\n",
                "dl:oscillation-check\n",
                "```\n"
            )
            .into(),
            tags: vec!["interactive".into(), "microlearning".into()],
            links: vec![],
            data: Content::Lesson {
                assessments: vec!["dl:oscillation-quiz".into()],
                instructional_design: None,
            },
        };
        assert!(interactive.validate().is_ok());
        let refs = interactive.references();
        assert!(refs.contains(&Link {
            target_id: "dl:opt-lab".into(),
            relation: Relation::Embeds
        }));
        assert!(refs.contains(&Link {
            target_id: "dl:oscillation-check".into(),
            relation: Relation::Contains
        }));
        assert!(refs.contains(&Link {
            target_id: "dl:oscillation-quiz".into(),
            relation: Relation::Contains
        }));
        let typed = interactive.typed_references();
        assert!(
            typed
                .iter()
                .any(|(id, k)| id == "dl:opt-lab" && *k == ["widget"])
        );
        assert!(
            typed
                .iter()
                .any(|(id, k)| id == "dl:oscillation-check" && *k == ["assessment"])
        );
        assert!(
            typed
                .iter()
                .any(|(id, k)| id == "dl:oscillation-quiz" && *k == ["assessment"])
        );
    }

    #[test]
    fn widget_validation_and_embed_error_checks() {
        let bad_embed = Document {
            id: "dl:bad-lesson".into(),
            title: "Bad".into(),
            summary: String::new(),
            body: "```widget\n{\"id\":\"dl:w\",\"props\":\"not-an-object\"}\n```".into(),
            tags: vec![],
            links: vec![],
            data: Content::Lesson {
                assessments: vec![],
                instructional_design: None,
            },
        };
        assert!(bad_embed.validate().is_err());

        let widget = Document {
            id: "dl:opt-lab".into(),
            title: "Optimizer lab".into(),
            summary: "Explore quadratic steps".into(),
            body: "Usage:\n```widget\n{\"id\":\"dl:opt-lab\"}\n```".into(),
            tags: vec!["interactive".into()],
            links: vec![],
            data: Content::Widget {
                runtime: "v1".into(),
                source: "export default function W() { return null; }".into(),
                props_schema: Some(json!({"type": "object"})),
                default_props: Some(json!({"lr": 0.5})),
                fallback: "Use the update multiplier m = 1 - eta * lambda.".into(),
            },
        };
        // Widget usage docs may contain example widget fences without self-embedding.
        assert!(widget.validate().is_ok());
        assert!(widget.references().is_empty());
        assert!(widget.search_text().contains("multiplier"));
        assert!(!widget.search_text().contains("export default"));
    }
}
