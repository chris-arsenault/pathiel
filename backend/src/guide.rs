use crate::error::{Error, Result};
use serde_json::{Value, json};

const TOPICS: &[(&str, &str)] = &[
    (
        "overview",
        "Pathiel domain units, workflow loop, and tool map",
    ),
    (
        "authoring",
        "Direct authoring, assessment and question deletion, IDs, collections, revisions, and provenance",
    ),
    (
        "curriculum",
        "Paths, topics, learning objectives, prerequisites, canonical vs. personal branches, and activity",
    ),
    (
        "assessments",
        "7 question kinds, 5 assessment modes, deterministic vs. rubric keys, redaction, and grading",
    ),
    (
        "evidence",
        "Conservative understanding states, 6 proficiency dimensions, sessions, notes, and corrections",
    ),
    (
        "links_and_markdown",
        "Markdown formatting, KaTeX math, Mermaid diagrams, pathiel:<id> links, and typed relations",
    ),
];

fn overview_guide() -> Value {
    json!({
        "topic": "overview",
        "summary": "Pathiel is a shared personal learning environment operating at parity between the web UI and MCP.",
        "available_topics": TOPICS.iter().map(|(k, v)| json!({ "topic": k, "summary": v })).collect::<Vec<_>>(),
        "workflow": [
            "1. Call orient() at session start to see active learning paths, recent sessions, review gaps, pending rubric evaluations, and open questions/gotchas.",
            "2. Use search(), read(id, include_personal=true), and get_path(id) to inspect material and learner context.",
            "3. Write directly in domain units with save_knowledge, save_resource, save_topic, save_path, save_branch, save_question, save_assessment, or transactional batch_save. There are no draft or approval queues.",
            "4. Run assessments with start_assessment / start_review, record_answer, submit_assessment, and evaluate_answer.",
            "5. Persist study outcomes with record_activity, record_session, save_note, and correct_evidence."
        ]
    })
}

fn authoring_guide() -> Value {
    json!({
        "topic": "authoring",
        "summary": "Author and revise canonical educational material directly with single-item precision or transactional batch_save. Canonical library writes require the Author role; regular learners keep full personal notes, progress, assessments, and personal branches.",
        "permissions": "Canonical saves and deletions require the Author role. Inspect orient().actor.can_author before attempting canonical writes.",
        "id_rules": "Lowercase ASCII letters, digits, and - _ . : / (max 200 chars). Use stable namespaced IDs like 'dl:moe-routing', never title-derived slugs.",
        "revision_rules": [
            "Creating a new item: omit expected_revision (or pass null). Creates revision 1.",
            "Updating an existing item: pass expected_revision matching the current revision from read(id). Unchanged content is a no-op.",
            "On revision_conflict, call read(id) to inspect the latest revision and retry."
        ],
        "collection_rules": "The 'collection' field is optional. Existing items keep their collection; new items inherit the collection of matching namespace prefixes (e.g. 'dl:*' -> 'deep-learning') or default to 'library'.",
        "provenance": "Pass rationale, citations, and provider when creating or revising material so every revision records why it changed.",
        "deletion": "Read each ID for its current revision. Unlink assessments from topics and Markdown first. Delete assessments before their questions or include both in one batch. Published references outside the batch stop the entire operation. Deletion reserves the ID and preserves historical attempts. Supply rationale, citations and provider for the deletion record.",
        "writers": {
            "delete_assessment": "Withdraw an assessment by id and expected_revision. Its questions remain published.",
            "delete_question": "Withdraw an unreferenced question by id and expected_revision, including from automatic review.",
            "batch_delete": "Atomically withdraw items with id, kind (question or assessment) and expected_revision on every entry.",
            "save_knowledge": "kind in ['lesson', 'concept', 'term', 'article', 'worked_example']; optional aliases for term.",
            "save_resource": "External paper/lecture/book/video/course/repo with HTTP(S) url, resource_type, authors, publication.",
            "save_topic": "Reusable unit of study with objectives [{id, text}], materials, resources [{resource_id, purpose, core, locator, start_seconds, end_seconds}], assessments, prerequisites, depth.",
            "save_path": "Ordered primary topic IDs, goal, and canonical branches.",
            "save_branch": "Add or update a branch on a path with scope='personal' (learner-only) or scope='canonical' (updates path revision).",
            "save_question": "Reusable question with question_kind, choices, answer key, explanation, and targets.",
            "save_assessment": "Ordered question IDs with mode in ['diagnostic', 'practice', 'quiz', 'test', 'review'].",
            "batch_save": "Atomically saves an array of items where each item has kind ('lesson'|'concept'|'term'|'article'|'worked_example'|'resource'|'topic'|'path'|'question'|'assessment') plus that unit's fields. Cross-references among items in the same batch validate together."
        }
    })
}

fn curriculum_guide() -> Value {
    json!({
        "topic": "curriculum",
        "summary": "Paths sequence topics with advisory progression; branches diverge and optionally rejoin.",
        "rules": [
            "Progression is advisory: learners can skip, jump ahead, or branch without unlocking prerequisites.",
            "Prerequisites are typed links (relation='prerequisite') on topics/concepts and must remain acyclic.",
            "Use save_branch(scope='personal') for a learner-specific remedial or specialization tangent; use scope='canonical' to add/update a shared branch on the path itself.",
            "Branch from_topic and rejoin_topic are optional anchors; anchors must belong to the path and must not appear inside the branch's own topics list.",
            "Record reading/completion state via record_activity(id, event='opened'|'completed'|'skipped'|'bookmarked', path_id?). Activity is tracked separately from demonstrated understanding."
        ]
    })
}

fn assessments_guide() -> Value {
    json!({
        "topic": "assessments",
        "summary": "Revision-pinned assessments with strict answer-key redaction before submission/reveal.",
        "question_kinds": {
            "single_choice": "Requires choices (>=2) and answer {type:'choices', ids:[one_id]}. Learner answer is a choice ID string.",
            "multiple_choice": "Requires choices and answer {type:'choices', ids:[...]}. Learner answer is an array of choice ID strings.",
            "short_answer": "answer {type:'exact', accepted:[...]} (deterministic case-insensitive trimmed match) or {type:'rubric', criteria, model_answer}. Learner answer is a non-empty string.",
            "mathematical|scenario|explanation|practical": "Requires answer {type:'rubric', criteria:[{id, description, weight>0}], model_answer}. Learner answer is a non-empty string."
        },
        "targets": "Every question requires >=1 target: {item_id (topic|concept|term), objective_id (optional; must match an objective on a topic item_id), dimension ('recognition'|'recall'|'explanation'|'application'|'derivation'|'implementation')}.",
        "modes": {
            "diagnostic": "Identify gaps before studying so strong topics can be skipped.",
            "practice": "Immediate deterministic feedback per question; locks each answer once revealed.",
            "quiz": "Topic-level check; feedback and keys revealed on submit_assessment.",
            "test": "Cumulative multi-topic evaluation; feedback and keys revealed on submit_assessment.",
            "review": "Targeted gap practice (launch directly with start_review using gaps, target_ids, or question_ids)."
        },
        "grading": "Deterministic questions grade automatically. Rubric questions are evaluated post-submission via evaluate_answer(score 0..1, feedback, criterion_results:[{criterion_id, score}], source)."
    })
}

fn evidence_guide() -> Value {
    json!({
        "topic": "evidence",
        "summary": "Conservative evidence-based learner modeling that distinguishes exposure from demonstrated mastery.",
        "states": {
            "familiar": "Exposure or self-report without evaluated demonstration.",
            "developing": "Recent difficulty, or success backed only by observation/self-report/recognition/recall.",
            "demonstrated": "Evaluation-backed success (not self_assessment) on explanation, application, derivation, or implementation within 30 days.",
            "review_needed": "Evaluation-backed demonstration older than 30 days."
        },
        "rules": [
            "Never mark a concept mastered merely because you explained it.",
            "Use record_session(title, summary, source, idempotency_key?, notes?, gotchas?, open_questions?, recommendations?, evidence?) to capture tutoring outcomes in one call.",
            "Use save_note to create, edit, resolve, or dismiss an individual note, gotcha, question, or recommendation.",
            "Use correct_evidence(supersedes_id, outcome, detail, source) to supersede inaccurate or stale evidence while preserving history."
        ]
    })
}

fn markdown_guide() -> Value {
    json!({
        "topic": "links_and_markdown",
        "summary": "Rich instructional formatting and typed knowledge links.",
        "markdown": [
            "Use standard GitHub-flavored Markdown (headings, tables, lists, fenced code blocks). Raw HTML is sanitized.",
            "Inline math uses $...$ and display equations use $$...$$ (KaTeX).",
            "Diagrams use fenced ```mermaid blocks; quote labels containing parentheses or brackets.",
            "Internal links use [display text](pathiel:<item-id>); they are automatically projected into relational backlinks and validated on save."
        ],
        "relations": [
            "prerequisite (target must be understood before source; validated acyclic)",
            "related (conceptual connection)",
            "extension (deeper or specialized follow-on)",
            "reference (cites or draws upon target)",
            "progression (recommended sequence)"
        ]
    })
}

pub fn guide(topic: Option<&str>) -> Result<Value> {
    match topic.map(str::trim).filter(|s| !s.is_empty()) {
        None | Some("overview") => Ok(overview_guide()),
        Some("authoring") => Ok(authoring_guide()),
        Some("curriculum") => Ok(curriculum_guide()),
        Some("assessments") => Ok(assessments_guide()),
        Some("evidence") => Ok(evidence_guide()),
        Some("links_and_markdown") => Ok(markdown_guide()),
        Some(other) => Err(Error::Invalid(format!(
            "unknown guide topic '{other}'; valid topics: overview, authoring, curriculum, assessments, evidence, links_and_markdown"
        ))),
    }
}
