import { useCallback, useContext } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { FigureNumbers, RevealContext, type BlockProps } from "./blockContext";
import { MarkdownInline } from "./MarkdownProse";

export function RevealBlock({ block, path, children }: BlockProps) {
  const { open, toggle } = useContext(RevealContext);
  const isOpen = Boolean(open[path]);
  const onClick = useCallback(() => toggle(path), [toggle, path]);
  const untitled = block.flags.includes("open") ? "Details" : "Reveal explanation";
  return (
    <section className={`reveal-block${isOpen ? " open" : ""}`}>
      <button type="button" className="reveal-toggle" aria-expanded={isOpen} onClick={onClick}>
        {isOpen ? (
          <ChevronDown size={15} aria-hidden="true" />
        ) : (
          <ChevronRight size={15} aria-hidden="true" />
        )}
        <span>{block.title || untitled}</span>
      </button>
      {isOpen && <div className="reveal-body">{children}</div>}
    </section>
  );
}

/** A block the vocabulary names but no component draws yet: its title, then its content. */
export function PlainBlock({ block, children }: BlockProps) {
  return (
    <div className="block">
      {block.title && <p className="block-title">{block.title}</p>}
      {children}
    </div>
  );
}

/** A numbered, captioned visual: an image, drawing, diagram or widget. */
export function FigureBlock({ block, path, children }: BlockProps) {
  const number = useContext(FigureNumbers)[path];
  const narrow = block.flags.includes("narrow") ? " figure-narrow" : "";
  return (
    <figure className={`figure${narrow}`}>
      <div className="figure-body">{children}</div>
      <figcaption>
        <span className="figure-label">Figure {number}</span>
        {block.title && <MarkdownInline>{block.title}</MarkdownInline>}
      </figcaption>
    </figure>
  );
}

/** A formal statement, set apart from the explanation around it. */
export function DefinitionBlock({ block, children }: BlockProps) {
  return (
    <section className="definition">
      <p className="definition-head">
        <span className="definition-label">Definition</span>
        {block.title && (
          <strong>
            <MarkdownInline>{block.title}</MarkdownInline>
          </strong>
        )}
      </p>
      {children}
    </section>
  );
}
