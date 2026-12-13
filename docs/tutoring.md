# Tutoring with MCP

For an independent question check, start with [blind review](assessments.md#blind-review). The workflow below is for learning sessions and includes personal context.

## Resume a conversation

1. Call `orient()` to see the actor, paths, recent sessions, open notes, review gaps and pending evaluations.
2. Use `get_path` to place the current topic in its route. Use `search` to find relevant material and `read` with `include_personal=true` for the learner's context alongside it.
3. Inspect `get_learner_profile` for evidence against the target. Ask the learner to explain or apply the idea that needs checking. A tutor's own explanation establishes exposure at most.
4. Use `guide(topic='evidence')` for recording outcomes or `guide(topic='assessments')` for assessment and evaluation details. The server's tool schemas describe accepted inputs.

## Record a useful outcome

A session can bundle observations, notes, gotchas, recommendations and open questions. Record what happened in the interaction. Only information the assistant explicitly sends becomes part of the learner's history.

For example, given an existing `example:topic`, a tutor might call `record_session` after observing the following difficulty.

```json
{
  "title": "Choosing between two methods",
  "gotchas": [
    {"target_id":"example:topic","title":"Check the assumptions","body":"The two methods agree only under an extra condition."}
  ],
  "evidence": [
    {"target_id":"example:topic","outcome":"difficulty","detail":"Chose a method without checking whether its assumptions held."}
  ]
}
```

A title is sufficient for a session. An observation with a target and detail records general exposure by default. Identify the objective and dimension when the work supports that level of specificity. Use an idempotency key when retrying the same session.

MCP attributes observations and rubric evaluations to the tutor by default. HTTP defaults to self-report and self-assessment. Supply the actual source when it differs. Use `correct_evidence` to supersede an inaccurate observation and `save_note` to edit or resolve a notebook item. These operations preserve the distinction between personal outcomes and library material.

## Continue the learning path

Use `start_review` to practice current gaps or select particular questions or targets. For a longer detour, use `save_branch` with personal scope and existing topics. When another tutor calls `orient()`, the saved session, open questions and review needs provide a starting point.

See [how evidence becomes a review recommendation](architecture.md#from-activity-to-review) and [the content contract](CONTENT.md) for shared authoring.
