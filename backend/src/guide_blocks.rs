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
        "':::figure Caption' numbers and captions one visual: an image, a fenced svg drawing, a mermaid diagram, an arconis diagram, a voltaflora synthesizer exercise, a volvelle interactive visualization or a widget. The caption takes inline Markdown and math. Add [narrow] for a small visual that should not fill the column.",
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
        "':::columns' sets its ':::column' blocks side by side, such as a formal definition beside its geometric picture. Two columns suit the text column, and each is about half its width, so keep a display formula in a column short: a wide one scrolls inside its column. They stack on a narrow screen, so write them in reading order. It holds only ':::column' blocks.",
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
        "':::panel Title' is one alternative inside ':::compare'. Name the alternative in the title, which is required.",
    ),
    (
        "steps",
        "':::steps Title' holds ':::step' blocks and shows one at a time with Previous and Next. The learner sets the pace and can show all steps at once. Use it for a derivation or procedure whose order matters. It holds only ':::step' blocks.",
    ),
    (
        "step",
        "':::step Title' is one step inside ':::steps'. Give each step one move and say in the title what it achieves.",
    ),
    (
        "tabs",
        "':::tabs Title' holds ':::tab' blocks and shows one at a time, for equivalent views of the same thing: an equation, a table, a plot, the same idea in words. The learner switches by click or arrow keys. Content a learner must read belongs in the main text, since only one tab shows. It holds only ':::tab' blocks.",
    ),
    (
        "tab",
        "':::tab Title' is one view inside ':::tabs'. The title is the tab's label and is required.",
    ),
    (
        "tree",
        "':::tree Title' draws a nested Markdown list as a tree. Items take text, math and links, and a link to a concept or term previews in place. With [parts], write only links to concepts: each becomes a root and its parts are read from the part_of links of the library, so the tree stays true as concepts are added.",
    ),
    (
        "annotate",
        "':::annotate Title' explains the terms of one formula. Mark each term with \\term{n}{...}, numbered from 1 to 6, and follow the formula with a list: item n explains term n. A term and its item share a colour, and pointing at either picks out both. Start each item with the symbol it explains, so the pairing does not rest on colour.",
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
        "tabs",
        r":::tabs One line, three views
:::tab Equation
$$y=2x+1$$
:::
:::tab Table
| $x$ | $y$ |
| --- | --- |
| 0 | 1 |
| 1 | 3 |
:::
:::tab In words
Start at one and rise two for every step to the right.
:::
:::",
    ),
    (
        "tree_written_out",
        r":::tree Where the gradient comes from
- Derivatives of a function of many variables
  - Partial derivatives
  - The gradient $\nabla f$
    - Directional derivatives
:::",
    ),
    (
        "tree_of_a_concepts_parts",
        r":::tree[parts] What the concept is made of
[Matrix gradients and differentials](pathiel:<concept-id>)
:::",
    ),
    (
        "annotate",
        r":::annotate Cross-entropy is entropy plus divergence
$$\term{1}{H(P,Q)}=\term{2}{H(P)}+\term{3}{D_{\mathrm{KL}}(P\,\|\,Q)}$$

1. $H(P,Q)$ is the cross-entropy: the cost of coding $P$ with a code built for $Q$.
2. $H(P)$ is the entropy: the cost with the best code for $P$.
3. $D_{\mathrm{KL}}$ is the divergence: the extra cost of the wrong code.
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
        "choosing": "Keep the explanation a lesson depends on in the main text. Use a block when it changes how the learner reads: a figure to show, a definition to state, an aside to add, columns or panels to set things next to each other, steps to pace, tabs to switch between views, a tree to show structure, an annotated equation to name the terms of a formula, a reveal to offer depth. Opening, stepping or switching a block records nothing about the learner.",
        "examples": object(EXAMPLES),
        "errors": "A save whose body has an unknown block name, an unclosed block, a ':::' that closes nothing, a block in the wrong place, a tab or panel with no title, a term with no explanation, an invalid arconis, voltaflora or volvelle block, or a drawing the page cannot show whole fails with code 'markdown_blocks' and a 'problems' list of {line, code, message}. Nothing is published. Fix the lines and save again."
    })
}

/// How an author draws inside a document.
pub(crate) fn drawings_guide() -> Value {
    json!({
        "syntax": "A fenced ```svg block holds one <svg>...</svg> element and is shown as a drawing. Give it a viewBox. One viewBox unit is one pixel at full size, and the drawing shrinks to fit a narrow screen, so use font sizes of 12 to 16. The text column is 720 pixels wide.",
        "allowed": "Shapes, paths, text, images, gradients, markers, patterns, clipping, masks and filters. Set fill, stroke and font on the elements; use currentColor for ink that matches the text.",
        "not_allowed": "<style>, <script>, <foreignObject>, <use>, <a> and animation. The page drops them, so a save that contains one fails with a 'drawing_element' problem naming the line.",
        "size": format!("A drawing can be at most {} bytes. Upload a larger one as image/svg+xml with create_upload and show it with ![description](address).", drawing_max_bytes()),
        "example": "See blocks.examples.figure_with_drawing."
    })
}

/// How an author embeds a readonly Arconis diagram.
pub(crate) fn arconis_guide() -> Value {
    json!({
        "syntax": "A fenced ```arconis block renders an Arconis canvas diagram in a readonly pan-and-zoom viewport. Write either inline Arconis canvas-language statements (with or without an 'arconis 1' header) or a JSON object {\"url\":\"https://...\",\"height\":360,\"focus\":\"frame_id\",\"caption\":\"...\",\"grid\":false}.",
        "interaction": "Readers can drag to pan, pinch or Ctrl/Command+scroll to zoom, and use the corner +, - and Fit buttons. Plain vertical scrolling moves down the lesson normally; selection, editing and menus are disabled.",
        "size_and_uploads": format!(
            "An inline arconis block is text-only and can be at most {} bytes, with no embedded base64 'data <hash> image/...' picture lines. Upload larger or picture-bearing .arconis files via create_upload (content_type 'application/vnd.arconis' or filename ending in '.arconis'); create_upload returns ready-to-paste ```arconis Markdown.",
            drawing_max_bytes()
        ),
        "example": ":::figure First-order FIR delay tap\n```arconis\nstyle block fill #f8fafc line #475569\nnode x \"$x[n]$\" block\nnode z \"$z^{-1}$\" block right of x gap 60\nnode y \"$y[n]$\" block right of z gap 60\nx -> z -> y\n```\n:::"
    })
}

/// How an author embeds a focused Voltaflora synthesizer exercise from Seedbank and writes Studio companion lessons.
pub(crate) fn voltaflora_guide() -> Value {
    json!({
        "syntax": "A fenced ```voltaflora block embeds a simplified, real-DSP Voltaflora Eurorack exercise backed by a published Seedbank item. Write either a plain Seedbank slug or a JSON object {\"seedbank\":\"<slug>\",\"modules\":[\"osc\",\"filter\",\"vca\"],\"editable\":{...},\"inspect\":[\"scope\",\"spectrum\"],\"style\":\"Bass\",\"height\":480,\"caption\":\"...\"}.",
        "policy": "Exercises are default-locked: the musical sequence/phrase and every control, jack, modulation depth, analog switch and bypass switch start locked so learners focus on one DSP concept at a time. Unlock specific capabilities under 'editable': 'params' (array of 'node.Param' strings or object mapping 'node.Param' to true or [minNorm, maxNorm] in 0..1), 'wires' (true or array of 'node.Port' sockets), 'mods' (true or array of 'dest.Param' / 'src.Port->dest.Param'), 'analog' (true or array of node IDs) and 'bypass' (true or array of node IDs).",
        "seedbank_authoring": "Author and publish exercise patches, effects or projects in Voltaflora Seedbank via Voltaflora's MCP endpoint (https://api.voltaflora.ahara.io/mcp: get_guide, get_module_reference, validate_document, create_item with visibility='public'), then reference the returned 'slug'. The exercise always loads the item's current version, so changing the item changes the lesson. Leave out 'sha256': it has no effect. 'Open in Voltaflora' opens the base Seedbank item (?open=<slug>) without unsaved learner tweaks.",
        "studio_companion": {
            "lesson_drawer": "Any Markdown link in a lesson pointing to https://voltaflora.ahara.io/ (either a plain Studio link or ?open=<slug> with optional &target=project|patch|fx|kit&workspace=<key>) automatically gets &lesson=<id>&topic=<topic>&section=<section>&path=<path> attached when rendered in Pathiel. Do not hand-append ?lesson= to Studio links. Opening that link launches Voltaflora with this lesson docked in a collapsible dark side drawer (/embed/lesson/<id>?theme=dark), preserving Pathiel sign-in, 'Mark studied', and Prev/Next lesson navigation inside the drawer.",
            "tutorial_workspace": "Voltaflora automatically links one evolving tutorial project per Pathiel workspace key (defaulting to the current path id, or an explicit ?workspace=<key>). Auto-created tutorial projects are tagged as tutorials (and synced privately to the learner's cloud library when signed in). Plain Studio links reopen that exact tutorial song across lessons and devices; clicking the same starter ?open=<slug> resumes the existing song instead of duplicating it; clicking a different catch-up project prompts to switch or open a copy. Pin Version retains the tutorial link by default, while explicit Share/Publish clears it by default with a 'Retain as Pathiel tutorial target' checkbox.",
            "in_place_loads": "When a learner is already reading a lesson inside Voltaflora's companion drawer, clicking either a plain https://voltaflora.ahara.io/ link or a ?open=<slug> link (catch-up project or 'borrow this sound' patch/fx) sends a postMessage to focus their tutorial song or load the Seedbank item directly in-place without opening a duplicate tab.",
            "spotlight_cues": "Write inline [Label](vf:<target>) links anywhere in lesson Markdown. Inside Voltaflora's companion drawer, they render as interactive cue pills that switch Voltaflora to the right view/panel, scroll the control into view, and show a non-blocking Driver.js spotlight that dismisses automatically when the learner clicks, interacts, or presses Escape.",
            "targets": {
                "views_and_transport": ["transport", "play", "stop", "bpm", "project", "project-name", "tabs", "rack", "sequence", "save-menu", "pin-version", "my-studio", "share", "help"],
                "rack_and_mixer": ["notes", "instrument", "load-patch", "add-module", "add-instrument", "voices", "patching", "variations", "ab-copy", "drums", "pad-load-patch", "pad-load-patch:<1..16>", "sends", "mixer", "mixer-sends", "scratchpad", "monitors"],
                "sequence": ["roll", "patterns", "drum-steps", "automation"],
                "specific_controls": ["module:<node_id> (highlights one rack module card by its fixed node id)", "knob:<node_id>.<Param> (highlights one knob, e.g. knob:filter.Cutoff or mixer send knob:strips.MainSendA)", "module-type:<type> (highlights the first learner-added or starter module of that type in the active instrument, falling back to + Module if not present yet)", "knob-type:<type>.<Param> (highlights a parameter knob on the first module of that type, e.g. knob-type:filter.Cutoff, falling back to + Module if not present yet)"]
            },
            "example": "Open [Your Song – Start](https://voltaflora.ahara.io/?open=your-song-start) (or continue [your song](https://voltaflora.ahara.io/)), then click [Pin Version](vf:pin-version) and raise [Filter Cutoff](vf:knob-type:filter.Cutoff) or inspect [Mixer sends](vf:mixer-sends)."
        },
        "example": ":::figure Resonant low-pass harmonic roll-off\n```voltaflora\n{\"seedbank\":\"subtractive-lowpass-intro\",\"modules\":[\"osc\",\"filter\",\"vca\"],\"editable\":{\"params\":{\"filter.Cutoff\":[0.15,0.9],\"filter.Res\":true},\"analog\":[\"filter\"]},\"inspect\":[\"scope\",\"spectrum\"],\"style\":\"Bass\",\"height\":520}\n```\n:::"
    })
}

/// How an author embeds a Volvelle interactive data-driven visualization and binds inline prose or equation cues.
pub(crate) fn volvelle_guide() -> Value {
    json!({
        "syntax": "A fenced ```volvelle block embeds an interactive, scene-stepped 2D Volvelle figure or multi-figure suite. Write either a direct v1.0 Volvelle figure/suite JSON object (\"formatVersion\":\"1.0\") or an embed descriptor JSON object {\"url\":\"https://...\",\"figure\":\"<figureId>\",\"scene\":\"<sceneId>\",\"height\":480,\"caption\":\"...\",\"controls\":true,\"preset\":\"<presetId>\",\"initialState\":{\"aimLeadDeg\":39.5}} (or inline \"document\":{...} with those settings).",
        "prose_and_equation_links": {
            "summary": "Write inline [Label](vv:<action>) links in lesson prose or annotated equation explanations to drive the active or side-pinned VolvelleViewer without duplicating the figure.",
            "targets": [
                "[term](vv:highlight:<markId>) or [term](vv:<docId>:highlight:<markId>) — highlights the named mark while hovered or focused, and toggles a pinned highlight on click.",
                "[Step label](vv:scene:<sceneId>) or [Step label](vv:<docId>:scene:<sceneId>) — jumps the figure to that narrative scene.",
                "[Reset](vv:reset) or [Reset](vv:<docId>:reset) — resets reader experiment state to the scene/document defaults.",
                "[Sync](vv:sync) or [Sync](vv:<docId>:sync) — resynchronizes reader state from live host values."
            ]
        },
        "size_and_uploads": format!(
            "An inline volvelle block can be at most {} bytes and cannot carry embedded base64 'data:image/' raster assets. Upload larger or asset-bearing .volvelle files (or portable Volvelle .png snapshots) via create_upload (content_type 'application/vnd.volvelle+json' or filename ending in '.volvelle'); create_upload returns ready-to-paste ```volvelle Markdown.",
            drawing_max_bytes()
        ),
        "example": ":::figure Lunar transfer phase lead\n```volvelle\n{\"formatVersion\":\"1.0\",\"id\":\"lead-the-moon\",\"title\":\"Lead the Moon\",\"state\":{},\"layouts\":{\"desktop\":{\"columns\":\"1fr\",\"gapPx\":12,\"frameOrder\":[\"orbit\"]},\"compact\":{\"columns\":\"1fr\",\"gapPx\":12,\"frameOrder\":[\"orbit\"]}},\"frames\":{\"orbit\":{\"kind\":\"polar\",\"title\":\"Transfer Plane\",\"angleDomain\":[0,360],\"radiusDomain\":[0,100]}},\"marks\":{\"moonArc\":{\"frame\":\"orbit\",\"type\":\"sweptArc\",\"radiusExpr\":\"82\",\"startAngleExpr\":\"22\",\"endAngleExpr\":\"61.5\"}},\"presentation\":{\"base\":{\"frames\":[\"orbit\"],\"show\":[]},\"order\":[\"present\",\"lead\"],\"scenes\":{\"present\":{\"title\":\"1 · Moon at Departure\"},\"lead\":{\"title\":\"2 · Three-Day Motion\",\"show\":[\"moonArc\"]}}}}\n```\n:::\n\nInspect the [3-day swept arc](vv:highlight:moonArc), step to [Three-Day Motion](vv:scene:lead), or [Reset](vv:reset) and [Sync](vv:sync)."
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

    /// Whether a body opens a block of this name.
    fn opens(body: &str, name: &str) -> bool {
        let opener = format!(":::{name}");
        body.lines().any(|line| {
            line.strip_prefix(&opener)
                .is_some_and(|rest| !rest.starts_with(|c: char| c.is_ascii_lowercase()))
        })
    }

    #[test]
    fn every_block_appears_in_an_example() {
        for name in block_names() {
            let shown = EXAMPLES.iter().any(|(_, body)| opens(body, name));
            assert!(shown, "no example uses :::{name}");
        }
    }

    #[test]
    fn the_content_contract_example_uses_every_block_and_passes_publication() {
        let contract = include_str!("../../docs/CONTENT.md");
        let example = contract
            .split("````markdown\n")
            .nth(1)
            .and_then(|rest| rest.split("\n````").next())
            .expect("docs/CONTENT.md holds a ````markdown example");
        let parsed = parse(example);
        assert!(parsed.problems.is_empty(), "{:?}", parsed.problems);
        for name in block_names() {
            assert!(opens(example, name), "the example has no :::{name}");
        }
    }

    #[test]
    fn every_example_passes_publication() {
        for (name, body) in EXAMPLES {
            let parsed = parse(body);
            assert!(parsed.problems.is_empty(), "{name}: {:?}", parsed.problems);
            assert!(!parsed.nodes.is_empty(), "{name}");
        }
        let arconis_example = arconis_guide()["example"].as_str().unwrap().to_owned();
        let parsed_arconis = parse(&arconis_example);
        assert!(
            parsed_arconis.problems.is_empty(),
            "arconis guide example: {:?}",
            parsed_arconis.problems
        );
        let voltaflora_example = voltaflora_guide()["example"].as_str().unwrap().to_owned();
        let parsed_voltaflora = parse(&voltaflora_example);
        assert!(
            parsed_voltaflora.problems.is_empty(),
            "voltaflora guide example: {:?}",
            parsed_voltaflora.problems
        );
        let volvelle_example = volvelle_guide()["example"].as_str().unwrap().to_owned();
        let parsed_volvelle = parse(&volvelle_example);
        assert!(
            parsed_volvelle.problems.is_empty(),
            "volvelle guide example: {:?}",
            parsed_volvelle.problems
        );
    }
}
