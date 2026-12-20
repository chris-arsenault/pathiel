# Changelog

## Unreleased

- Learning paths lists paths in departments across the page's full width. A path's new `department` field names its department, and a path without one is listed under its collection's name. In a department, paths taken in order are numbered along a line and related paths follow them. A learner sees how far along each path they are and where to continue.
- Paths that follow one another are listed together in study order, with related paths beside them. A path page names the paths to take first, to continue with and related to it. Authors set these links in the path editor or with `save_path`, and `get_path` and `orient` return them as `connections`.
- The admin can withdraw paths, topics and lessons in Authoring or through HTTP and MCP. The app keeps quizzes, practice sets and learner history and shows any references that block deletion.
- Authors can set learning outcomes and exclusions on a path. Learners see scope limits and optional sources under **Beyond this path**.
- A topic opens with its next lesson and overview. Each study route section expands and collapses, and states its objectives with their concepts. Supporting material, lesson concepts and long connection lists open on request.
- Knowledge opens as a tree of collections. A collection expands to its path's topics in study order, and a topic to its lessons, concepts, sources and assessments. Browsing and search cover every published item instead of the first 200.
- A path shows its core route first. Branches and the sections of its description expand and collapse.
- Blocks in lessons nest to any depth, with math, diagrams, checks and widgets inside them. A save names each malformed block by line and leaves the published revision in place.
- A figure block numbers and captions an image, drawing, diagram or widget. A fenced `svg` block shows an author's drawing. A definition block sets a formal statement apart.
- A link to a concept or term opens a card with its summary and a link to its page.
- Asides label intuition, analogies, caveats and history. Columns and comparison panels set content side by side and stack on a phone. A stepped sequence shows one step at a time with Previous and Next, or every step at once. Reveals written one after another read as one list of depths.
- Tabs switch between equivalent views. A tree block draws a nested list as a tree, or reads a concept's parts from the library. An annotated equation colours each marked term, explains it in a list, and highlights the pair together.
- Authors upload images and other larger files and link them from lessons and sources. The lesson and source forms have an upload button, and assistants use `create_upload`.
- A lesson carries an instructional design for authors: its premise and how it teaches each concept. A new lesson needs one, and learners never see it.
- A formula written as one line of `$$…$$` is set as a display formula. Mermaid diagrams show their node labels.
- Every page fits a phone or tablet without sideways scrolling. A wide table scrolls inside its own box, long titles and addresses wrap, and a row's button or progress goes under its text. A page header puts its actions under the title when they do not fit beside it, and the location trail shortens long ancestors so the current page stays in view.
- A reader enlarges an image, drawing or diagram by tapping or clicking it, or with the button in its corner. It opens over the page at a size its labels can be read at, scrolls in any direction and zooms in and out. Escape or Close returns to the page.

## v0.1.0 - 2026-12-13

### Learning

- Added branching learning paths, reusable topics and personal detours with progress tracking.
- Connected searchable lessons, concepts and worked examples through links, backlinks and annotated resources.
- Added interactive widgets, hints and assessment launchers to Markdown lessons.
- Added browser-local practice for visitors and persistent attempts, notes and review recommendations for signed-in learners.
- Let tutors record observations, correct evidence and resume learning across MCP conversations.

### Assessments and authoring

- Added fixed and drawn questions, optional shuffling, immediate practice feedback and rubric evaluation.
- Preserved the questions, order and revisions seen by each learner when authors edit or withdraw material.
- Added Learner and Author profiles under one sign-in, with direct publishing through the web workspace and MCP.
- Added independent question review and shared findings tied to the reviewed revisions.
- Added package import and export for moving published material between libraries.

### Bug fixes

- Preserved omitted fields, including hidden answer keys, when authors edit individual items or submit a batch.
- Enabled compressed downloads for large library exports.
