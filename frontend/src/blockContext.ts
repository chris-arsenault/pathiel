import { createContext, type ReactNode } from "react";
import type { Block } from "./markdownBlocks";

/**
 * What every block component receives: the block as written, its rendered content, and that
 * content one piece per child, for blocks that arrange their children themselves.
 */
export type BlockProps = { block: Block; path: string; children: ReactNode; parts: ReactNode[] };

/** Which reveals are open, by their place in the document, and how to toggle one. */
export type Reveals = { open: Record<string, boolean>; toggle: (path: string) => void };

export const RevealContext = createContext<Reveals>({ open: {}, toggle: () => undefined });

/** The number each figure carries, by its place in the document. */
export const FigureNumbers = createContext<Record<string, number>>({});

/** What the figure around a visual calls it: its number, and its caption as the page shows it. */
export type FigureName = { label: string; caption: ReactNode };

/** The figure a visual sits in, when it sits in one. */
export const FigureContext = createContext<FigureName | null>(null);

export type NamedParts = { items: { block: Block; part: ReactNode }[]; loose: ReactNode[] };

/**
 * A container's children as the blocks it is made of and anything else written inside it.
 * Publication rejects the rest, but a document that slipped through still shows all of it.
 */
export function partsNamed(block: Block, parts: ReactNode[], name: string): NamedParts {
  const found: NamedParts = { items: [], loose: [] };
  block.children.forEach((child, i) => {
    if (child.type === "block" && child.name === name) {
      found.items.push({ block: child, part: parts[i] });
    } else {
      found.loose.push(parts[i]);
    }
  });
  return found;
}
