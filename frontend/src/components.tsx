import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  LoaderCircle,
} from "lucide-react";
import { displayKind, itemHref, pathHref } from "./api";
import type { Summary, Understanding } from "./types";

export function PageHeading({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {actions && <div className="heading-actions">{actions}</div>}
    </header>
  );
}

export function Panel({
  title,
  subtitle,
  actions,
  children,
  className = "",
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      {(title || actions) && (
        <header className="panel-heading">
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p className="muted">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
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
      <AlertCircle size={17} />
      {error}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <BookOpen size={22} />
      <div>{children}</div>
    </div>
  );
}

export function Loading() {
  return (
    <div className="loading" role="status">
      <LoaderCircle size={20} />
      Loading workspace…
    </div>
  );
}

export function Badge({ children, tone = "" }: { children: ReactNode; tone?: string }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function DateText({ value }: { value: string }) {
  const formatted = new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return <time dateTime={value}>{formatted}</time>;
}

export function ContentRow({
  item,
}: {
  item: Pick<Summary, "id" | "kind" | "title" | "summary" | "tags">;
}) {
  const destination = item.kind === "path" ? pathHref(item.id) : itemHref(item.id);
  const tags = item.tags?.slice(0, 4) ?? [];
  return (
    <Link className="content-row" to={destination}>
      <div className="content-row-icon">
        <BookOpen size={18} />
      </div>
      <div className="content-row-text">
        <div className="row-title">{item.title}</div>
        {item.summary && <p>{item.summary}</p>}
        <div className="micro">
          {displayKind(item.kind)}
          {tags.length > 0 ? ` · ${tags.join(", ")}` : ""}
        </div>
      </div>
      <ArrowRight size={16} className="muted" />
    </Link>
  );
}

export function StatusIcon({ status }: { status?: string }) {
  if (status === "completed") {
    return <CheckCircle2 className="success" size={17} />;
  }
  return <Circle className="muted" size={17} />;
}

function understandingTone(state: Understanding["state"]): string {
  if (state === "demonstrated") {
    return "success";
  }
  if (state === "developing" || state === "review_needed") {
    return "warning";
  }
  return "";
}

export function UnderstandingRow({ item }: { item: Understanding }) {
  return (
    <div className="understanding-row">
      <div>
        <Link to={itemHref(item.target_id)} className="row-title">
          {item.title}
        </Link>
        <div className="micro">
          {displayKind(item.dimension)}
          {item.objective_id ? ` · ${item.objective_id}` : ""}
          {item.evidence_count ? ` · ${item.evidence_count} records` : ""}
        </div>
        <p>{item.detail}</p>
        {item.rationale && <div className="micro">{item.rationale}</div>}
      </div>
      <div className="right-stack">
        <Badge tone={understandingTone(item.state)}>{displayKind(item.state)}</Badge>
        {item.has_conflict && <Badge tone="warning">Conflicting</Badge>}
        <span className="micro">
          <DateText value={item.last_evidence} />
        </span>
      </div>
    </div>
  );
}
