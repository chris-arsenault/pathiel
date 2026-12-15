import DOMPurify from "dompurify";
import { DRAWING_ELEMENTS } from "./markdownBlocks";

/**
 * Mermaid writes node labels as HTML inside the diagram, so a diagram is sanitised as an SVG
 * that may hold HTML at those points. An SVG-only pass leaves every node an empty box.
 */
const DIAGRAM_RULES = {
  ADD_TAGS: ["foreignobject"],
  ADD_ATTR: ["dominant-baseline"],
  HTML_INTEGRATION_POINTS: { foreignobject: true },
};

/**
 * A drawing keeps only the elements the vocabulary lists, so it cannot run code, restyle the
 * page or bring in other documents. Publication reports anything else by line.
 */
const DRAWING_RULES = { ALLOWED_TAGS: [...DRAWING_ELEMENTS, "#text"] };

/** A rendered Mermaid diagram, safe to put in the page. */
export function sanitizeDiagram(svg: string): string {
  return DOMPurify.sanitize(svg, DIAGRAM_RULES);
}

/**
 * A drawing with no width of its own is shown at the size its viewBox states, one unit to a
 * pixel, so its text matches the page. It still shrinks to fit a narrow screen.
 */
function fitToViewBox(svg: Element): void {
  const width = Number(
    svg
      .getAttribute("viewBox")
      ?.trim()
      .split(/[\s,]+/)[2]
  );
  if (!svg.hasAttribute("width") && width > 0) {
    svg.setAttribute("style", `max-width:${width}px;${svg.getAttribute("style") ?? ""}`);
  }
}

/** An author's drawing, safe to put in the page, or nothing when it is not one `<svg>`. */
export function sanitizeDrawing(source: string): string {
  const holder = DOMPurify.sanitize(source.trim(), { ...DRAWING_RULES, RETURN_DOM: true });
  const svg = holder?.firstElementChild;
  if (svg?.tagName.toLowerCase() !== "svg" || holder?.children.length !== 1) {
    return "";
  }
  fitToViewBox(svg);
  return svg.outerHTML;
}
