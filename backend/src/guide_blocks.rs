//! What `guide(topic='links_and_markdown')` tells authors about blocks and drawings.
//!
//! Tests hold this to the shared vocabulary: every block has a description, appears in an
//! example, and every example passes the same check publication runs.

use crate::markdown_blocks::drawing_max_bytes;
use serde_json::{Map, Value, json};

/// What each block is for.
const USES: &[(&str, &str)] = &[
    (
        "reveal",
        "':::reveal Title' holds a prediction answer, hint, derivation or other supplementary depth the learner opens on request. Add [open] to show it expanded. Reveals written one after another are drawn as one list, so a learner can pick a depth: intuition, formal derivation, assumptions, worked example. Keep explanation the lesson depends on in the main text.",
    ),
    (
        "figure",
        "':::figure Caption' numbers and captions one visual: an image, a fenced svg drawing, a mermaid diagram or a widget. The caption takes inline Markdown and math. Add [narrow] for a small visual that should not fill the column.",
    ),
    (
        "definition",
        "':::definition Term' sets a formal statement apart from the explanation around it. Name the term in the title and state it precisely in the body, with display math where it helps. Put intuition and examples outside the block.",
    ),
    (
        "aside",
        "':::aside[kind] Title' holds supporting material beside the main line of explanation. The kind is intuition, analogy, caveat, history or note, and labels the aside; without one it reads as a note. The title is optional.",
    ),
    (
        "columns",
        "':::columns' sets its ':::column' blocks side by side, such as a formal definition beside its geometric picture. Two columns suit the text column. They stack on a narrow screen, so write them in reading order. It holds only ':::column' blocks.",
    ),
    (
        "column",
        "':::column Title' is one column inside ':::columns' and holds anything. The title is optional.",
    ),
    (
        "compare",
        "':::compare Title' sets titled ':::panel' blocks next to each other with equal weight, for alternatives the learner should weigh against each other. It holds only ':::panel' blocks.",
    ),
    (
        "panel",
        "':::panel Title' is one alternative inside ':::compare'. Name the alternative in the title.",
    ),
    (
        "steps",
        "':::steps Title' holds ':::step' blocks and shows one at a time with Previous and Next. The learner sets the pace and can show all steps at once. Use it for a derivation or procedure whose order matters. It holds only ':::step' blocks.",
    ),
    (
        "step",
        "':::step Title' is one step inside ':::steps'. Give each step one move and say in the title what it achieves.",
    ),
];

/// Bodies an author can copy. Each passes publication.
const EXAMPLES: &[(&str, &str)] = &[
    (
        "definition_with_depths",
        r":::definition Directional derivative
The rate of change of $f$ at $x$ along a unit vector $v$:

$$D_v f(x)=\nabla f(x)^\top v$$
:::

:::reveal Intuition
Walk one small step along $v$ and watch the height change.
:::
:::reveal Formal derivation
Apply the chain rule to $g(h)=f(x+hv)$.

:::reveal[open] Why the limit exists
$f$ is differentiable at $x$.
:::
:::",
    ),
    (
        "figure_with_drawing",
        r##":::figure A step from the start toward lower loss
```svg
<svg viewBox="0 0 300 120" role="img" aria-label="An arrow from a start point down to a lower point">
<defs><marker id="tip" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker></defs>
<line x1="40" y1="30" x2="240" y2="90" stroke="currentColor" stroke-width="2" marker-end="url(#tip)"/>
<text x="40" y="20" font-size="14">start</text>
</svg>
```
:::"##,
    ),
    (
        "aside",
        r":::aside[caveat] Step size
The update lowers the loss only when $\eta$ is small enough for the local slope to hold.
:::",
    ),
    (
        "side_by_side",
        r":::columns
:::column Formal
:::definition Gradient
The vector of partial derivatives, $\nabla f(x)$.
:::
:::
:::column Geometric
:::figure[narrow] The gradient points uphill
![Contour lines with an arrow crossing them](https://example.org/gradient.png)
:::
:::
:::",
    ),
    (
        "steps",
        r":::steps Deriving the update
:::step Write the loss near the current point
$$f(x+d)\approx f(x)+\nabla f(x)^\top d$$
:::
:::step Choose the direction that lowers it fastest
Take $d=-\eta\,\nabla f(x)$.
:::
:::",
    ),
    (
        "compare",
        r":::compare Batch and stochastic gradient descent
:::panel Batch
One exact gradient per pass over the data.
:::
:::panel Stochastic
Many noisy gradients per pass.
:::
:::",
    ),
];

fn object(pairs: &[(&str, &str)]) -> Value {
    pairs
        .iter()
        .map(|(key, text)| ((*key).to_owned(), json!(text)))
        .collect::<Map<String, Value>>()
        .into()
}

/// How blocks are written, what each is for and how a save reports a mistake.
pub(crate) fn blocks_guide() -> Value {
    json!({
        "syntax": "':::name[flags] Title' on its own line opens a block. ':::' on its own line closes the innermost open block. Flags and the title are optional.",
        "nesting": "Blocks nest to any depth: open an inner block before closing the outer one. Three colons are enough at every depth. Prose, math, code, diagrams, checks and widgets work inside any block. Code fences hide block lines, so a ':::' inside a fence is code.",
        "use": object(USES),
        "choosing": "Keep the explanation a lesson depends on in the main text. Use a block when it changes how the learner reads: a figure to show, a definition to state, an aside to add, columns or panels to set things next to each other, steps to pace, a reveal to offer depth. Opening, stepping or switching a block records nothing about the learner.",
        "examples": object(EXAMPLES),
        "errors": "A save whose body has an unknown block name, an unclosed block, a ':::' that closes nothing, a block in the wrong place or a drawing the page cannot show whole fails with code 'markdown_blocks' and a 'problems' list of {line, code, message}. Nothing is published. Fix the lines and save again."
    })
}

/// How an author draws inside a document.
pub(crate) fn drawings_guide() -> Value {
    json!({
        "syntax": "A fenced ```svg block holds one <svg>...</svg> element and is shown as a drawing. Give it a viewBox. One viewBox unit is one pixel at full size, and the drawing shrinks to fit a narrow screen, so use font sizes of 12 to 16. The text column is 720 pixels wide.",
        "allowed": "Shapes, paths, text, images, gradients, markers, patterns, clipping, masks and filters. Set fill, stroke and font on the elements; use currentColor for ink that matches the text.",
        "not_allowed": "<style>, <script>, <foreignObject>, <use>, <a> and animation. The page drops them, so a save that contains one fails with a 'drawing_element' problem naming the line.",
        "size": format!("A drawing can be at most {} bytes. Host a larger image and show it with ![description](https://...).", drawing_max_bytes()),
        "example": "See blocks.examples.figure_with_drawing."
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markdown_blocks::{block_names, parse};

    #[test]
    fn every_block_authors_can_use_is_described() {
        let mut described: Vec<&str> = USES.iter().map(|(name, _)| *name).collect();
        described.sort_unstable();
        assert_eq!(described, block_names());
        let guide = blocks_guide();
        for name in block_names() {
            let text = guide["use"][name].as_str().unwrap();
            assert!(text.contains(&format!(":::{name}")), "{name}: {text}");
        }
    }

    #[test]
    fn every_block_appears_in_an_example() {
        for name in block_names() {
            let opener = format!(":::{name}");
            let shown = EXAMPLES.iter().any(|(_, body)| {
                body.lines().any(|line| {
                    line.strip_prefix(&opener)
                        .is_some_and(|rest| !rest.starts_with(|c: char| c.is_ascii_lowercase()))
                })
            });
            assert!(shown, "no example uses {opener}");
        }
    }

    #[test]
    fn every_example_passes_publication() {
        for (name, body) in EXAMPLES {
            let parsed = parse(body);
            assert!(parsed.problems.is_empty(), "{name}: {:?}", parsed.problems);
            assert!(!parsed.nodes.is_empty(), "{name}");
        }
    }
}
