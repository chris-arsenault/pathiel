# 0002 — Share domain operations across HTTP and MCP

- Status: Accepted
- Date: 2026-12-13

## Context

A learner may work with several tutors and continue in the browser. An author may revise a prompt through MCP while another editor changes its tags. Each client needs consistent permissions, revision handling and answer visibility.

## Decision

Route educational operations through the Rust `Application` boundary. Give authorized authors direct single-item and transactional batch writes. Merge partial edits under the publication lock, with optional revision guards. Keep learner outcomes in the learner's account and use the shared Ahara identity system for hosted access.

## Alternatives considered

- **Independent web and tutor services** allow separate release schedules. They duplicate grading, validation and authorization rules.
- **A mandatory draft queue** allows editorial approval before every change. It adds a second publication lifecycle to already authorized edits.
- **Whole-document writes for every change** simplify replacement semantics. A small edit then requires reading unrelated fields, including sensitive answers.

## Consequences

A tutor can save specific outcomes for another client to retrieve. A change to an operation needs matching updates to its schema, guidance and transport tests. Writers replacing the same field must request a revision guard when they need conflict detection.
