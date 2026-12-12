import { useEffect, useId, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import DOMPurify from "dompurify";
import { ExternalLink } from "lucide-react";
import { itemHref } from "./api";
import { youtubeEmbed } from "./media";
import type { ResourceData } from "./types";
import "katex/dist/katex.min.css";
import "highlight.js/styles/github.css";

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
          theme: "neutral",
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

function extractMermaidCode(children: ReactNode): string | null {
  const child = Array.isArray(children) ? children[0] : children;
  if (!child || typeof child !== "object" || !("props" in child)) {
    return null;
  }
  const props = child.props as { className?: string; children?: unknown };
  if (props.className?.includes("language-mermaid") && typeof props.children === "string") {
    return props.children;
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
    const mermaidCode = extractMermaidCode(children);
    if (mermaidCode !== null) {
      return <MermaidDiagram code={mermaidCode} />;
    }
    return <pre {...props}>{children}</pre>;
  },
  img: ({ src, alt }) => (
    <img loading="lazy" src={src} alt={alt ?? ""} referrerPolicy="no-referrer" />
  ),
};

export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose">
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        urlTransform={transformUrl}
        components={MARKDOWN_COMPONENTS}
      >
        {children}
      </ReactMarkdown>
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
  return (
    <div className="resource-player">
      {src && (
        <iframe
          title={title}
          src={src}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          allow="encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      )}
      <a className="button secondary" href={resource.url} target="_blank" rel="noopener noreferrer">
        Open original resource <ExternalLink size={14} />
      </a>
    </div>
  );
}
