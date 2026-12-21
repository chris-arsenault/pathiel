# Educational content contract

PostgreSQL holds the authoritative library. A fresh database contains schema only. Use the author workspace, MCP or HTTP to publish material independently of application releases. For the exact document shapes and validation rules, see [the Rust domain types](../backend/src/domain.rs). For tool inputs, use `guide(topic='authoring')` and the [MCP schemas](../backend/src/mcp.rs).

## Package transfer

A package is a portable JSON snapshot of published material in one collection. This example creates a concept in an empty library.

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

Use the [local CLI](development.md#move-a-collection) or the author endpoints `POST /api/packages/import` and `GET /api/packages/{id}`. Keep exports private. They contain published questions, answer keys and assessment definitions. Learner attempts, notes, evidence, sessions, author reviews and historical revisions stay in the database.

When updating an existing collection, keep the exported revision on changed entries. When copying into a fresh database, reset each entry's `expected_revision` to null and ensure referenced items exist in the destination or arrive in the same package. Omitting a document leaves it unchanged. The package version labels the snapshot. Revision checks operate on individual documents.

## Authoring guidance records

`orient()` lists `guidance_scopes` and `north_star_revision`. Read `guide(topic="north_star")`, then `guide(topic=<item kind>)`, followed by the relevant path and topic. Each level can narrow the earlier guidance without contradicting it. The path field `authoring_emphasis` holds author-only Markdown alongside outcomes and exclusions. Authors can read it with `get_path` and patch it with `save_path`.

Each scope starts at revision 1 with no exemplars. The north star accepts free-form Markdown. Type records use four level-two headings in order, **Purpose**, **Shape**, **Done when** and **Anti-patterns**. Authors can call `save_guidance(scope, body?, exemplars?, expected_revision?)`. A supplied list replaces all exemplar IDs for that scope. Current exemplars must remain published. Author reads link them back to the citing records through `guidance_backlinks`. Use `guide(topic=<scope>, revision=<number>)` to retrieve a past revision.

Publication records the current north star and item kind revisions in `provenance.guidance`. Changing guidance leaves library items untouched. Authors can use `list_outdated_items(scope, offset?)` to page through current items recorded under earlier revisions, 200 at a time. Items published before tracking began have no recorded guidance revision and are omitted.

## Publishing edits

Each document has a globally unique ID. Use a stable namespace such as `example:concept-a` and keep the ID when renaming an item. An existing item retains its kind and collection. For new content, name a collection explicitly or let Pathiel infer it from an existing namespace. The fallback collection is `library`.

Use a single save for one edit and `batch_save` for related changes that belong together. A batch can refer to items it creates. New items need their required creation fields and new batch entries need a kind. Authors use the same operations through MCP and `POST /api/operations/{operation}`.

| To publish… | Use |
| --- | --- |
| A lesson, concept, term, article or worked example | `save_knowledge` |
| A reusable source or interactive demonstration | `save_resource` or `save_widget` |
| A route, individual branch or unit of study | `save_path`, `save_branch` or `save_topic` |
| A bank item or a set of questions for an attempt | `save_question` or `save_assessment` |

For example, `save_question` accepts a prompt change on its own.

```json
{"id":"example:q","prompt":"Revised wording"}
```

- **Omit a field to preserve it.** The server merges changes under the publication lock. Authors can change wording without retrieving the key. Concurrent edits to different fields compose.
- **Send a whole replacement for a list or answer object.** Clear optional lists with `[]` and optional text with `""`. Topic prerequisites can be changed independently of other links.
- **Guard work based on a read.** Supply the positive `expected_revision` used for the edit. On conflict, read the latest item and reconcile changes. Use explicit null for a create-only document save. Unguarded edits to the same field use the later value.

[Publication](../backend/src/content.rs) validates identities, document structure, reference targets, objectives and cycles. A successful transaction writes all changed revisions, attribution and link projections together. Unchanged documents retain their revisions. Signed-in saves record the actor and operation automatically. CLI imports identify the CLI as the source.

## Paths, topics and sources

Pathiel is the **primary learning surface**: a path sequences reusable topics, and each topic is a chapter of fuller, self-contained lessons (linking prerequisites rather than re-teaching prior fields from the ground up). Concepts hold canonical reference depth and inline definitions, while external lectures, videos, books and papers (`resource`) serve as **supplemental learning** rather than substitutes for core lesson explanation. Use `save_branch` to change one named branch. A canonical branch updates the shared path. A personal branch is stored separately for the learner. Either end can be open. Set an anchor to null to clear it.

```json
{
  "path_id": "example:path",
  "scope": "personal",
  "branch_id": "specialization",
  "title": "Specialization",
  "from_topic": "example:foundations",
  "topics": ["example:advanced-a", "example:advanced-b"],
  "rejoin_topic": "example:capstone"
}
```

### Path scope

Before suggesting additions, call `get_path` and check `document.data.outcomes` and `document.data.exclusions`. An exclusion records a decision. Leave it out of recommendations and course material unless the author changes the relevant outcomes. Publish changes directly in the path editor or with `save_path`.

```json
{
  "id": "example:path",
  "outcomes": [{"id": "compare", "text": "Compare two methods using the same evidence."}],
  "exclusions": [{
    "id": "history",
    "title": "History of the methods",
    "reason": "Comparing the evidence requires understanding the methods, but no chronology of their development.",
    "near": "example:foundations",
    "pointers": ["example:source"]
  }]
}
```

Each list uses stable IDs unique within that list. Explain the limit in terms of what the learner should be able to do. Optionally set `near` to a topic on the main route or a shared branch, and `pointers` to resource IDs for further reading. Learners see exclusions under **Beyond this path**. The links carry no progress requirements. Omit either list to preserve it on edit or send `[]` to clear it. Empty lists are omitted on read.

### Path groups

Paths that follow one another form a group through links between them. The path lists show a sequence together in study order, with its companions beside it, and each path page names its neighbours under **Connected paths**.

| Link on the path being saved | Meaning |
| --- | --- |
| `prerequisite` | The target path comes first |
| `progression` | The target path follows |
| `related` | The target is a companion with no set order |

One link on either path is enough. Set them under **Take first**, **Continue with** and **Related paths** in the path editor, or in `links` with `save_path`. A supplied `links` list replaces the whole list. A related path joins a sequence when it has no sequence of its own. A relation between two single paths, or between two sequences, appears on their pages and leaves the lists separate. `get_path` and `orient` return the result as `connections`, with each path's `id`, `title` and `position`: `before`, `after` or `related`.

The paths page lists paths in departments, the way a university lists its courses. A path's `department` names the department it is listed under, such as `Music`, in at most 60 characters on one line. Give the paths of one group the same department. A group takes the department of the first of its paths that has one. A path without one is listed under the name of its collection. Set it under **Department** in the path editor or with `save_path`, and clear it with an empty string. `orient` returns each path's `department`.

### Instructional sections

A normal topic of 3–6 lessons is a direct ordered sequence of lessons (`Path → Topic → Lessons`). `save_topic` also accepts an optional `sections` list when a larger topic needs to group multi-lesson sub-units (2+ lessons per section) or attach per-lesson `required` flags and objective scoping. Avoid creating 1-lesson sections that merely repeat a lesson's title (the UI flattens single-lesson sections into direct lesson cards), and do not re-list concepts a lesson already links via `teaches` or objective `concept_ids` as section `reference` materials. Each section has a stable topic-local `id`, a `title` and optional `description`, `objective_ids`, `prerequisites`, `materials` and `assessments`. Prerequisites point to other section IDs in the same topic. They are advisory and must be acyclic. A supplied list replaces the previous list. Omitting it preserves the route. Topics without sections keep their flat material lists.

| Material field | Meaning |
| --- | --- |
| `item_id` | Reusable lesson, concept, term, article, worked example or external resource |
| `role` | `instruction`, `prerequisite`, `reference` or `extension` |
| `required` | Boolean. Extensions are supplementary. Required instruction follows array order. |
| `lesson_id` | Optional scope within the section. Names a lesson listed as instruction at section level. |
| `objective_ids` | Optional subset of the section's topic objective IDs. An empty list inherits the associated lesson's objectives or the section's objectives. |

Use the topic's `resources` assignments for reading locators and media segments. A material can serve different roles in different lessons without changing its library record. Each path, topic, section and lesson can list assessment IDs in `assessments`.

`get_instruction(item_ids=[...])` returns the matching current `owners`, linked `items`, learner `activity` and `understanding`. For an assessment ID, look for it in the returned owner and section assessment lists. For a pinned question target, match the topic ID and local objective ID together. Concept and term targets use their item ID directly. Following a link goes to current instruction. The original attempt and evidence keep their pinned revisions. Only explicit completion marks count toward studied materials.

### Concept relationships

Use the existing `links` list in `save_knowledge`, `save_resource` or `batch_save`. A link points from the item being saved to its `target_id`. Send the full list when editing links. Omitting it preserves existing relationships.

| Source | Relation | Target |
| --- | --- | --- |
| Lesson | `teaches` | A concept developed in the lesson |
| Lesson or concept | `prerequisite` | Background knowledge assumed by the source |
| Resource | `covers` | A concept at the specified location |
| Worked example | `demonstrates` | A concept illustrated by the example |
| Concept | `part_of` | A broader concept that includes the source |

Each relationship supports multiple sources and targets. A concept can have several parents. Pathiel checks `part_of` and prerequisite cycles independently.

A `covers` link needs a text `locator` or `start_seconds`. Optional `end_seconds` must follow the start. Use `explanation` for a short note about that passage. Repeat the link for another passage in the same source.

```json
{"id":"example:lecture","links":[
  {"relation":"covers","target_id":"example:idea","locator":"Part 2","start_seconds":72,"end_seconds":118,"explanation":"First demonstration"},
  {"relation":"covers","target_id":"example:idea","locator":"Appendix B"}
]}
```

Topic objectives accept a list of `concept_ids` alongside their stable `id` and `text`. Pathiel indexes these as `aligns` backlinks automatically. Continue to use question targets for assessment and evidence.

`get_instruction(item_ids=[...])` returns `concept_links` with source and target IDs, the associated entries in `items`, and matching topic objectives in `owners`. For a topic, the lookup includes instruction linked to its objectives' concepts. For a concept, `practice` lists assessment IDs from fixed questions, explicit question pools and targeted draws. This indicates potential coverage. A particular draw can select different material.

### Lesson design

A lesson carries `instructional_design`, written for other authors: a `premise` and a `concepts` list with one teaching intention for each concept the lesson teaches. An intention names its `concept_id` and answers a fixed set of questions about how this lesson will teach that concept. `guide(topic='instructional_design')` lists the questions and gives an example.

Write the design before the body, then read the finished lesson against it.

- **A new lesson needs a design.** A lesson published without one stays editable as it is. Add a design when revising its body. An edit cannot remove a design.
- **The design plans exactly the taught concepts.** Each `teaches` link has one intention, and no other concept has one. Change the links and the design in the same save.
- **Every question has an answer.** An answer can be a decision to leave something out, with the reason.
- **Send the whole design to change it.** An edit that omits the field keeps the published design.

```json
{"id":"example:lesson","links":[{"relation":"teaches","target_id":"example:idea"}],
 "instructional_design":{"premise":"…","concepts":[{"concept_id":"example:idea","entry_knowledge":"…"}]}}
```

A refused save has the code `instructional_design` and lists every problem with its concept and field. Authors get the design back from `read` and in package exports. Learner and public reads leave it out, and search does not look inside it. See [ADR 0008](adr/0008-lesson-instructional-design.md).

### Dependencies and sources

An explicit prerequisite means the source depends on the target. Related, extension and reference links express other relationships. Ordered path steps express progression. The [architecture guide](architecture.md#following-a-path) explains how Pathiel checks personal detours when a path changes.

Keep a source's URL, authors and publication details on the reusable resource. Put the purpose, core or supplementary role, and assigned chapter or video segment on the association with a topic. Supported YouTube links play inline. Readers can also open the source directly.

## Interactive lessons

Lessons, concepts, terms, articles and worked examples use Markdown. Link to another entry with `[Concept A](pathiel:example:concept-a)`. Recognized internal links, structured references and embeds participate in validation, backlinks and withdrawal checks.

Use tables, images, fenced code, KaTeX math, Mermaid diagrams, Arconis diagrams and Voltaflora synthesizer exercises for explanations. A fenced `check` opens an assessment. Lessons can also attach assessments directly. See `guide(topic='links_and_markdown')`.

### Blocks

A block gives part of a document its own presentation. `:::name[flags] Title` on its own line opens a block and `:::` closes the innermost open one. Blocks nest to any depth with three colons throughout. Prose, math, code, diagrams, checks and widgets work inside any block. A `:::` inside a code fence is code.

| Block | Use |
| --- | --- |
| `reveal` | A prediction answer, hint or derivation the learner opens on request. `[open]` shows it expanded. |
| `figure` | One numbered, captioned visual: an image, drawing, diagram or widget. The title is the caption. `[narrow]` keeps a small visual small. |
| `definition` | A formal statement set apart from the explanation. The title names the term. |
| `aside` | Supporting material labelled by kind: `[intuition]`, `[analogy]`, `[caveat]`, `[history]` or `[note]`. |
| `columns` · `column` | Content side by side, stacked on a narrow screen. |
| `compare` · `panel` | Titled alternatives of equal weight. |
| `steps` · `step` | A sequence shown one step at a time, with a switch to show every step. |
| `tabs` · `tab` | Equivalent views of one thing, one shown at a time. |
| `tree` | A nested list drawn as a tree. `[parts]` reads the parts of each linked concept from the library. |
| `annotate` | A formula whose terms, marked `\term{n}{…}`, are explained by item n of the list under it. |

`columns`, `compare`, `steps` and `tabs` hold only their own parts, and each part sits directly inside its container. A `tab` and a `panel` need a title. Reveals written one after another are drawn as one list of depths.

Keep essential explanation in the main text and put supplementary depth in a block. Opening, stepping or switching a block records nothing about the learner. `guide(topic='links_and_markdown')` gives an example of each block, and the example below uses every one. [ADR 0006](adr/0006-lesson-blocks.md) records the grammar.

### Illustrations, formulas and concept links

An image is `![description](address)`. [Upload it](#upload-a-file) and use the address `create_upload` returns, or give the https address of an image already on the web. A fenced `svg` block holds one small `<svg>` drawing as part of the text. One `viewBox` unit is one pixel at full size, and the drawing shrinks to fit a narrow screen. A reader enlarges a drawing, a diagram or an image with a paragraph to itself by selecting it, and a drawing or diagram opens at full size on a phone. A drawing is made of shapes, paths, text, images, gradients, markers, patterns, clipping, masks and filters. The page drops `<style>`, `<script>`, `<foreignObject>`, `<use>`, `<a>` and animation, and publication reports each by line. A fenced `arconis` block renders a readonly pan-and-zoom Arconis canvas from inline canvas-language statements (up to 64 KiB, text only) or JSON `{"url":"https://...","height":360,"focus":"item_id","caption":"..."}` pointing to an uploaded `.arconis` file. A fenced `voltaflora` block embeds a focused, default-locked Voltaflora Eurorack sound exercise from Voltaflora Seedbank by slug (plain slug or JSON `{"seedbank":"<slug>","sha256":"<64-hex>","modules":[...],"editable":{...},"inspect":["scope","spectrum"],"height":480,"caption":"..."}`), locking the sequence and unmentioned controls while linking to the base Seedbank item in Voltaflora. Links from a lesson to `https://voltaflora.ahara.io/` (plain Studio links or `?open=<slug>` with optional `&component=<sha256>&target=project|patch|fx|kit&workspace=<key>`) automatically carry the lesson and path into Voltaflora's side companion drawer (`/embed/lesson/<id>?theme=dark`), auto-creating or reopening the learner's linked tutorial workspace project (and loading in-place without opening a duplicate tab when clicked inside the drawer). Inside Studio-guided lessons, inline `[Label](vf:<target>)` cues highlight matching Voltaflora controls on demand — supporting views and transport (`transport`, `play`, `stop`, `bpm`, `project`, `project-name`, `tabs`, `rack`, `sequence`, `save-menu`, `pin-version`, `my-studio`, `share`, `help`), rack and mixer (`notes`, `instrument`, `load-patch`, `add-module`, `add-instrument`, `voices`, `patching`, `variations`, `ab-copy`, `drums`, `pad-load-patch`, `pad-load-patch:<1..16>`, `sends`, `mixer`, `mixer-sends`, `scratchpad`, `monitors`), sequence (`roll`, `patterns`, `drum-steps`, `automation`), fixed nodes (`module:<node_id>`, `knob:<node_id>.<Param>` such as `knob:filter.Cutoff` or `knob:strips.MainSendA`), and learner-added module types (`module-type:<type>`, `knob-type:<type>.<Param>`, falling back to `+ Module` if not added yet).

A `$$…$$` formula on a line of its own is a display formula. Inside a sentence it stays in the line.

A `pathiel:` link to a concept or term opens a card with the item's kind, title and summary and a link to its page. Links to other kinds navigate. The card shows the linked item's own summary, so a lesson links a concept instead of restating it.

A save fails with code `markdown_blocks` when a body has an unknown block name, an unclosed block, a `:::` that closes nothing, a block in the wrong place, a missing title, a term with no explanation or a drawing the page cannot show whole. The `problems` list gives each line and its fix. The published revision stays as it was. [The validator](../backend/src/markdown_blocks.rs) and [the browser parser](../frontend/src/markdownBlocks.ts) share one [vocabulary](../frontend/src/markdownBlocks.spec.json).

````markdown
:::definition Directional derivative
The rate of change of $f$ at $x$ along a unit vector $v$:

$$D_v f(x)=\nabla f(x)^\top v$$
:::

:::figure[narrow] A step against the gradient
```svg
<svg viewBox="0 0 300 120" role="img" aria-label="An arrow from a start point down to a lower point">
<line x1="40" y1="30" x2="240" y2="90" stroke="currentColor" stroke-width="2"/>
<text x="40" y="20" font-size="14">start</text>
</svg>
```
:::

:::reveal Derivation
Start from the definition.

:::reveal[open] Why this step is valid
$$a^2-b^2=(a-b)(a+b)$$
:::

Then substitute.
:::

:::aside[intuition] Why the dot product
The gradient points uphill, so its dot product with $v$ measures how much of $v$ points uphill.
:::

:::columns
:::column Formal
$D_v f(x)=\nabla f(x)^\top v$
:::
:::column Geometric
The slope of the surface along the direction $v$.
:::
:::

:::compare Two step sizes
:::panel Small
Slow, steady progress.
:::
:::panel Large
Fast, and it can overshoot.
:::
:::

:::steps Follow a change through the computation
:::step Perturb the input
Nudge $x$ by $dx$.
:::
:::step Read the output
The output moves by $\nabla f(x)^\top dx$.
:::
:::

:::tabs One line, two views
:::tab Equation
$$y=2x+1$$
:::
:::tab In words
Start at one and rise two for every step to the right.
:::
:::

:::tree Where the gradient comes from
- Derivatives of a function of many variables
  - Partial derivatives
  - The gradient $\nabla f$
:::

:::tree[parts] What the concept is made of
[Concept A](pathiel:example:concept-a)
:::

:::annotate Cross-entropy is entropy plus divergence
$$\term{1}{H(P,Q)}=\term{2}{H(P)}+\term{3}{D_{\mathrm{KL}}(P\,\|\,Q)}$$

1. $H(P,Q)$ is the cost of coding $P$ with a code built for $Q$.
2. $H(P)$ is the cost with the best code for $P$.
3. $D_{\mathrm{KL}}$ is the extra cost of the wrong code.
:::

```check
example:quiz
```

```widget
{"id":"example:plot","props":{"showGuide":true},"caption":"Compare the two curves."}
```
````

### Upload a file

Images and other larger files live in file storage, and documents link to them. Photographs, rendered plots, screenshots, papers, recordings and data files are uploaded. A small diagram stays in the document as a drawing.

1. Call `create_upload` with the file's `filename`, `content_type` and `bytes`, its exact size. `guide(topic='links_and_markdown')` lists the accepted types and the size limit under `uploads`.
2. Send the bytes with one `PUT` to `upload.url`, with the header in `upload.headers`, before the address expires. Storage refuses a body of another size or type.
3. Link the returned `url`. An image goes in Markdown as `![description](url)`, inside a `figure` block when it needs a caption. Another file is an ordinary link or the address of a source.

```sh
curl --fail -X PUT -H 'Content-Type: image/png' --data-binary @loss-curve.png "$UPLOAD_URL"
```

The web workspace does the same from **Upload an image or file** under a lesson's text and **Upload the file instead** under a source's link.

An uploaded file is public to anyone who has its address, and the address never changes. A corrected file is a new upload with a new address. See [ADR 0007](adr/0007-media-storage.md) for the storage design.

### Publish a widget

1. Read `guide(topic='widgets')` and `guide(topic='widget_sdk')`. The [SDK declarations](../frontend/src/widgetRuntime/sdk-v1.d.ts) describe the available components and helpers.
2. Write a default React component and run `check_widget`. Inspect diagnostics for syntax, imports, component properties and helper calls.
3. Use `save_widget` or include the widget and lesson in one `batch_save`. Supply useful fallback Markdown. A failed compile leaves the published revision intact.
4. Inspect `/widgets/:id` and the embedded instance with its lesson-specific inputs. See [ADR 0004](adr/0004-widget-runtime.md) for runtime isolation.

## Withdrawing material

The configured owner has the admin role. In **Authoring**, open a published path, topic or lesson and choose **Delete**. The confirmation starts with just that item. You can also select related topics and lessons to withdraw together. Quizzes and practice sets stay published. A question or assessment draw targeting a topic blocks its removal until you change that reference or withdraw the referring item.

For HTTP and MCP, check that `orient().actor.role` is `admin` before using `delete_path`, `delete_topic` or `delete_lesson`. Each takes an `id` and optional `expected_revision`. Admins can also include these kinds in `batch_delete`. A path deletion by itself keeps its topics and lessons.

Authors can use `delete_question`, `delete_assessment` or `delete_widget` for one item. Use `batch_delete` for a related set of distinct identities. Remove references from surviving documents first. A selected withdrawal can include a positive revision guard. Withdrawing one assessment leaves its questions available.

```json
{"items":[{"kind":"assessment","id":"example:quiz"},{"kind":"question","id":"example:q"}]}
```

**A whole bank includes every published question and assessment in a collection**, including unused questions. Give `delete_question_bank` only the exact collection ID. In the same transaction, Pathiel removes those assessment IDs from the collection's structured path, topic, section and lesson lists. Prose, inline checks, explicit links and other collections remain intact.

A surviving reference blocks the transaction. Inspect the source and target pairs in `content_in_use`, fix the references, then retry. Repeating a bank withdrawal on an empty collection returns zero changes. [Withdrawal](../backend/src/deletion.rs) preserves attribution and historical attempts, and reserves the withdrawn IDs. Give replacement material fresh identities.

See [assessments and question review](assessments.md) for grading, draws, visibility and shared feedback.
