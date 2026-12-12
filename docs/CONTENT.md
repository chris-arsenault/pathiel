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

- A new document is revision 1; omit `expected_revision` or use null. Existing unchanged documents do not create new revisions.
- An edited existing document must supply its current revision as `expected_revision`. Stale edits fail atomically. Export includes the revision to use as the base for editing.
- Every published revision records `provenance` (`actor`, `kind`, optional `provider`, `rationale`, `citations`, `draft_id`) on `content_revisions`.
- Publication validates the package or draft bundle, duplicate identities, document-specific constraints, reference existence, selected reference kinds, objective references, branch sequence cycles, and prerequisite cycles. All changed revisions and link projections publish in one transaction.
- Authorized authoring agents and the web authoring workspace publish directly to PostgreSQL through the shared content service (`POST /api/packages/import` or `POST /api/drafts/{id}/publish`) independently of application releases.
- An omitted document is not deleted. No content deletion is supplied in this implementation; this prevents accidental removal of referenced educational history.
- Package version is descriptive authoring metadata, not the conflict-control mechanism; per-document expected revision protects concurrent edits.
- To restore into a **new** database from an export, explicitly reset entry `expected_revision` fields to null before import. Current exports carry published revisions only, not full historical database state.
- Personal annotations, assessments, evidence, and sessions are never exported. Authoring export intentionally includes question answer keys; ordinary content and MCP reads redact them. Do not put private notes in canonical content.

## Content forms

Common fields: `id`, `title`, `summary`, `body`, `tags`, `links`, `data`.

| `data.type` | Type-specific fields |
|---|---|
| `path` | `goal`, `primary` (ordered topic IDs), `branches` |
| `topic` | `objectives` (stable ID + text), `materials` (IDs), `resources` (associations), `assessments` (IDs), `depth` |
| `lesson`, `concept`, `article`, `worked_example` | common rich content fields |
| `term` | `aliases` |
| `resource` | `url` (HTTP/S), `resource_type`, `authors`, `publication` |
| `question` | `question_kind`, `choices`, `answer`, `explanation`, `targets` |
| `assessment` | `mode`, ordered `questions` |

The `body` can include headings, tables, lists, fenced code, KaTeX math (`$...$`, `$$...$$`), Mermaid diagrams and images. `pathiel:<id>` Markdown links reference stable internal identities, e.g. `[Gradient signals](pathiel:dl:gradient-signals)`. Raw HTML is not enabled. External resource links are separate reusable records. The initial renderer uses a YouTube no-cookie iframe for supported URLs, otherwise opens original sources. Asset management and source citation formatting remain extensible.

Explicit links are `{ "target_id": "namespace:entry", "relation": "prerequisite" }`. Relations: `prerequisite` (source depends on target), `related`, `extension`, `reference`, `contains`, `progression`, `assesses`. Content references and recognized internal Markdown links are projected to relational link rows for navigation/backlinks. Path progression is represented by ordered topic sequences and branch anchors; it is not equivalent to prerequisites.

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

## External tutoring

The MCP `record_learning_session` operation takes a title, summary, source, artifacts and evidence. Use the actual conversation's provenance and concrete outcomes, not invented learner performance. The current tool schemas are defined in `backend/src/mcp.rs` and the application boundary in `backend/src/application.rs`.

Example (illustrative, not actual learner history):

```json
{
  "title": "A discussion of competing objectives",
  "summary": "Distinguished gradient magnitude from direction.",
  "source": {"kind": "tutor_observation", "provider": "ChatGPT", "reference": "conversation reference when available"},
  "artifacts": [{"target_id":"dl:gradient-interference", "kind":"gotcha", "title":"Gradient direction", "body":"Local gradient conflict does not prove global incompatibility.", "payload":{}}],
  "evidence": [{"target_id":"dl:gradient-interference", "objective_id":"local", "outcome":"difficulty", "dimension":"derivation", "detail":"Learner confused the sign of the first-order change; revisit the derivation."}]
}
```

An agent may propose a single canonical entry through `propose_content` or a linked multi-document bundle (lessons, concepts, resources, questions, assessments, and an optional branch proposal) through `propose_content_bundle`, or propose a personal curriculum branch through `propose_path_change`. Proposals are staged as private drafts linked to every affected content ID so they surface in context while studying, without mutating canonical knowledge. The web authoring workspace reviews and publishes an entire draft bundle atomically in one explicit batch operation (`POST /api/drafts/{id}/publish`), recording provenance and marking the draft accepted. Canonical publishing, authoring export, and direct branch acceptance remain deliberately excluded from MCP tutor tools.
