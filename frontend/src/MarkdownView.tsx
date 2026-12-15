import { useCallback, useMemo, useState } from "react";
import { FigureNumbers, RevealContext } from "./blockContext";
import { youtubeEmbed } from "./media";
import { MarkdownChunk } from "./MarkdownProse";
import { parseBlocks, type Block, type BlockNode } from "./markdownBlocks";
import { BLOCK_VIEWS } from "./blockViews";
import { PlainBlock } from "./RichBlocks";
import type { ResourceData } from "./types";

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
