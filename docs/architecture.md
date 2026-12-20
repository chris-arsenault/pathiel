# How Pathiel works

Pathiel lets a learner follow a course, take a detour, and return with a record of what they learned. Pathiel stores the material and learning history so the learner can continue with a different tutor in the next session.

## What persists

| Area | What it owns | How to use it |
| --- | --- | --- |
| Application | Rendering, validation, authorization, grading and review rules | Change behavior in the shared services and their clients. |
| Library | Paths, topics, explanations, resources, questions, assessments and widgets | Publish content under stable IDs in PostgreSQL. A new subject uses the same document types. |
| Files | Images and other larger files that documents link to | Upload through `create_upload` and link the public address. Files live in the media bucket and are read through CloudFront. |
| Learner | Progress, personal branches, notes, attempts, feedback and evidence | Save observations against the signed-in learner and the material they concern. |
| Author feedback | Shared findings and batch notes | Check the reviewed revision against the current one before applying feedback. |

## From request to storage

```mermaid
flowchart LR
    Web[Web workspace] --> HTTP[HTTP operations]
    Tutor[External assistant] --> MCP[MCP tools]
    HTTP --> App[Rust Application]
    MCP --> App
    App --> Store[Content, assessment and learner services]
    Store --> PG[(PostgreSQL)]
    Packages[CLI and HTTP package transfer] --> Store
```

The local Axum server and hosted Lambda adapter dispatch operations to [Application](../backend/src/application.rs). The [MCP adapter](../backend/src/mcp.rs) advertises tools by role and invokes the same operations. The application checks the actor on each call. A domain error provides a code and a suggested recovery action. See [ADR 0002](adr/0002-shared-operations.md).

### A library item through time

1. A save resolves the collection and stable identity. The publication transaction validates the resulting documents and references together.
2. A changed item gets a new immutable revision with attribution, a search vector and typed links. The published view selects the current revision.
3. Readers follow stable IDs to current material. Attempts and author reviews point to specific revisions. A new explanation can reach readers while an open attempt keeps its original grading context.
4. Withdrawal clears the published revision and preserves history. The database maintains the reserved ID. See [ADR 0001](adr/0001-library-revisions.md) and the [content contract](CONTENT.md).

## Following a path

Pathiel is the primary learning surface, with external lectures, videos and books serving as supplemental learning. A path recommends an order through reusable topics, and each topic sequences fuller, self-contained lessons (linking prerequisites rather than re-teaching prior fields from the ground up). The outline and graph show the primary route, branches and return points. Learners can skip a familiar topic or explore a related entry. Prerequisite edges describe dependencies independently of the order in a specific path. Links between paths group a sequence of courses and its companions in the path lists. See [path groups](CONTENT.md#path-groups).

A topic connects its lessons, learning objectives, assessments and supplemental external resources. Concepts hold canonical reference depth and power inline hover definitions, remediation and mastery evidence. Search and backlinks also let a reader reach an explanation directly. Annotations stay attached to the learner and item.

A personal branch belongs to one learner. On a path read, Pathiel checks its anchors against the canonical topics and checks that the branch topics still resolve. Inspect the branch's `compatible` value when a path changes.

## From activity to review

Reading activity, a tutor's observation and a graded response carry different information. The [learner service](../backend/src/learner.rs) groups active evidence by item, objective and skill dimension. The latest observation in each group drives the summary. Counts and conflicting outcomes give the reader context.

| State | Meaning |
| --- | --- |
| Familiar | The learner has encountered the material or recorded familiarity. |
| Developing | The learner has encountered difficulty or has success supported by observation, recognition or recall. |
| Demonstrated | An evaluation supports success in explanation, application, derivation or implementation. |
| Review needed | A demonstration has aged enough to warrant another check. |

Self-assessment records the learner's own judgment. Corrections and repeat evaluations supersede earlier evidence while preserving its history. Review recommendations connect gaps to assessments and surface answers waiting for rubric evaluation.

For a typical tutoring session, start from an objective, inspect the learner's evidence, follow a related explanation and record the specific difficulty observed. A later tutor can resume from the saved outcomes. See [tutoring](tutoring.md) and [assessment behavior](assessments.md).

## Where to look next

- [Access and deployment](development.md#hosted-application) covers the hosted entry points.
- [Independent review](assessments.md#blind-review) covers author feedback and disclosure.
- [Interactive content](CONTENT.md#interactive-lessons) covers lesson blocks, illustrations, uploads, the widget compiler and the browser runtime.
- [Lesson design](CONTENT.md#lesson-design) covers the plan an author states for each lesson and who reads it.
