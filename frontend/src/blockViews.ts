import type { ReactNode } from "react";
import type { BlockProps } from "./blockContext";
import {
  AsideBlock,
  ColumnBlock,
  ColumnsBlock,
  CompareBlock,
  PanelBlock,
  StepBlock,
  StepsBlock,
  TabBlock,
  TabsBlock,
} from "./LayoutBlocks";
import { AnnotateBlock, TreeBlock } from "./ExplainBlocks";
import { DefinitionBlock, FigureBlock, RevealBlock } from "./RichBlocks";

/** The component that draws each block the vocabulary names. */
export const BLOCK_VIEWS: Record<string, (props: BlockProps) => ReactNode> = {
  reveal: RevealBlock,
  figure: FigureBlock,
  definition: DefinitionBlock,
  aside: AsideBlock,
  columns: ColumnsBlock,
  column: ColumnBlock,
  compare: CompareBlock,
  panel: PanelBlock,
  steps: StepsBlock,
  step: StepBlock,
  tabs: TabsBlock,
  tab: TabBlock,
  tree: TreeBlock,
  annotate: AnnotateBlock,
};
