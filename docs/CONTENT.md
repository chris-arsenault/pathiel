# Educational content contract

The system, reusable educational content, and personal learning state are distinct. **PostgreSQL is the sole authoritative educational library from the first authored record onward.** Fresh application databases contain schema only — never a checked-in repository curriculum or default seed. JSON packages are a portable transfer/recovery format, not a maintained repository source of truth. Rich bodies are Markdown. The implementation uses immutable JSONB document revisions (with per-revision provenance) plus relational link projections, rather than a table per content subtype.

## Package

```json
{
  "schema_version": 1,
  "id": "example-subject",
  "title": "Example subject",
  "version": "0.1.0",
  "entries": [
    {
      "expected_revision": null,
      "document": {
        "id": "example:concept-a",
        "title": "Concept A",
        "summary": "What this concept covers.",
        "body": "A substantive Markdown explanation.",
        "tags": ["example"],
        "links": [],
        "data": {"type": "concept"}
      }
    }
  ]
}
```

All document IDs are stable globally unique strings (lowercase letters/digits, `-_.:/`, maximum 200 characters). Namespaced IDs are recommended. Do not derive an identity from a title that might change. IDs are owned by their original package and retain their kind. Optional fields may be omitted; serialized exports contain explicit nulls where applicable. The Rust `Document`, `Content`, `Package` and related types in `backend/src/domain.rs` are the initial authoritative implementation of this contract; extend them deliberately when adding capabilities.

## Revisions, provenance, and publication

- Direct saves and `batch_save` update existing documents by ID. Send only changed fields. For example, `save_question({"id":"example:q","prompt":"Revised wording"})` keeps the answer, explanation, choices and targets private to the server during the edit. A prior read is unnecessary. New items still need their full required fields and new batch items need a kind.
- Pathiel merges each edit with the current document under the publication lock and validates the result before publishing. Concurrent edits to different fields compose. For the same field the later unguarded write wins. Each supplied list or answer object replaces that entire field. Use `[]` or `""` to clear optional lists or text. Topic `prerequisites` can be edited independently of other links. Use `save_branch` to edit one named branch by path, scope and branch ID, and null to remove a branch anchor.
- To guard a document edit based on a read, send its positive `expected_revision`. Use explicit null to prevent overwriting a different document at a new ID. Unchanged documents are no-ops. Package imports still require the exported revision for changed documents.
- Pathiel records the authenticated author and operation on every revision. Older requests with `provider`, `rationale` or `citations` still contribute metadata. Authors can leave all three out.
- Publication validates the item or batch, duplicate identities, document-specific constraints, reference existence, selected reference kinds, objective references, branch sequence cycles, and prerequisite cycles. All changed revisions and link projections publish in one transaction.
- Both the web authoring workspace and authenticated MCP agents write directly to PostgreSQL through the same domain-native `Application` operations (`save_knowledge`, `save_resource`, `save_topic`, `save_path`, `save_branch`, `save_question`, `save_assessment`, and transactional `batch_save`) independently of application releases. There is no draft or approval queue.
- Collection/package ownership (`collection`, stored in `content_packages`) is optional on domain writes: when omitted, existing items keep their collection, new items match an existing collection by namespace prefix (e.g. `dl:` → `deep-learning`), or default to `"library"`. Portable JSON package import/export (`POST /api/packages/import`, `GET /api/packages/{id}`) remains available for bulk transfer and backup.
- Omitting a document from a package leaves it unchanged. Authors can explicitly withdraw questions and assessments from publication while preserving revision history.
- Package version is descriptive authoring metadata, not the conflict-control mechanism; per-document expected revision protects concurrent edits.
- To restore into a **new** database from an export, explicitly reset entry `expected_revision` fields to null before import. Current exports carry published revisions only, not full historical database state.
- Personal annotations, assessments, evidence, and sessions are never exported. Authoring export intentionally includes question answer keys; ordinary content and MCP reads redact them. Do not put private notes in canonical content.

## Deleting questions and assessments

Authors use the same operations over MCP and `POST /api/operations/{operation}`.

**Entire collection.** Call `delete_question_bank` with only the exact collection ID.

```json
{"collection":"example-subject"}
```

Pathiel withdraws every published question and assessment owned by that collection, including unused questions. It removes the corresponding IDs from the collection's topic assessment lists in the same transaction. It leaves prose, explicit links and other collections untouched. Any surviving published reference blocks the whole change, including topic edits. The result reports counts in `questions`, `assessments`, `changed` (the sum of those two) and `topics_updated`. Repeating the request on an empty collection returns zero counts.

**Selected items.** Call `delete_question` or `delete_assessment` with an ID, or `batch_delete` with distinct items. A single assessment withdrawal leaves its questions published. These operations require the author to remove outside links first.

```json
{"items":[{"kind":"assessment","id":"example:quiz"},{"kind":"question","id":"example:question"}]}
```

No preliminary reads are required. To guard a particular item, include its positive `expected_revision`. A missing item, wrong kind, stale revision or surviving reference rejects the transaction. A `content_in_use` conflict lists up to 25 source and target pairs. Successful selected withdrawals return `deleted` IDs and the `changed` count.

Pathiel records the author, operation, time and withdrawn revision. Withdrawal removes content from the library, exports, new attempts and review selection. Existing stored attempts retain the original revisions for grading and feedback. Anonymous practice cannot submit new answers against withdrawn questions. Use fresh IDs for replacements.

## Content forms

Common fields: `id`, `title`, `summary`, `body`, `tags`, `links`, `data`.

| `data.type` | Type-specific fields |
|---|---|
| `path` | `goal`, `primary` (ordered topic IDs), `branches` |
| `topic` | `objectives` (stable ID + text), `materials` (IDs), `resources` (associations), `assessments` (IDs), `depth` |
| `lesson` | common rich content fields + optional `assessments` (IDs) |
| `concept`, `article`, `worked_example` | common rich content fields |
| `term` | `aliases` |
| `resource` | `url` (HTTP/S), `resource_type`, `authors`, `publication` |
| `question` | `question_kind`, `choices`, `answer`, `explanation`, `targets`, optional `difficulty` |
| `assessment` | `mode`, ordered `questions`, `draws`, `shuffle` |
| `widget` | `runtime` (`v1`), `source` (TSX), optional `props_schema`, optional `default_props`, `fallback` (Markdown) |

The `body` can include headings, tables, lists, fenced code, KaTeX math (`$...$`, `$$...$$`), Mermaid diagrams, images, fenced ```` ```widget ```` embeds (`{"id":"ns:widget","props":{...},"caption":"...","height":360}` or a bare widget ID), fenced ```` ```check ```` assessment launchers (`{"id":"ns:check","title":"..."}` or a bare assessment ID), and advisory progressive-disclosure blocks (`:::reveal Title` ... `:::`). `pathiel:<id>` Markdown links reference stable internal identities, e.g. `[Gradient signals](pathiel:dl:gradient-signals)`. Raw HTML is not enabled. External resource links are separate reusable records. The initial renderer uses a YouTube no-cookie iframe for supported URLs, otherwise opens original sources. Asset management and source citation formatting remain extensible.

Explicit links are `{ "target_id": "namespace:entry", "relation": "prerequisite" }`. Relations: `prerequisite` (source depends on target), `related`, `extension`, `reference`, `contains`, `progression`, `assesses`, `embeds`. Content references, embedded widgets/checks, and recognized internal Markdown links are projected to relational link rows for navigation/backlinks and deletion protection. Path progression is represented by ordered topic sequences and branch anchors; it is not equivalent to prerequisites.

### Branch example

```json
{
  "id": "specialization",
  "title": "Specialization",
  "description": "Why to follow this branch",
  "from_topic": "example:foundations",
  "topics": ["example:advanced-a", "example:advanced-b"],
  "rejoin_topic": "example:capstone"
}
```

Branch anchors are optional. Canonical branches are authored in paths; accepted personal proposals are separate per-learner overlays. Topic identities can be reused across paths, branches, materials and references. Learners may skip or explore in any order.

### Resource association

```json
{
  "resource_id": "example:lecture",
  "purpose": "What you should learn from this source",
  "core": true,
  "locator": "Chapter 3 or relevant segment",
  "start_seconds": 120,
  "end_seconds": 420
}
```

Associations carry purpose and selection separately from the resource's citation metadata.

### Assessments

Question kinds: `single_choice`, `multiple_choice`, `short_answer`, `mathematical`, `scenario`, `explanation`, `practical`. Answer keys are tagged objects:

- `{ "type": "choices", "ids": ["a", "c"] }` using stable choice IDs and `{ "id": "a", "text": "Markdown choice" }` records.
- `{ "type": "exact", "accepted": ["one accepted response", "another"] }` for short answer (case-insensitive, trimmed exact comparison; not semantic grading).
- `{ "type": "rubric", "criteria": [{"id":"mechanism","description":"Explain the mechanism","weight":2}], "model_answer": "A worked explanation." }` for free-form responses.

Targets attach evidence to a concept/term/topic, optionally a topic objective, and a dimension: `recognition`, `recall`, `explanation`, `application`, `derivation`, `implementation`.

```json
{"item_id":"example:topic","objective_id":"explain-mechanism","dimension":"application"}
```

Assessment modes: diagnostic, practice, quiz, test, review. Each attempt pins the published assessment and every question revision at start. Deterministic grading occurs at submit (or after answering in practice/review). Practice/review answers lock once revealed. Rubric evaluation is separate, post-submission, with self-assessment or tutor provenance. Do not treat all evidence as equivalent. The current rule-based learner profile is an initial heuristic, not a validated psychometric model.

### Question banks and draws

A question belongs to one collection and can appear in many assessments. Authors may assign `foundational`, `intermediate`, `advanced` or `expert` difficulty independently of the skill being tested. An unrated question matches draws without a difficulty filter. Search with `kind="question"` and optional `collection`, `tag` and `difficulty` to inspect the bank without revealing answers.

Use `save_question` and `save_assessment` with only the ID and changed fields, or send both edits together through `batch_save`. For example, the following request updates a question and configures an existing assessment for ten questions per attempt.

```json
{
  "items": [
    {"id":"example:q","tags":["core","mechanisms"],"difficulty":"advanced"},
    {
      "id":"example:quiz",
      "questions":["example:anchor"],
      "draws":[
        {"count":3,"difficulty":"foundational"},
        {"count":4,"difficulty":"intermediate","target_id":"example:topic"},
        {"count":2,"difficulty":"advanced","tags":["core","mechanisms"]}
      ],
      "shuffle":true
    }
  ]
}
```

- Each draw takes a positive `count` from the assessment's collection. A nonempty `question_ids` list overrides the collection with a handpicked pool. These explicit references block withdrawal until removed.
- Tags use exact matches and all must be present. A target filter can specify `target_id` (topic, concept or term), `objective_id` (requires that topic) and `dimension`. One question target must meet all supplied target conditions.
- `selection` defaults to `random`. Use `review` for unseen questions first, then the lowest latest scores for this learner, with random tie breaks. Anonymous previews use random selection.
- Pathiel reserves the fixed list, then fills every draw without duplicates. Overlapping pools can exchange assignments to meet quotas. With `shuffle` omitted on creation or false, fixed questions retain their order and draws follow in the order specified. True mixes all selected questions.
- Availability is checked at the start of every attempt against current publications. If a draw falls short, the operation returns `insufficient_questions` with its one-based draw number, requested count and available count. No partial attempt is saved. Adding or retagging questions can fill the pool for the next attempt.
- Omitted patch fields keep their values, including hidden answer keys. Supplied lists replace the whole field. Use `difficulty: null` to clear a rating. Use `questions: []` to switch to draws only, or `draws: []` to keep only fixed questions. At least one fixed question or draw is required.

### Author and learner profiles

Authors switch between **Learner** and **Author** in the sidebar using the same sign-in. Learner opens the study workspace with normal assessment reveal rules. Author opens the editor, including question keys and explanations. The switch returns to the last page used in each profile during this visit.

The same MCP connection supports both tasks. Ordinary `read`, search and attempts keep their existing redaction rules. Authors can use `read_questions` over MCP or HTTP to review questions without creating attempts or learner evidence.

To request an independent review, start a fresh conversation with the same author account and say **“Blind review the [topic] question bank.”** MCP directs the reviewer to `guide(topic="blind_review")` before opening learner context. The guide also appears in `guide(topic="assessments")`.

| Review step | Example arguments to `read_questions` |
|---|---|
| Solve independently before seeing choices | `{"collection":"example","target_id":"example:topic","include_choices":false}` |
| Check choices with keys hidden | `{"question_ids":["example:q1","example:q2"]}` |
| Compare against keys, explanations and targets | `{"question_ids":["example:q1","example:q2"],"include_answers":true}` |

Send up to 100 distinct published question IDs in order, or a collection with optional target ID and zero-based offset for pages of 100. Each result includes its ID and revision. Check that revisions still match before comparing. Visibility applies to this call only.

Apply the cover-the-options test to every prompt before reading choices. Record each independent answer, supporting justification, assumptions and verification results. Then check every option and report whether exactly one, none or several are defensible. Commit the entire bank's findings in the review conversation or a private local file before requesting any keys. Preserve the original record and investigate disagreements with independent evidence. Never decide by majority vote. Report accept, revise or reject with reasons and summarize capability coverage. Keep this independent record private. Prior reviews can reveal answers. Only consult them after completing independent findings and key comparisons for the entire bank.

### Shared question reviews

Authors use `submit_question_review` to share final feedback with future authors. A batch can span topics and collections without an assessment. Include each question once at the exact revision inspected. Give a reason for each decision and use optional batch notes for patterns and gaps. Omit private conversation and learner details.

```json
{
  "notes": "The scenarios test application well. Add a question that asks learners to justify their assumptions.",
  "items": [
    {"question_id":"example:q1","revision":3,"disposition":"accept","notes":"The prompt is self-contained and only one choice matches the independent solution."},
    {"question_id":"example:q2","revision":1,"disposition":"revise","notes":"Two choices work under different rounding rules. Specify precision in the prompt."}
  ]
}
```

The server records the signed-in author and time. An optional `reviewer` label can identify the agent. The whole batch saves together and returns a `review_id` and count. Reviews leave publication, learner history and package exports unchanged.

Before writing questions, call `get_question_reviews` with `target_id` or `collection`. Read the batch notes and individual findings for successful designs, recurring mistakes and coverage gaps. Before editing, also query `question_ids` alone so earlier targets are included. Check whether a problem still applies by comparing `revision` with `current_revision` (null for withdrawn questions).

Filters intersect. A topic matches the targets on the reviewed revision. Results group matching findings by review with the newest reviews first. Use `review_id` alone to retrieve a full batch. Page by increasing `offset` by `limit` (1–100, default 100) until fewer findings are returned. Count individual findings across groups. Only authors can submit or retrieve reviews.

## External tutoring and agent parity

Pathiel's MCP surface operates at full parity with the web application over the same domain units:

- **Orientation & JIT guidance**: Call `orient` at session start for active paths, recent sessions, review gaps, pending rubric evaluations, and open questions/gotchas. Call `guide(topic?)` on demand for detailed authoring, curriculum, assessment, or evidence rules.
- **Reading & discovery**: Use `search`, `read(id)` and `get_path(id)`. Search supports collection filtering and pages of up to 200 items using `offset`. Only authors can explicitly search with `kind="question"` for IDs, collections, titles and revisions. Ordinary reads redact answer keys. Request `include_personal=true` for related summaries, notes, understanding and provenance.
- **Direct domain authoring**: Use `save_knowledge`, `save_resource`, `save_topic`, `save_path`, `save_branch` (`scope: "personal" | "canonical"`), `save_question`, `save_assessment`, or transactional `batch_save` for multi-item updates. Pathiel handles publication history automatically.
- **Assessments & learner memory**: Use `start_assessment`, `start_review`, `get_attempt`, `list_attempts`, `record_answer`, `submit_assessment`, `evaluate_answer`, `record_activity`, `record_session` (optional `idempotency_key`), `save_note`, `correct_evidence`, and `get_learner_profile`. Use actual conversation provenance and concrete outcomes, never invented learner performance.

A session needs only a title. Each observation needs `target_id` and `detail`. Without further classification it records exposure (`familiar`) in the `general` category, separate from assessed skills. Add `outcome` for difficulty or success, and a dimension and objective if known. `correct_evidence` accepts the original `supersedes_id` and corrected `detail`, with optional `outcome`.

MCP defaults to tutor observations and tutor grading. HTTP defaults to self-reports and self-assessments. Pass `source` when the actual source differs or to retain references. For rubric grading, supply `score` and `feedback` inside `evaluation`. Criterion scores are optional.

Example `record_session` payload


```json
{
  "title": "A discussion of competing objectives",
  "summary": "Distinguished gradient magnitude from direction.",
  "gotchas": [{"target_id": "dl:multitask-interference", "title": "Gradient direction", "body": "Local gradient conflict does not prove global incompatibility."}],
  "evidence": [{"target_id": "dl:multitask-interference", "outcome": "difficulty", "detail": "Confused the sign of the first-order change; revisit the derivation."}]
}
```
