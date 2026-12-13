use crate::error::{Error, Result};
use serde_json::{Value, json};

const TOPICS: &[(&str, &str)] = &[
    (
        "overview",
        "Pathiel domain units, workflow loop, and tool map",
    ),
    (
        "authoring",
        "Save material, manage collections and remove questions or assessments",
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
        "blind_study",
        "Independent question verification, staged disclosure and author findings",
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
        "workspaces":"Default MCP supports both roles with redacted reads. Limit a connection to /mcp?mode=learner for learning or /mcp?mode=author for shared content. For independent review see guide(topic='blind_study').",
        "workflow": [
            "1. Call orient() at session start to see active learning paths, recent sessions, review gaps, pending rubric evaluations, and open questions/gotchas.",
            "2. Use search(), read(id) and get_path(id). Add include_personal=true to read for notes and understanding.",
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
        "saving": "To edit, send id and changed fields only, including in batch_save. Omitted fields and hidden answer keys are preserved. Supplied lists and answer objects replace the entire field. Clear optional text with an empty string or a list with []. Topic prerequisites are independent from other links. Use expected_revision to reject concurrent edits or null for a new ID. Attribution and history are automatic.",
        "creating": "New documents need a title. Supply kind for save_knowledge and new batch items. Resources need url and resource_type, paths need goal and primary, assessments need mode and at least one fixed question or draw. Questions need prompt, question_kind, answer and targets. See guide(topic='assessments') for choices and grading.",
        "collection_rules": "Existing items keep their collection. New items use collection, an existing ID namespace, or library.",
        "questions": "Authors can search(kind='question', collection=..., tag=..., difficulty=...) for IDs, titles, tags, difficulty, targets, kind and revisions. Advance offset by 200 for another page. No answer keys are returned. Only use read_for_authoring(id) when deliberately inspecting the full key and feedback. For independent validation see guide(topic='blind_study').",
        "deletion": "No prior reads required. Use delete_question_bank for an entire collection or batch_delete for selected items. Outside references block the transaction. Historical attempts remain intact and withdrawn IDs stay reserved.",
        "writers": {
            "delete_question_bank": "Pass only collection. Removes all published questions and assessments in that collection, unlinking its topics' assessment lists. Markdown and other references must be edited separately.",
            "delete_assessment": "Remove a quiz by id. Its questions stay published.",
            "delete_question": "Remove an unused question by id.",
            "batch_delete": "Remove selected questions and assessments together. Each item takes id, kind and optional expected_revision.",
            "save_knowledge": "kind in ['lesson', 'concept', 'term', 'article', 'worked_example']; optional aliases for term.",
            "save_resource": "External paper/lecture/book/video/course/repo with HTTP(S) url, resource_type, authors, publication.",
            "save_topic": "Reusable unit of study with objectives [{id, text}], materials, resources [{resource_id, purpose, core, locator, start_seconds, end_seconds}], assessments, prerequisites, depth.",
            "save_path": "Ordered primary topic IDs, goal, and canonical branches.",
            "save_branch": "Add or update a branch on a path with scope='personal' (learner-only) or scope='canonical' (updates path revision).",
            "save_question": "Patch tags and difficulty by ID without resending the prompt or key. Difficulty is foundational, intermediate, advanced, expert, or null for unrated.",
            "save_assessment": "Combine fixed questions with draws and optional shuffle. See guide(topic='assessments') for selection rules and patch examples.",
            "batch_save": "Mix new items (id, kind, title and required fields) with edits (id and changed fields). Cross-references validate together."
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
        "composition": {
            "order":"Fixed questions come first, then draws in order. shuffle=true mixes the whole result. Each attempt freezes its own selection, order and revisions.",
            "pool":"Each draw takes a positive count from published questions in this assessment's collection. Supply question_ids to use a handpicked pool instead. Fixed and drawn questions cannot repeat.",
            "filters":"All supplied tags must match. Optional difficulty is foundational, intermediate, advanced or expert. Optional target_id, objective_id and dimension must match the same target. objective_id requires target_id.",
            "selection":"random by default. review prefers unseen questions, then lowest recent scores, breaking ties randomly. Anonymous review draws are random.",
            "shortage":"If the quotas cannot all be filled at launch, insufficient_questions identifies the draw and available count. No partial attempt is created."
        },
        "patch_examples":{
            "save_question":{"id":"example:q","tags":["mechanisms"],"difficulty":"advanced"},
            "save_assessment":{"id":"example:quiz","draws":[{"count":2,"tags":["mechanisms"],"difficulty":"advanced"},{"count":3,"selection":"review"}],"shuffle":true},
            "batch_save":{"items":[{"id":"example:q","difficulty":null},{"id":"example:quiz","shuffle":false}]},
            "rules":"Only send changed fields. Supplied lists replace those lists. Send questions:[] to remove all fixed questions or draws:[] to remove draws. Keep at least one source."
        },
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
        "grading": "Deterministic questions grade automatically. Grade a submitted rubric answer with evaluation {score, feedback}. Optional criterion_results contain {criterion_id, score}. MCP assumes tutor grading. Set source.kind=self_assessment for learner ratings."
    })
}

fn blind_study_guide() -> Value {
    json!({
        "topic":"blind_study",
        "purpose":"Validate content independently. This never creates attempts, grades, learner evidence or changes to published questions.",
        "setup":"An author calls start_blind_study with collection and optional target_id, distinct question_ids, or assessment_id for one resolved form without learner history. Use list_blind_studies to resume. Start a fresh conversation with only /mcp?mode=blind&study_id=<uuid> under the same author identity. Never pass earlier discussion, keys or author context.",
        "loop":"Call get_blind_study(study_id) for the next page, then commit_blind_review(study_id, stage, items) for one or more unfinished numbers. Writes are atomic and permanent. Skip already populated fields. All items advance together. Offset is zero-based, number is one-based. Limit defaults to 10, maximum 50.",
        "solve":"Supply number, answer (text), reasoning (concise derivation or supporting evidence), assumptions (explicitly state if none). Solve the prompt before seeing choices. Document missing information instead of guessing.",
        "inspect":"Supply number, positions (all defensible one-based choices, [] for none or free response), verification (independent method and concrete result), findings and capability (specific skill). Check every option, alternate interpretations, uniqueness, cues, distractor plausibility, depth and difficulty. Reproduce calculations, seek counterexamples or cite a proof. Examples alone cannot establish a universal claim.",
        "reconcile":"Only now inspect document.data.answer, explanation and targets. matches_key compares positions or exact text, null means manual rubric comparison. Investigate disagreements. Supply number, disposition (accept, revise, reject), rationale with evidence, feedback quality, alignment and suggested correction. Agreement alone does not validate the question.",
        "bank":"After inspection, read offset=0 for coverage across the whole bank grouped by exact capability and targets. Compare against objectives and supporting material. Report gaps, duplicated reasoning, disagreements and actions. Use a separate author workspace to verify references and apply agreed fixes with expected_revision. Never infer learner proficiency or population difficulty from a review."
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
            "Use record_session with title and any summary, notes, gotchas, open_questions, recommendations or evidence. For an observation supply target_id and detail. This records exposure only. Add outcome for success or difficulty and dimension when known. MCP attributes observations to the tutor unless source is provided.",
            "Use save_note to create, edit, resolve, or dismiss an individual note, gotcha, question, or recommendation.",
            "Use correct_evidence with supersedes_id and detail to replace an inaccurate observation. Supply outcome to classify the correction."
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
        Some("blind_study") => Ok(blind_study_guide()),
        Some("evidence") => Ok(evidence_guide()),
        Some("links_and_markdown") => Ok(markdown_guide()),
        Some(other) => Err(Error::Invalid(format!(
            "unknown guide topic '{other}'; valid topics: overview, authoring, curriculum, assessments, blind_study, evidence, links_and_markdown"
        ))),
    }
}
