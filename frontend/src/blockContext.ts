import { createContext, type ReactNode } from "react";
import type { Block } from "./markdownBlocks";

/** What every block component receives: the block as written and its rendered content. */
export type BlockProps = { block: Block; path: string; children: ReactNode };

/** Which reveals are open, by their place in the document, and how to toggle one. */
export type Reveals = { open: Record<string, boolean>; toggle: (path: string) => void };

export const RevealContext = createContext<Reveals>({ open: {}, toggle: () => undefined });

/** The number each figure carries, by its place in the document. */
export const FigureNumbers = createContext<Record<string, number>>({});
