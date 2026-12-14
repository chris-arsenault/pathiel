import { itemHref } from "./api";
import type { Instruction } from "./instruction";
export type Relation =
  | "prerequisite"
  | "related"
  | "extension"
  | "reference"
  | "contains"
  | "progression"
  | "assesses"
  | "embeds"
  | "covers"
  | "teaches"
  | "demonstrates"
  | "part_of"
  | "aligns";
export type LinkRef = {
  target_id: string;
  relation: Relation;
  locator?: string;
  explanation?: string;
  start_seconds?: number;
  end_seconds?: number;
};
export type ConceptLink = LinkRef & { source_id: string };

export function conceptIds(data: Instruction, id: string, objective?: string | null) {
  if (data.items[id]?.kind === "concept") {
    return [id];
  }
  return (
    data.owners.find((o) => o.id === id)?.objectives.find((o) => o.id === objective)?.concept_ids ??
    []
  );
}

export function coverageHref(link: ConceptLink) {
  const query = new URLSearchParams();
  if (link.start_seconds != null) {
    query.set("start", String(link.start_seconds));
  }
  if (link.end_seconds != null) {
    query.set("end", String(link.end_seconds));
  }
  return itemHref(link.source_id) + (query.size ? "?" + query : "");
}

export function coverageLabel(link: ConceptLink) {
  const clock = (s: number) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  const start = link.start_seconds;
  const end = link.end_seconds;
  const rangeEnd = end == null ? "" : "–" + clock(end);
  const segment = start == null ? "" : clock(start) + rangeEnd;
  return [link.locator, segment].filter(Boolean).join(" · ");
}

export function conceptRole(kind?: string) {
  switch (kind) {
    case "lesson":
      return "teaches";
    case "concept":
      return "part_of";
    case "worked_example":
      return "demonstrates";
    default:
      return "";
  }
}
export const CONCEPT_KINDS = ["concept"];
