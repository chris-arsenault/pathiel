# Assessments and question review

Authors can switch between **Learner** and **Author** in the sidebar without signing in again. Each view remembers the last page visited during the session. The switch changes the workspace. The server checks permissions using the same account on HTTP and MCP.

| Task | Start here | What persists |
| --- | --- | --- |
| Study a published assessment | Learner view or `start_assessment` | A signed-in learner's attempt, answers, evaluations and evidence |
| Practice while signed out | Open an assessment in the browser | Local browser history |
| Write or revise questions | [Consult author feedback](#shared-question-reviews), then open the Author view or use MCP | Published revisions |
| Independently check a bank | [Start a fresh review](#blind-review) | Private working notes and a shared final author review |

## Write a question

Start with the capability the learner needs to demonstrate. Read the topic's objectives, the associated teaching material and prior reviews. Use `search` with `kind="question"` to see the existing coverage, difficulty and targets without opening answer keys. Use `guide(topic='assessments')` for the exact authoring and grading contracts.

- Write a self-contained prompt. For choice items, solve it before preparing the options. Give each distractor a plausible mistaken line of reasoning and explain where it fails.
- Use stable choice IDs for single and multiple selection. For short answers, exact matching trims whitespace and ignores case. Use a rubric when several explanations are valid.
- For mathematical, scenario, explanation and practical questions, provide a model response and weighted criteria covering each requested deliverable. Allow alternative valid solutions.
- Target a topic, concept or term. Identify a topic objective where applicable. Choose the dimension supported by the response. Recognizing a derivation and producing one are different tasks.

Use `save_question` or `batch_save` with [partial edits](CONTENT.md#publishing-edits). Difficulty is independent of the evidence dimension. Clear a rating with `difficulty: null`.

## Compose an assessment

An assessment can combine fixed questions with draws. This `batch_save` example edits an existing question and quiz. The quiz keeps an anchor question and draws others from the bank.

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

[Composition](../backend/src/composition.rs) reserves fixed questions first. It fills the draws without duplicates, reassigning candidates between overlapping pools where necessary. Without shuffling, the fixed list comes first and draws follow in order. Keep at least one source when replacing lists.

A draw uses the assessment's collection unless it names an explicit pool of question IDs. All requested tags must match. A difficulty filter excludes unrated items. A single question target must satisfy all requested target conditions. An objective filter needs its topic. To reserve material for tests, keep it outside every practice pool, including broad draws.

Random selection is the default. Review selection favors unseen questions, then the lowest latest scores for that learner, with random tie breaks. Anonymous previews use random selection. At launch, `insufficient_questions` identifies a draw that cannot be filled. Adjust its pool or quota and retry. The failed launch leaves the learner's history unchanged.

## Take and grade an assessment

Each saved attempt pins the assessment, questions, revisions and order at launch. Later edits and withdrawals preserve those records. Anonymous practice uses browser storage and sends answers for checking against the selected revision. A withdrawn question is unavailable for new anonymous checks.

Question targets follow the same reveal timing as answer keys. Learner reads hide the assessment's composition and individual mappings. After reveal, results use the pinned targets to find [current concept relationships](CONTENT.md#concept-relationships) and relevant section material. A topic objective can lead to several concepts. Its evidence stays on the assessed objective. Direct concept evidence comes from the existing concept targets.

Practice and review reveal feedback after each answer and lock that response. Diagnostic, quiz and test attempts reveal keys on submission. Deterministic grading uses the stored key. After submission, use `evaluate_answer` for rubric scores and feedback, optionally with criterion scores. See [tutoring](tutoring.md) for source attribution.

## Blind review

Start a fresh conversation under the same author account with **“Blind review the [topic] question bank.”** Call `guide(topic='blind_review')` first. Skip `orient()`, the authoring conversation, learner records and previous reviews. If the reviewer has seen a solution, use a fresh context for that item.

Use `read_questions` for each pass. Visibility applies to that call only. To find a bank by topic, search for the topic and use its collection and ID in the prompt-only request. For example, send `{"collection":"example","target_id":"example:topic","include_choices":false}`. Advance `offset` by the page size shown in the tool schema. For a whole collection, omit the topic filter.

Inventory the requested IDs and revisions across all pages. Reconcile the count with the requested scope. The following examples show the order for a two-question batch.

| Pass | Example arguments | What to record |
| --- | --- | --- |
| Prompts | `{"question_ids":["example:q1","example:q2"],"include_choices":false}` | Apply the cover-the-options test. Write the independent solution, justification, assumptions and verification result. Identify any missing information. |
| Choices | `{"question_ids":["example:q1","example:q2"]}` | Check each option. Identify whether exactly one, none or several are defensible. For multiple selection, give the complete set. Flag wording cues and ambiguous alternatives. |
| Keys | `{"question_ids":["example:q1","example:q2"],"include_answers":true}` | Compare each frozen solution with the key, explanation and rubric. Verify IDs and revisions before comparing. |

**Commit the first two passes for the entire bank before requesting any keys.** Keep the original record in the review conversation or a private local file. Set changed questions aside for a fresh review. Investigate disagreements with calculations, counterexamples or authoritative evidence. A majority vote cannot establish correctness. Check alignment, difficulty, feedback quality and coverage separately.

Only after completing the independent findings and key comparisons may the reviewer consult prior feedback. Keep it distinct from the independent judgment. Submit the final review below. See [ADR 0003](adr/0003-question-review.md) for the disclosure model.

## Shared question reviews

Use `submit_question_review` to save a batch spanning any topics or collections. Include each question once at the revision examined. Give an accept, revise or reject decision with concrete reasons. Add batch notes on successful designs, recurring mistakes and missing capabilities. Keep private conversations and learner details out of shared notes.

```json
{
  "notes": "The scenarios test application well. Add a question that asks learners to justify their assumptions.",
  "items": [
    {"question_id":"example:q1","revision":3,"disposition":"accept","notes":"The prompt is self-contained and only one choice matches the independent solution."},
    {"question_id":"example:q2","revision":1,"disposition":"revise","notes":"Two choices work under different rounding rules. Specify precision in the prompt."}
  ]
}
```

The server records the signed-in author and time. An optional `reviewer` label identifies the reviewing agent. The entire batch saves together and returns a review ID and count. Reviews leave publication, learner history and package exports unchanged.

Before writing questions, call `get_question_reviews` with a topic's `target_id` or a `collection`. Before revising, also query `question_ids` alone to include earlier targets. Read both batch and item notes. Check `revision` against `current_revision`, which is null for a withdrawn item. Verify whether the feedback still applies.

Filters intersect. Topic matches use the reviewed revision. Results group matching findings by review, newest first. Use `review_id` alone to retrieve a batch. Page by increasing `offset` by `limit` until a short page. Count individual findings across groups. Only authors can submit or retrieve reviews.
