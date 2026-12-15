import { useCallback, useState, type KeyboardEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  History,
  Info,
  Lightbulb,
  Shapes,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { partsNamed, type BlockProps } from "./blockContext";
import { MarkdownInline } from "./MarkdownProse";

const ASIDE_KINDS: Record<string, { label: string; Icon: LucideIcon }> = {
  intuition: { label: "Intuition", Icon: Lightbulb },
  analogy: { label: "Analogy", Icon: Shapes },
  caveat: { label: "Caveat", Icon: TriangleAlert },
  history: { label: "History", Icon: History },
  note: { label: "Note", Icon: Info },
};

/** Supporting material beside the main line of explanation, labelled by what it adds. */
export function AsideBlock({ block, children }: BlockProps) {
  const kind = block.flags.find((flag) => Object.hasOwn(ASIDE_KINDS, flag)) ?? "note";
  const { label, Icon } = ASIDE_KINDS[kind];
  return (
    <aside className={`aside aside-${kind}`}>
      <p className="aside-head">
        <Icon size={15} aria-hidden="true" />
        <span className="aside-label">{label}</span>
        {block.title && (
          <strong>
            <MarkdownInline>{block.title}</MarkdownInline>
          </strong>
        )}
      </p>
      {children}
    </aside>
  );
}

/** Columns side by side where the page is wide enough, one under another where it is not. */
export function ColumnsBlock({ block, parts }: BlockProps) {
  const { items, loose } = partsNamed(block, parts, "column");
  return (
    <>
      {loose}
      <div className="columns">{items.map((item) => item.part)}</div>
    </>
  );
}

export function ColumnBlock({ block, children }: BlockProps) {
  return (
    <div className="column">
      {block.title && (
        <p className="column-title">
          <MarkdownInline>{block.title}</MarkdownInline>
        </p>
      )}
      {children}
    </div>
  );
}

/** Titled panels of equal weight, for alternatives a reader should weigh against each other. */
export function CompareBlock({ block, parts }: BlockProps) {
  const { items, loose } = partsNamed(block, parts, "panel");
  return (
    <section className="compare">
      {block.title && (
        <p className="compare-title">
          <MarkdownInline>{block.title}</MarkdownInline>
        </p>
      )}
      {loose}
      <div className="compare-panels">{items.map((item) => item.part)}</div>
    </section>
  );
}

export function PanelBlock({ block, children }: BlockProps) {
  return (
    <section className="panel">
      {block.title && (
        <p className="panel-title">
          <MarkdownInline>{block.title}</MarkdownInline>
        </p>
      )}
      <div className="panel-body">{children}</div>
    </section>
  );
}

type StepsNavProps = { at: number; count: number; onPrevious: () => void; onNext: () => void };

function StepsNav({ at, count, onPrevious, onNext }: StepsNavProps) {
  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        onNext();
      } else if (e.key === "ArrowLeft") {
        onPrevious();
      }
    },
    [onNext, onPrevious]
  );
  // The buttons stay focusable at either end so the arrow keys keep working there.
  return (
    <span className="steps-nav">
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        aria-disabled={at === 0}
        onClick={onPrevious}
        onKeyDown={onKeyDown}
      >
        <ChevronLeft size={14} aria-hidden="true" /> Previous
      </button>
      <span className="steps-position" aria-live="polite">
        Step {at + 1} of {count}
      </span>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        aria-disabled={at === count - 1}
        onClick={onNext}
        onKeyDown={onKeyDown}
      >
        Next <ChevronRight size={14} aria-hidden="true" />
      </button>
    </span>
  );
}

/**
 * A sequence read one step at a time, or all at once. The reader sets the pace and nothing is
 * recorded: any step can be reached at any time.
 */
export function StepsBlock({ block, parts }: BlockProps) {
  const { items, loose } = partsNamed(block, parts, "step");
  const last = items.length - 1;
  const [position, setPosition] = useState(0);
  const [all, setAll] = useState(false);
  const at = Math.min(position, Math.max(last, 0));
  const onPrevious = useCallback(
    () => setPosition((n) => Math.max(0, Math.min(n, last) - 1)),
    [last]
  );
  const onNext = useCallback(() => setPosition((n) => Math.min(last, n + 1)), [last]);
  const onToggleAll = useCallback(() => setAll((was) => !was), []);
  if (items.length === 0) {
    return <>{loose}</>;
  }
  return (
    <section className={`steps${all ? " steps-all" : ""}`}>
      <div className="steps-bar">
        {block.title && (
          <strong className="steps-title">
            <MarkdownInline>{block.title}</MarkdownInline>
          </strong>
        )}
        {!all && <StepsNav at={at} count={items.length} onPrevious={onPrevious} onNext={onNext} />}
        <button type="button" className="btn btn-ghost btn-sm steps-mode" onClick={onToggleAll}>
          {all ? "One step at a time" : "Show all steps"}
        </button>
      </div>
      {loose}
      <div className="steps-body">{all ? items.map((item) => item.part) : items[at].part}</div>
    </section>
  );
}

export function StepBlock({ block, children }: BlockProps) {
  return (
    <div className="step">
      {block.title && (
        <p className="step-title">
          <MarkdownInline>{block.title}</MarkdownInline>
        </p>
      )}
      {children}
    </div>
  );
}
