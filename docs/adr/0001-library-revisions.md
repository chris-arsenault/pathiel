# 0001 — Keep the library and revision history in PostgreSQL

- Status: Accepted
- Date: 2026-12-12

## Context

A topic can appear in several paths. A learner can start a test just before an author changes an answer key. Navigation needs the latest version while grading needs the version the learner saw. Editors and tutors also need to publish without packaging a new application release.

## Decision

Keep the authoritative library in PostgreSQL. Give each item a stable identity and store immutable JSONB revisions with attribution. Project typed links and searchable text alongside the documents. Publish revisions and their relationships in one transaction.

## Alternatives considered

- **A curriculum checked into Git** provides a visible file history. It couples content updates to a separate publication process and requires reconciling edits from the web and MCP.
- **A table for every document kind** gives SQL direct access to each field. It spreads revision handling and package serialization across several representations.
- **A dedicated graph store** supports specialized traversals. It adds synchronization between graph edges and the revisions used for ordinary path, prerequisite and backlink queries.

## Consequences

The same database can answer questions about the current library and grade historical attempts. Writers must validate document shapes and refresh derived links transactionally. Withdrawal reserves the original identity. A package carries a published snapshot, so recovery of history and personal records requires a database backup.
