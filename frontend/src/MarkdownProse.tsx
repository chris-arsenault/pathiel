import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, ClipboardCheck, LocateFixed } from "lucide-react";
import ReactMarkdown, { defaultUrlTransform, type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { itemHref } from "./api";
import { ArconisEmbed } from "./ArconisEmbed";
import { VoltafloraEmbed } from "./VoltafloraEmbed";
import { VolvelleCueLink } from "volvelle/viewer";
import { ConceptPreview } from "./ConceptPreview";
import { remarkDisplayMath } from "./displayMath";
import { Enlargeable } from "./Enlarge";
import { useLibrary } from "./library";
import { PinnableEmbed } from "./PinnedWidgetDock";
import {
  embedLessonHref,
  enrichVoltafloraUrl,
  parseVoltafloraHostAction,
  postToHost,
  useReadingDoc,
} from "./readingDocContext";
import { WidgetFrame } from "./WidgetFrame";
import { parseArconisEmbed, parseCheckEmbed, parseWidgetEmbed } from "./markdownBlocks";
import { sanitizeDiagram, sanitizeDrawing } from "./safeSvg";
import { parseVoltafloraEmbed } from "./voltafloraEmbedConfig";
import "katex/dist/katex.min.css";

const MERMAID_THEME = {
  fontFamily: "IBM Plex Sans, sans-serif",
  fontSize: "14px",
  primaryColor: "#ffffff",
  primaryBorderColor: "#8f99a8",
  primaryTextColor: "#1e2227",
  lineColor: "#5f6670",
};

const INLINE_REMARK_PLUGINS = [remarkGfm, remarkMath];
const REMARK_PLUGINS = [...INLINE_REMARK_PLUGINS, remarkDisplayMath];
// Fences the page draws itself reach their components as the text the author wrote.
const HIGHLIGHT_OPTIONS = {
  plainText: ["svg", "mermaid", "widget", "check", "arconis", "voltaflora"],
};
/**
 * `\term{n}{...}` marks part of a formula as term n of an annotated equation. It becomes a
 * `data-term` attribute, the only HTML attribute a formula is trusted to set.
 */
const TERM_MACRO = { "\\term": "\\htmlData{term=#1}{#2}" };
const KATEX_OPTIONS = {
  trust: (context: { command: string; attributes?: Record<string, string> }) =>
    context.command === "\\htmlData" &&
    Object.keys(context.attributes ?? {}).every((name) => name === "data-term"),
  strict: (code: string) => (code === "htmlExtension" ? "ignore" : "warn"),
};
/** Each piece of text gets its own macro table, so a formula's `\gdef` stays where it was written. */
const katexWithTerms: typeof rehypeKatex = () => (tree, file) =>
  rehypeKatex({ ...KATEX_OPTIONS, macros: { ...TERM_MACRO } })(tree, file);
const REHYPE_PLUGINS: Options["rehypePlugins"] = [
  katexWithTerms,
  [rehypeHighlight, HIGHLIGHT_OPTIONS],
];

function transformUrl(url: string): string {
  if (url.startsWith("pathiel:") || url.startsWith("vf:") || url.startsWith("vv:")) {
    return url;
  }
  return defaultUrlTransform(url);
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
        });
        const result = await mermaid.render(`pathiel-diagram-${id}`, code);
        if (active) {
          const sanitized = sanitizeDiagram(result.svg);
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
  return <Enlargeable kind="diagram" className="diagram" html={state.svg} />;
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
  const label = parsed.caption?.trim() || parsed.id;
  return (
    <PinnableEmbed label={label}>
      <WidgetFrame
        widgetId={parsed.id}
        props={parsed.props}
        caption={parsed.caption}
        initialHeight={parsed.height}
      />
    </PinnableEmbed>
  );
}

function PinnableVoltaflora({ raw }: { raw: string }) {
  const parsed = useMemo(() => parseVoltafloraEmbed(raw), [raw]);
  if ("error" in parsed) {
    return <VoltafloraEmbed raw={raw} />;
  }
  const label = parsed.title?.trim() || parsed.seedbank;
  return (
    <PinnableEmbed label={label}>
      <VoltafloraEmbed raw={raw} />
    </PinnableEmbed>
  );
}

function PinnableArconis({ raw }: { raw: string }) {
  const parsed = useMemo(() => parseArconisEmbed(raw), [raw]);
  if ("error" in parsed) {
    return <ArconisEmbed raw={raw} />;
  }
  const label = parsed.caption?.trim() || parsed.focus?.trim() || "Diagram";
  return (
    <PinnableEmbed label={label}>
      <ArconisEmbed raw={raw} />
    </PinnableEmbed>
  );
}

function EmbeddedCheck({ raw }: { raw: string }) {
  const [params] = useSearchParams();
  const docMeta = useReadingDoc();
  const pathId = params.get("path");
  const parsed = useMemo(() => parseCheckEmbed(raw), [raw]);
  if ("error" in parsed) {
    return (
      <div className="inline-check inline-check-err" role="alert">
        {parsed.error}
      </div>
    );
  }
  const href = itemHref(parsed.id, pathId);
  return (
    <div className="inline-check">
      <div className="inline-check-main">
        <ClipboardCheck size={16} aria-hidden="true" />
        <div>
          <strong>{parsed.title ?? "Check your understanding"}</strong>
        </div>
      </div>
      {docMeta?.embedded ? (
        <a className="btn btn-primary btn-sm" href={href} target="_blank" rel="noreferrer noopener">
          View assessment <ArrowRight size={14} />
        </a>
      ) : (
        <Link className="btn btn-primary btn-sm" to={href}>
          View assessment <ArrowRight size={14} />
        </Link>
      )}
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

/** A fenced `svg` block: the author's own vector drawing, shown inline once made safe. */
function Drawing({ code }: { code: string }) {
  const svg = useMemo(() => sanitizeDrawing(code), [code]);
  if (!svg) {
    return <pre>{code}</pre>;
  }
  return <Enlargeable kind="drawing" className="drawing" html={svg} />;
}

/** Whether a picture has its paragraph to itself. One set inside a sentence or a link does not. */
const AloneInParagraph = createContext(false);

/**
 * A picture. One with a paragraph to itself is something to look at closely, so it enlarges
 * once it has loaded.
 */
function Picture({ src, alt }: { src?: string; alt?: string }) {
  const alone = useContext(AloneInParagraph);
  const [loaded, setLoaded] = useState(false);
  const onLoad = useCallback(() => setLoaded(true), []);
  const img = (
    <img loading="lazy" src={src} alt={alt ?? ""} referrerPolicy="no-referrer" onLoad={onLoad} />
  );
  if (!alone) {
    return img;
  }
  return (
    <Enlargeable kind="image" title={alt} inline ready={loaded}>
      {img}
    </Enlargeable>
  );
}

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractText).join("");
  }
  if (node && typeof node === "object" && "props" in node) {
    return extractText((node as { props?: { children?: ReactNode } }).props?.children);
  }
  return "";
}

/**
 * A link to a library item. A concept or term explains itself where it is mentioned; anything
 * else is somewhere to go.
 */
function ItemLink({ id, children }: { id: string; children: ReactNode }) {
  const [params] = useSearchParams();
  const docMeta = useReadingDoc();
  const pathId = params.get("path");
  const item = useLibrary().byId.get(id);
  if (item?.kind === "concept" || item?.kind === "term") {
    return (
      <ConceptPreview item={item} summary={<MarkdownInline>{item.summary}</MarkdownInline>}>
        {children}
      </ConceptPreview>
    );
  }
  if (docMeta?.embedded) {
    if (item?.kind === "lesson") {
      return (
        <Link
          to={embedLessonHref(id, {
            topicId: docMeta.topicId,
            sectionId: docMeta.sectionId,
            pathId: docMeta.pathId,
            theme: docMeta.theme,
          })}
        >
          {children}
        </Link>
      );
    }
    return (
      <a href={itemHref(id, pathId)} target="_blank" rel="noreferrer noopener">
        {children}
      </a>
    );
  }
  return <Link to={itemHref(id, pathId)}>{children}</Link>;
}

/** An interactive spotlight cue (`[Label](vf:target)`) that highlights a control in Voltaflora. */
function StudioCueLink({ target, children }: { target: string; children: ReactNode }) {
  const docMeta = useReadingDoc();
  const embedded = Boolean(docMeta?.embedded);
  const label = extractText(children).trim() || target;
  const onClick = useCallback(() => {
    if (!embedded) {
      return;
    }
    postToHost({ type: "pathiel:vf-spotlight", target, label });
  }, [embedded, label, target]);

  return (
    <button
      type="button"
      className="vf-cue-btn"
      data-vf-target={target}
      data-embedded={embedded ? "true" : "false"}
      title={
        embedded
          ? "Highlight in Voltaflora Studio"
          : "Highlights this control when opened inside Voltaflora Studio"
      }
      onClick={onClick}
    >
      <LocateFixed size={13} aria-hidden="true" />
      <span>{children}</span>
    </button>
  );
}

function ExternalLink({ href, children }: { href?: string; children: ReactNode }) {
  const docMeta = useReadingDoc();
  const resolvedHref = href ? enrichVoltafloraUrl(href, docMeta) : href;
  const hostAction =
    docMeta?.embedded && resolvedHref ? parseVoltafloraHostAction(resolvedHref, docMeta) : null;

  const onClick = useCallback(
    (e: MouseEvent<HTMLAnchorElement>) => {
      if (!hostAction || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      if (postToHost(hostAction)) {
        e.preventDefault();
      }
    },
    [hostAction]
  );

  return (
    <a href={resolvedHref} target="_blank" rel="noreferrer noopener" onClick={onClick}>
      {children}
    </a>
  );
}

const FENCE_VIEWS: Record<string, (code: string) => ReactNode> = {
  mermaid: (code) => <MermaidDiagram code={code} />,
  arconis: (code) => <PinnableArconis raw={code} />,
  voltaflora: (code) => <PinnableVoltaflora raw={code} />,
  widget: (code) => <EmbeddedWidget raw={code} />,
  check: (code) => <EmbeddedCheck raw={code} />,
  svg: (code) => <Drawing code={code} />,
};

const MARKDOWN_COMPONENTS: Components = {
  a: ({ href, children }) => {
    if (href?.startsWith("pathiel:")) {
      return <ItemLink id={href.slice("pathiel:".length)}>{children}</ItemLink>;
    }
    if (href?.startsWith("vf:")) {
      return <StudioCueLink target={href.slice("vf:".length)}>{children}</StudioCueLink>;
    }
    if (href?.startsWith("vv:")) {
      return <VolvelleCueLink cue={href}>{children}</VolvelleCueLink>;
    }
    return <ExternalLink href={href}>{children}</ExternalLink>;
  },
  pre: ({ children, node: _node, ...props }) => {
    const fence = extractFenceCode(children);
    const renderFence = fence ? FENCE_VIEWS[fence.lang] : undefined;
    if (fence && renderFence) {
      return renderFence(fence.code);
    }
    return <pre {...props}>{children}</pre>;
  },
  p: ({ children, node, ...props }) => {
    const only = node?.children.length === 1 ? node.children[0] : undefined;
    const alone = only?.type === "element" && only.tagName === "img";
    return (
      <p {...props}>
        <AloneInParagraph.Provider value={alone}>{children}</AloneInParagraph.Provider>
      </p>
    );
  },
  img: ({ src, alt }) => <Picture src={src} alt={alt} />,
  // A table wider than the column scrolls inside its own box, so the page never does.
  table: ({ children, node: _node, ...props }) => (
    <div className="table-scroll">
      <table {...props}>{children}</table>
    </div>
  ),
};

/** One run of prose: Markdown with math, code, diagrams, drawings, checks and widgets. */
export function MarkdownChunk({ content }: { content: string }) {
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

const INLINE_COMPONENTS: Components = {
  ...MARKDOWN_COMPONENTS,
  p: ({ children }) => <>{children}</>,
};

/** A title or caption: one line of Markdown, with math and links, and no paragraph around it. */
export function MarkdownInline({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={INLINE_REMARK_PLUGINS}
      rehypePlugins={REHYPE_PLUGINS}
      urlTransform={transformUrl}
      components={INLINE_COMPONENTS}
    >
      {children}
    </ReactMarkdown>
  );
}
