import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown, ChevronRight, ClipboardCheck } from "lucide-react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import DOMPurify from "dompurify";
import { itemHref } from "./api";
import { youtubeEmbed } from "./media";
import { WidgetFrame } from "./WidgetFrame";
import {
  parseBlocks,
  parseCheckEmbed,
  parseWidgetEmbed,
  type Block,
  type BlockNode,
} from "./markdownBlocks";
import type { ResourceData } from "./types";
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
        </div>
      </div>
      <Link className="btn btn-primary btn-sm" to={itemHref(parsed.id)}>
        View assessment <ArrowRight size={14} />
      </Link>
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

type Reveals = { open: Record<string, boolean>; toggle: (path: string) => void };

const RevealContext = createContext<Reveals>({ open: {}, toggle: () => undefined });

/** What every block component receives: the block as written and its rendered content. */
export type BlockProps = { block: Block; path: string; children: ReactNode };

function RevealBlock({ block, path, children }: BlockProps) {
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
function PlainBlock({ block, children }: BlockProps) {
  return (
    <div className="block">
      {block.title && <p className="block-title">{block.title}</p>}
      {children}
    </div>
  );
}

const BLOCK_VIEWS: Record<string, (props: BlockProps) => ReactNode> = {
  reveal: RevealBlock,
};

function Nodes({ nodes, path }: { nodes: BlockNode[]; path: string }) {
  return (
    <>
      {nodes.map((node, i) => {
        const at = `${path}${i}`;
        if (node.type === "prose") {
          return <MarkdownChunk key={at} content={node.content} />;
        }
        const View = BLOCK_VIEWS[node.name] ?? PlainBlock;
        return (
          <View key={at} block={node} path={at}>
            <Nodes nodes={node.children} path={`${at}.`} />
          </View>
        );
      })}
    </>
  );
}

/** Every reveal in the tree, at any depth, with whether it starts open. */
function revealStates(nodes: BlockNode[], path = ""): [string, boolean][] {
  return nodes.flatMap((node, i) => {
    if (node.type === "prose") {
      return [];
    }
    const at = `${path}${i}`;
    const nested = revealStates(node.children, `${at}.`);
    return node.name === "reveal" ? [[at, node.flags.includes("open")], ...nested] : nested;
  });
}

export function Markdown({ children }: { children: string }) {
  const nodes = useMemo(() => parseBlocks(children), [children]);
  const initial = useMemo(() => Object.fromEntries(revealStates(nodes)), [nodes]);
  const [state, setState] = useState({ source: children, open: initial });
  // A new document starts from its own defaults; the reader's toggles belong to the old one.
  const open = state.source === children ? state.open : initial;
  const paths = Object.keys(initial);
  const allOpen = paths.length > 0 && paths.every((path) => open[path]);

  const toggleAll = useCallback(() => {
    setState({
      source: children,
      open: Object.fromEntries(Object.keys(initial).map((path) => [path, !allOpen])),
    });
  }, [allOpen, children, initial]);

  const toggle = useCallback(
    (path: string) => {
      setState((prev) => {
        const base = prev.source === children ? prev.open : initial;
        return { source: children, open: { ...base, [path]: !base[path] } };
      });
    },
    [children, initial]
  );
  const reveals = useMemo(() => ({ open, toggle }), [open, toggle]);

  return (
    <div className="prose">
      {paths.length > 0 && (
        <div className="reveal-bar">
          <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll}>
            {allOpen ? "Collapse reveals" : "Show all sections"}
          </button>
        </div>
      )}
      <RevealContext.Provider value={reveals}>
        <Nodes nodes={nodes} path="" />
      </RevealContext.Provider>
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
