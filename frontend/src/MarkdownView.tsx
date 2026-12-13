import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, ChevronDown, ChevronRight, ClipboardCheck } from "lucide-react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import DOMPurify from "dompurify";
import { attemptHref, itemHref, operation } from "./api";
import { useAction } from "./hooks";
import { ErrorMessage } from "./components";
import { youtubeEmbed } from "./media";
import { startLocalAssessment } from "./localPractice";
import { useSession } from "./sessionContext";
import { WidgetFrame } from "./WidgetFrame";
import {
  parseCheckEmbed,
  parseRevealBlocks,
  parseWidgetEmbed,
  type MarkdownSegment,
} from "./markdownBlocks";
import type { AttemptDetail, ResourceData } from "./types";
import "katex/dist/katex.min.css";

const MERMAID_THEME = {
  fontFamily: "IBM Plex Sans, sans-serif",
  fontSize: "14px",
  primaryColor: "#ffffff",
  primaryBorderColor: "#8f99a8",
  primaryTextColor: "#1e2227",
  lineColor: "#5f6670",
};

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS = [rehypeKatex, rehypeHighlight];

function transformUrl(url: string): string {
  return url.startsWith("pathiel:") ? url : defaultUrlTransform(url);
}

type MermaidState = {
  code: string;
  svg: string;
  error: boolean;
};

function MermaidDiagram({ code }: { code: string }) {
  const id = useId().replaceAll(":", "").replaceAll("«", "").replaceAll("»", "");
  const [state, setState] = useState<MermaidState>({ code: "", svg: "", error: false });

  useEffect(() => {
    let active = true;
    import("mermaid")
      .then(async ({ default: mermaid }) => {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "base",
          themeVariables: MERMAID_THEME,
          flowchart: { htmlLabels: false },
        });
        const result = await mermaid.render(`pathiel-diagram-${id}`, code);
        if (active) {
          const sanitized = DOMPurify.sanitize(result.svg, {
            USE_PROFILES: { svg: true, svgFilters: true },
          });
          setState({ code, svg: sanitized, error: false });
        }
      })
      .catch(() => {
        if (active) {
          setState({ code, svg: "", error: true });
        }
      });
    return () => {
      active = false;
    };
  }, [code, id]);

  if (state.code !== code) {
    return <div className="muted">Rendering diagram…</div>;
  }
  if (state.error) {
    return <pre>{code}</pre>;
  }
  return <div className="diagram" dangerouslySetInnerHTML={{ __html: state.svg }} />;
}

function EmbeddedWidget({ raw }: { raw: string }) {
  const parsed = useMemo(() => parseWidgetEmbed(raw), [raw]);
  if ("error" in parsed) {
    return (
      <div className="widget-card widget-recovery" role="alert">
        {parsed.error}
      </div>
    );
  }
  return (
    <WidgetFrame
      widgetId={parsed.id}
      props={parsed.props}
      caption={parsed.caption}
      initialHeight={parsed.height}
    />
  );
}

function EmbeddedCheck({ raw }: { raw: string }) {
  const parsed = useMemo(() => parseCheckEmbed(raw), [raw]);
  const nav = useNavigate();
  const action = useAction();
  const session = useSession();
  const id = "id" in parsed ? parsed.id : "";

  const start = useCallback(() => {
    if (!id) {
      return;
    }
    action.run(
      () =>
        session.isAnonymous
          ? startLocalAssessment(id)
          : operation<AttemptDetail>("start_assessment", { id }),
      (d) => nav(attemptHref(d.attempt.id))
    );
  }, [action, id, nav, session.isAnonymous]);

  if ("error" in parsed) {
    return (
      <div className="inline-check inline-check-err" role="alert">
        {parsed.error}
      </div>
    );
  }
  return (
    <div className="inline-check">
      <div className="inline-check-main">
        <ClipboardCheck size={16} aria-hidden="true" />
        <div>
          <strong>{parsed.title ?? "Check your understanding"}</strong>
          <div className="inline-check-sub">
            Independent assessment · <Link to={itemHref(parsed.id)}>View details</Link>
          </div>
        </div>
      </div>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={action.pending}
        onClick={start}
      >
        {session.isAnonymous ? "Practice check" : "Start check"} <ArrowRight size={14} />
      </button>
      <ErrorMessage error={action.error} />
    </div>
  );
}

function extractFenceCode(children: ReactNode): { lang: string; code: string } | null {
  const child = Array.isArray(children) ? children[0] : children;
  if (!child || typeof child !== "object" || !("props" in child)) {
    return null;
  }
  const props = child.props as { className?: string; children?: unknown };
  if (typeof props.children !== "string" || !props.className) {
    return null;
  }
  for (const token of props.className.split(/\s+/)) {
    if (token.startsWith("language-")) {
      return { lang: token.slice("language-".length), code: props.children };
    }
  }
  return null;
}

const MARKDOWN_COMPONENTS: Components = {
  a: ({ href, children }) => {
    if (href?.startsWith("pathiel:")) {
      return <Link to={itemHref(href.slice("pathiel:".length))}>{children}</Link>;
    }
    return (
      <a href={href} target="_blank" rel="noreferrer noopener">
        {children}
      </a>
    );
  },
  pre: ({ children, node: _node, ...props }) => {
    const fence = extractFenceCode(children);
    if (fence?.lang === "mermaid") {
      return <MermaidDiagram code={fence.code} />;
    }
    if (fence?.lang === "widget") {
      return <EmbeddedWidget raw={fence.code} />;
    }
    if (fence?.lang === "check") {
      return <EmbeddedCheck raw={fence.code} />;
    }
    return <pre {...props}>{children}</pre>;
  },
  img: ({ src, alt }) => (
    <img loading="lazy" src={src} alt={alt ?? ""} referrerPolicy="no-referrer" />
  ),
};

function MarkdownChunk({ content }: { content: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={REMARK_PLUGINS}
      rehypePlugins={REHYPE_PLUGINS}
      urlTransform={transformUrl}
      components={MARKDOWN_COMPONENTS}
    >
      {content}
    </ReactMarkdown>
  );
}

function RevealBlock({
  index,
  title,
  content,
  open,
  onToggle,
}: {
  index: number;
  title: string;
  content: string;
  open: boolean;
  onToggle: (index: number) => void;
}) {
  return (
    <section className={`reveal-block${open ? " open" : ""}`}>
      <button
        type="button"
        className="reveal-toggle"
        aria-expanded={open}
        onClick={() => onToggle(index)}
      >
        {open ? (
          <ChevronDown size={15} aria-hidden="true" />
        ) : (
          <ChevronRight size={15} aria-hidden="true" />
        )}
        <span>{title}</span>
      </button>
      {open && (
        <div className="reveal-body">
          <MarkdownChunk content={content} />
        </div>
      )}
    </section>
  );
}

function initialOpenState(segments: MarkdownSegment[]): Record<number, boolean> {
  const open: Record<number, boolean> = {};
  segments.forEach((seg, idx) => {
    if (seg.type === "reveal") {
      open[idx] = seg.defaultOpen;
    }
  });
  return open;
}

export function Markdown({ children }: { children: string }) {
  const segments = useMemo(() => parseRevealBlocks(children), [children]);
  const revealIndices = useMemo(
    () => segments.map((seg, idx) => (seg.type === "reveal" ? idx : -1)).filter((idx) => idx >= 0),
    [segments]
  );
  const [state, setState] = useState(() => ({
    source: children,
    map: initialOpenState(segments),
  }));
  const openMap = useMemo(
    () => (state.source === children ? state.map : initialOpenState(segments)),
    [children, segments, state.map, state.source]
  );

  const allOpen = revealIndices.length > 0 && revealIndices.every((idx) => Boolean(openMap[idx]));

  const toggleAll = useCallback(() => {
    const next = !allOpen;
    const updated: Record<number, boolean> = {};
    for (const idx of revealIndices) {
      updated[idx] = next;
    }
    setState({ source: children, map: updated });
  }, [allOpen, children, revealIndices]);

  const toggleOne = useCallback(
    (idx: number) => {
      setState((prev) => {
        const base = prev.source === children ? prev.map : initialOpenState(segments);
        return { source: children, map: { ...base, [idx]: !base[idx] } };
      });
    },
    [children, segments]
  );

  return (
    <div className="prose">
      {revealIndices.length > 0 && (
        <div className="reveal-bar">
          <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll}>
            {allOpen ? "Collapse reveals" : "Show all sections"}
          </button>
        </div>
      )}
      {segments.map((seg, idx) =>
        seg.type === "prose" ? (
          <MarkdownChunk key={`p-${idx}`} content={seg.content} />
        ) : (
          <RevealBlock
            key={`r-${idx}`}
            index={idx}
            title={seg.title}
            content={seg.content}
            open={Boolean(openMap[idx])}
            onToggle={toggleOne}
          />
        )
      )}
    </div>
  );
}

export function ResourcePlayer({
  resource,
  title,
  start,
  end,
}: {
  resource: ResourceData;
  title: string;
  start?: number | null;
  end?: number | null;
}) {
  const src = youtubeEmbed(resource.url, start, end);
  if (!src) {
    return null;
  }
  return (
    <div className="player">
      <iframe
        title={title}
        src={src}
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        allow="encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
      />
    </div>
  );
}
