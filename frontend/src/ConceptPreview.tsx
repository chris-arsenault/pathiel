import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { itemHref } from "./api";
import { kindLabel } from "./library";
import { useReadingDoc } from "./readingDocContext";
import type { Summary } from "./types";

const EDGE = 12;

/** Where the card sits: under the last line of the term, kept inside the window. */
function place(term: HTMLElement, card: HTMLElement) {
  const lines = term.getClientRects();
  const line = lines[lines.length - 1] ?? term.getBoundingClientRect();
  const origin = (card.offsetParent ?? document.body).getBoundingClientRect();
  const room = document.documentElement.clientWidth - card.offsetWidth - EDGE;
  const left = Math.max(EDGE, Math.min(line.left, room));
  card.style.top = `${line.bottom - origin.top + 6}px`;
  card.style.left = `${left - origin.left}px`;
}

function FullPageLink({ id, embedded }: { id: string; embedded: boolean }) {
  const href = itemHref(id);
  if (embedded) {
    return (
      <a className="preview-open" href={href} target="_blank" rel="noreferrer noopener">
        Open the full page <ArrowRight size={13} aria-hidden="true" />
      </a>
    );
  }
  return (
    <Link className="preview-open" to={href}>
      Open the full page <ArrowRight size={13} aria-hidden="true" />
    </Link>
  );
}

/**
 * A mention of a concept or term that explains itself. Clicking it opens a short card with a
 * way to the full page, so the reader keeps their place. Escape or a click elsewhere closes it.
 */
export function ConceptPreview({
  item,
  summary,
  children,
}: {
  item: Summary;
  summary: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const docMeta = useReadingDoc();
  const wrap = useRef<HTMLSpanElement>(null);
  const term = useRef<HTMLAnchorElement>(null);
  const card = useRef<HTMLSpanElement>(null);
  const cardId = useId();

  const onClick = useCallback((e: MouseEvent) => {
    // A modified click still opens the page itself, as on any link.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    e.preventDefault();
    setOpen((was) => !was);
  }, []);

  useLayoutEffect(() => {
    if (open && term.current && card.current) {
      place(term.current, card.current);
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        term.current?.focus();
      }
    };
    const onPress = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open]);

  return (
    <span className="preview" ref={wrap}>
      <a
        ref={term}
        className="preview-term"
        href={itemHref(item.id)}
        aria-expanded={open}
        aria-controls={open ? cardId : undefined}
        onClick={onClick}
      >
        {children}
      </a>
      {open && (
        <span className="preview-card" id={cardId} ref={card} role="group" aria-label={item.title}>
          <span className="preview-kind">{kindLabel(item.kind)}</span>
          <strong className="preview-title">{item.title}</strong>
          {item.summary && <span className="preview-summary">{summary}</span>}
          <FullPageLink id={item.id} embedded={Boolean(docMeta?.embedded)} />
        </span>
      )}
    </span>
  );
}
