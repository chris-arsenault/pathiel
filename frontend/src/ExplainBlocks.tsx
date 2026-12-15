import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BlockProps } from "./blockContext";
import { linkedIds, loadParts, treeMarkdown } from "./conceptTree";
import { useLoad } from "./hooks";
import { useLibrary } from "./library";
import { MarkdownChunk, MarkdownInline } from "./MarkdownProse";

/** A concept and its parts, as the library's part_of links give them. */
function ConceptTree({ roots, written }: { roots: string[]; written: ReactNode }) {
  const { titleOf } = useLibrary();
  const parts = useLoad(() => loadParts(roots), `parts:${roots.join(" ")}`).data;
  const markdown = useMemo(
    () => (parts ? treeMarkdown(roots, parts, titleOf) : ""),
    [roots, parts, titleOf]
  );
  // Until the parts arrive, and if they never do, the reader has what the author wrote.
  return markdown ? <MarkdownChunk content={markdown} /> : <>{written}</>;
}

/**
 * A nested list drawn as a tree. With `[parts]`, the concepts the author links to are the roots
 * and their parts come from the library, so nobody lists them twice.
 */
export function TreeBlock({ block, children }: BlockProps) {
  const roots = useMemo(() => (block.flags.includes("parts") ? linkedIds(block) : []), [block]);
  return (
    <div className="block-tree">
      {block.title && (
        <p className="block-tree-title">
          <MarkdownInline>{block.title}</MarkdownInline>
        </p>
      )}
      <div className="block-tree-body">
        {roots.length > 0 ? <ConceptTree roots={roots} written={children} /> : children}
      </div>
    </div>
  );
}

/** The lines of the legend: the items of the lists written directly in the block. */
function legendLines(body: Element): Element[] {
  return [...body.children]
    .filter((child) => child.tagName === "OL" || child.tagName === "UL")
    .flatMap((list) => [...list.children]);
}

/** The term an event lands on: a marked part of the formula, or a line of the legend. */
function termAt(target: EventTarget | null, body: Element): string | null {
  if (!(target instanceof Element) || !body.contains(target)) {
    return null;
  }
  const marked = target.closest("[data-term]");
  if (marked) {
    return marked.getAttribute("data-term");
  }
  const line = legendLines(body).findIndex((item) => item.contains(target));
  return line < 0 ? null : String(line + 1);
}

/**
 * A formula whose marked terms are explained by the list under it: term n by item n. Each pair
 * shares a colour, and pointing at, focusing or tapping one of them picks out both.
 */
export function AnnotateBlock({ block, children }: BlockProps) {
  const body = useRef<HTMLDivElement>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);

  useEffect(() => {
    const el = body.current;
    if (!el) {
      return undefined;
    }
    // Legend lines take focus, so the keyboard can do what the pointer does.
    legendLines(el).forEach((line) => line.setAttribute("tabindex", "0"));
    const point = (e: Event) => setPointed(termAt(e.target, el));
    const leave = () => setPointed(null);
    const pin = (e: Event) => {
      const term = termAt(e.target, el);
      setPinned((was) => (was === term ? null : term));
    };
    el.addEventListener("pointerover", point);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("focusin", point);
    el.addEventListener("focusout", leave);
    el.addEventListener("click", pin);
    return () => {
      el.removeEventListener("pointerover", point);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("focusin", point);
      el.removeEventListener("focusout", leave);
      el.removeEventListener("click", pin);
    };
  }, [children]);

  return (
    <div className="annotate" data-active={pointed ?? pinned ?? undefined}>
      {block.title && (
        <p className="annotate-title">
          <MarkdownInline>{block.title}</MarkdownInline>
        </p>
      )}
      <div className="annotate-body" ref={body}>
        {children}
      </div>
    </div>
  );
}
