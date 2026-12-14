import type { ReactNode } from "react";
import {
  AlertCircle,
  BookMarked,
  BookOpen,
  ChevronRight,
  CircleHelp,
  ClipboardCheck,
  FileText,
  Layers,
  Lightbulb,
  LoaderCircle,
  Route,
  Sigma,
  SlidersHorizontal,
  Type,
  type LucideIcon,
} from "lucide-react";
import { STATE_LABEL, type UnderstandingState } from "./library";
import type { ContentKind } from "./types";

export function PageHeader({
  title,
  meta,
  actions,
}: {
  title: string;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div className="page-header-text">
        <h1>{title}</h1>
        {meta && <p className="page-meta">{meta}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Section({
  title,
  count,
  actions,
  children,
  className = "",
}: {
  title: string;
  count?: number;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`section ${className}`}>
      <header className="section-header">
        <h2>
          {title}
          {count !== undefined && <span className="count">{count}</span>}
        </h2>
        {actions && <div className="section-actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

export function ErrorMessage({ error }: { error?: string | null }) {
  if (!error) {
    return null;
  }
  return (
    <div className="error-message" role="alert">
      <AlertCircle size={16} />
      <span>{error}</span>
    </div>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <p>{children}</p>
      {action}
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <LoaderCircle size={16} className="spin" />
      {label}…
    </div>
  );
}

const DATE_FORMAT: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
const FULL_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export function DateText({ value }: { value: string }) {
  const date = new Date(value);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  const short = date.toLocaleDateString(
    undefined,
    sameYear ? DATE_FORMAT : { ...DATE_FORMAT, year: "numeric" }
  );
  return (
    <Tip text={date.toLocaleString(undefined, FULL_FORMAT)}>
      <time dateTime={value}>{short}</time>
    </Tip>
  );
}

/** Brief supplementary detail on hover or keyboard focus. Never the only home of essential info. */
export function Tip({ text, children }: { text: string; children: ReactNode }) {
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focusable so keyboard users reach the tip
    <span className="tip" tabIndex={0}>
      {children}
      <span className="tip-body" role="tooltip">
        {text}
      </span>
    </span>
  );
}

const KIND_ICON: Record<ContentKind, LucideIcon> = {
  path: Route,
  topic: Layers,
  lesson: BookOpen,
  concept: Lightbulb,
  term: Type,
  article: FileText,
  worked_example: Sigma,
  resource: BookMarked,
  question: CircleHelp,
  assessment: ClipboardCheck,
  widget: SlidersHorizontal,
};

export function KindIcon({ kind, size = 16 }: { kind: string; size?: number }) {
  const Icon = KIND_ICON[kind as ContentKind] ?? FileText;
  return <Icon size={size} className={`kind-icon kind-${kind}`} aria-hidden="true" />;
}

/**
 * The understanding scale: an empty ring (not assessed), quarter (familiar), half (developing),
 * full (demonstrated), and a full disc with an alert ring (demonstrated but due for review).
 */
export function Glyph({ state, size = 12 }: { state: UnderstandingState; size?: number }) {
  const r = 5;
  return (
    <svg
      className={`glyph glyph-${state}`}
      width={size}
      height={size}
      viewBox="0 0 12 12"
      role="img"
      aria-label={STATE_LABEL[state]}
    >
      <circle cx="6" cy="6" r={r} className="glyph-ring" />
      {state === "familiar" && <path d="M6 6 V1 A5 5 0 0 1 11 6 Z" className="glyph-fill" />}
      {state === "developing" && <path d="M6 1 A5 5 0 0 1 6 11 Z" className="glyph-fill" />}
      {(state === "demonstrated" || state === "review_needed") && (
        <circle cx="6" cy="6" r={r} className="glyph-fill" />
      )}
    </svg>
  );
}

export function StateLabel({ state }: { state: UnderstandingState }) {
  return (
    <span className={`state-label state-${state}`}>
      <Glyph state={state} />
      {STATE_LABEL[state]}
    </span>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | "";
  options: readonly { value: T; label: ReactNode }[];
  onChange: (next: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * A list that opens on request. The summary names what is inside and how much, so a page
 * with many connections reads as a few lines until the reader asks for one of them.
 */
export function Fold({
  label,
  count,
  open,
  children,
}: {
  label: ReactNode;
  count?: number;
  /** Start open, for a list short enough to read at a glance. */
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="fold" open={open}>
      <summary>
        <ChevronRight size={14} aria-hidden="true" />
        <span>{label}</span>
        {count !== undefined && <span className="count">{count}</span>}
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="tag">{children}</span>;
}
