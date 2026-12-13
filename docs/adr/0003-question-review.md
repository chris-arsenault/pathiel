# 0003 — Separate author review from learner attempts

- Status: Accepted
- Date: 2026-12-13

## Context

Authors also study the material. Independent question checks need to hide choices and answers in sequence, and later authors need access to findings that can reveal the solution. Recording a check as a learner attempt would distort the learner's history.

## Decision

Provide Learner and Author views under one identity. Use explicit, per-call disclosure in `read_questions`. Keep the independent record private until the reviewer has committed solutions for the entire bank. Store final findings in shared author reviews against the exact question revisions.

## Alternatives considered

- **A separate reviewer identity or server** can isolate credentials. It also requires switching connections and managing another access path for the same author.
- **Learner attempts and notes** provide existing storage. They mix editorial work into individual progress and limit what other authors can retrieve.
- **Server-managed review stages** can enforce order across calls. They add persistent workflow state to one-off reads and partial batches.

## Consequences

The author controls when to reveal answers. The protocol relies on a fresh context and reviewer discipline. An author who has read prior findings needs fresh context for independent work. Revision pins let authors distinguish a historical problem from a current one.
