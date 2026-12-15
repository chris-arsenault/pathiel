import { useCallback, useMemo, useState, type ReactNode } from "react";
import { FigureNumbers, RevealContext } from "./blockContext";
import { youtubeEmbed } from "./media";
import { MarkdownChunk } from "./MarkdownProse";
import { parseBlocks, type Block, type BlockNode } from "./markdownBlocks";
import { BLOCK_VIEWS } from "./blockViews";
import { PlainBlock } from "./RichBlocks";
import type { ResourceData } from "./types";

function renderNode(node: BlockNode, at: string): ReactNode {
  return node.type === "prose" ? (
    <MarkdownChunk key={at} content={node.content} />
  ) : (
    <BlockView key={at} block={node} path={at} />
  );
}

function isReveal(node: BlockNode | undefined): boolean {
  return node?.type === "block" && node.name === "reveal";
}

/**
 * The rendered nodes in order. Reveals written one after another are joined into one list, so
 * they read as a menu of depths instead of a pile of separate boxes.
 */
function joinReveals(nodes: BlockNode[], parts: ReactNode[], path: string): ReactNode[] {
  const out: ReactNode[] = [];
  let i = 0;
  while (i < nodes.length) {
    let end = i;
    while (isReveal(nodes[end])) {
      end += 1;
    }
    if (end - i < 2) {
      out.push(parts[i]);
      i += 1;
      continue;
    }
    out.push(
      <div key={`${path}${i}-menu`} className="reveal-group">
        {parts.slice(i, end)}
      </div>
    );
    i = end;
  }
  return out;
}

/** A run of nodes: each rendered once, at the place its path names. */
function useRendered(nodes: BlockNode[], path: string) {
  return useMemo(() => {
    const parts = nodes.map((node, i) => renderNode(node, `${path}${i}`));
    return { parts, content: joinReveals(nodes, parts, path) };
  }, [nodes, path]);
}

function BlockView({ block, path }: { block: Block; path: string }) {
  const View = BLOCK_VIEWS[block.name] ?? PlainBlock;
  const { parts, content } = useRendered(block.children, `${path}.`);
  return (
    <View block={block} path={path} parts={parts}>
      {content}
    </View>
  );
}

function Nodes({ nodes, path }: { nodes: BlockNode[]; path: string }) {
  return <>{useRendered(nodes, path).content}</>;
}

/** Every block of one name in the tree, at any depth and in reading order, with its path. */
function blocksNamed(nodes: BlockNode[], name: string, path = ""): [string, Block][] {
  return nodes.flatMap((node, i) => {
    if (node.type === "prose") {
      return [];
    }
    const at = `${path}${i}`;
    const nested = blocksNamed(node.children, name, `${at}.`);
    return node.name === name ? [[at, node], ...nested] : nested;
  });
}

function revealDefaults(nodes: BlockNode[]): Record<string, boolean> {
  return Object.fromEntries(
    blocksNamed(nodes, "reveal").map(([path, block]) => [path, block.flags.includes("open")])
  );
}

function figureNumbers(nodes: BlockNode[]): Record<string, number> {
  return Object.fromEntries(blocksNamed(nodes, "figure").map(([path], i) => [path, i + 1]));
}

export function Markdown({ children }: { children: string }) {
  const nodes = useMemo(() => parseBlocks(children), [children]);
  const initial = useMemo(() => revealDefaults(nodes), [nodes]);
  const figures = useMemo(() => figureNumbers(nodes), [nodes]);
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
        <FigureNumbers.Provider value={figures}>
          <Nodes nodes={nodes} path="" />
        </FigureNumbers.Provider>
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
