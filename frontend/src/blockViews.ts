import type { ReactNode } from "react";
import type { BlockProps } from "./blockContext";
import { DefinitionBlock, FigureBlock, RevealBlock } from "./RichBlocks";

/** The component that draws each block the vocabulary names. */
export const BLOCK_VIEWS: Record<string, (props: BlockProps) => ReactNode> = {
  reveal: RevealBlock,
  figure: FigureBlock,
  definition: DefinitionBlock,
};
