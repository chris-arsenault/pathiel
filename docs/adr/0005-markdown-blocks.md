# 0005 — Compose lessons from Markdown blocks

- Status: Accepted
- Date: 2026-12-15

## Context

A lesson is one revisioned Markdown body with math, diagrams, checks and widgets. Explanations also need figures, formal definitions, asides, side-by-side layouts, paced sequences, alternative views and annotated formulas. Most authors are assistants writing through MCP, so the format has to be easy to write as text and precise about what went wrong.

## Decision

Extend Markdown with nestable blocks. `:::name[flags] Title` opens a block and `:::` closes the innermost open one, so every fence is three colons at any depth. A block is presentation inside the body. It adds no table, and opening, stepping or switching one records nothing about the learner.

One [vocabulary](../../frontend/src/markdownBlocks.spec.json) names the blocks, their flags, their containers and the titles they require. The [publication validator](../../backend/src/markdown_blocks.rs) and the [browser parser](../../frontend/src/markdownBlocks.ts) both read it, and a [shared set of cases](../../frontend/src/markdownBlocks.fixtures.json) holds them to the same tree. Publication is strict and reports each problem with its line and fix. The browser is tolerant and shows text it cannot place as prose.

Illustrations stay in the document. A fenced `svg` block holds one drawing of at most 64 KiB made of listed elements, and the page sanitizes it again when it draws it. Other images are referenced by address.

Concept previews and trees of parts read the library's links when the page is viewed, so a lesson links a concept instead of restating it.

## Alternatives considered

- **Components in the body, as MDX or raw HTML,** give authors any layout but put authored markup or code in the signed-in page. [Sandboxed widgets](0004-widget-runtime.md) already carry executable content.
- **The generic directive syntax through a Markdown plugin** parses in the browser only, so publication would still need its own parser. Its nested containers need a longer fence on each outer block, which is easy to miscount.
- **A structured block tree in PostgreSQL** makes each component precise but needs a schema, a migration of published lessons and an editor. Markdown revisions stay readable in a diff and in an assistant's context.
- **An upload service for images** adds binary storage, limits and withdrawal checks. Authored illustrations are drawings and plots, which fit in the body as vector graphics.
- **A diagram language for mathematics** would be a second syntax to learn and maintain. Assistants draw SVG directly, and Mermaid covers graphs.

## Consequences

A new block is a vocabulary row, a browser view, a guide entry and shared cases, with no migration. Published lessons read as they did. The two parsers change together, and the shared cases fail when they drift apart. A drawing counts toward the size of every revision that holds it. An image referenced by address can change or disappear outside the library, and hosting raster images remains an open product choice. A preview or a tree of parts costs a request when it is shown and follows the library as it changes. Outside the page, a block reads as its fence lines and its Markdown content.
