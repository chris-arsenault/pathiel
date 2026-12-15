# 0008 — Keep a lesson's instructional design in the lesson

- Status: Accepted
- Date: 2026-12-15

## Context

A lesson's `teaches` links say which concepts it covers, and topic objectives say what the learner should be able to do. Neither says how the lesson will teach each concept. Most lessons are written by assistants, and an author who is asked for no plan can go from a concept's name straight to its formula. The plan has to be something an author must state, another author can read, and a learner never receives.

How a concept is taught depends on the lesson. The same concept gets a different treatment in another course.

## Decision

A lesson document carries an author-only `instructional_design`: one premise for the lesson and one teaching intention for each concept it teaches. Each intention answers the same fixed questions. Publication checks that a design plans exactly the concepts the lesson teaches and leaves no question unanswered. It does not judge the answers.

A new lesson needs a design, and an edit cannot remove one. A lesson published without a design stays editable and importable as it is.

[One module](../../backend/src/instructional_design.rs) holds the questions, the checks and the guide. The [web form](../../frontend/src/InstructionalDesignEditor.tsx) reads the same questions from a [shared list](../../frontend/src/instructionalDesign.spec.json).

## Alternatives considered

- **Fields on the `teaches` link** put each intention on the relationship it describes. Links are public, are copied into the link index and are returned by several reads, so every one of those would need to hide the fields.
- **Fields on the concept** give one treatment per concept. A concept taught in two lessons needs two.
- **A separate record per lesson** keeps the plan out of the document, but gives it a revision history of its own. A lesson revision could then no longer be read beside the plan it was written against.
- **Guidance text alone** asks authors to plan without recording the plan. Nothing can then be checked against the lesson's concepts, and a later author cannot review the lesson against it.
- **A design on every lesson, checked on every save,** is the stricter rule. It refuses any edit or import of a lesson published earlier until someone writes a design for it after the fact.

## Consequences

Each lesson revision keeps the design it was written against, and a change to the design alone is a new revision. An author who changes a lesson's concepts changes its design in the same save. Lessons published earlier have no design until an author adds one, and nothing lists them. The design travels in package exports with answer keys and path emphasis, and every learner and public read removes it. A check on structure cannot tell a considered answer from a filled box: the review of a lesson against its design is the author's.
