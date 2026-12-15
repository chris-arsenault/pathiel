import { operation } from "./api";
import type { Instruction } from "./instruction";
import type { Block } from "./markdownBlocks";

/** How many levels of parts a tree follows. Publication keeps part_of links acyclic. */
const MAX_DEPTH = 6;

const LINK = "](pathiel:";

/** The ids of the items a block's own text links to, in the order written. */
export function linkedIds(block: Block): string[] {
  const ids: string[] = [];
  for (const node of block.children) {
    const pieces = node.type === "prose" ? node.content.split(LINK).slice(1) : [];
    for (const piece of pieces) {
      const id = piece.slice(0, Math.max(piece.indexOf(")"), 0)).trim();
      if (id && !ids.includes(id)) {
        ids.push(id);
      }
    }
  }
  return ids;
}

/** The parts of each concept, by the concept's id. */
export type Parts = Record<string, string[]>;

/** The parts of each concept, read level by level from the part_of links of the library. */
export async function loadParts(roots: string[]): Promise<Parts> {
  const parts: Parts = {};
  const seen = new Set(roots);
  let level = roots;
  for (let depth = 0; depth < MAX_DEPTH && level.length > 0; depth += 1) {
    const data = await operation<Instruction>("get_instruction", { item_ids: level });
    const wholes = new Set(level);
    level = [];
    for (const link of data.concept_links ?? []) {
      if (link.relation !== "part_of" || !wholes.has(link.target_id)) {
        continue;
      }
      const known = (parts[link.target_id] ??= []);
      if (!known.includes(link.source_id)) {
        known.push(link.source_id);
      }
      if (!seen.has(link.source_id)) {
        seen.add(link.source_id);
        level.push(link.source_id);
      }
    }
  }
  return parts;
}

function linkText(title: string): string {
  return title.replaceAll("\\", "\\\\").replaceAll("[", "\\[").replaceAll("]", "\\]");
}

/**
 * The tree as a nested Markdown list of links, so it is drawn, and its concepts previewed,
 * exactly as a tree the author wrote out.
 */
export function treeMarkdown(roots: string[], parts: Parts, titleOf: (id: string) => string) {
  const lines: string[] = [];
  const add = (id: string, depth: number, above: string[]) => {
    lines.push(`${"  ".repeat(depth)}- [${linkText(titleOf(id))}](pathiel:${id})`);
    if (above.includes(id)) {
      return;
    }
    const below = [...(parts[id] ?? [])].sort((a, b) => titleOf(a).localeCompare(titleOf(b)));
    for (const part of below) {
      add(part, depth + 1, [...above, id]);
    }
  };
  for (const root of roots) {
    add(root, 0, []);
  }
  return lines.join("\n");
}
