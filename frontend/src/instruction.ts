import { itemHref, operation, pathHref } from "./api";
import { useLoad } from "./hooks";
import { useSession } from "./sessionContext";
import type { ContentKind, PathDetail, ResourceUse } from "./types";

export type Objective = { id: string; text: string; concept_ids?: string[] };
export type TopicData = {
  type: "topic";
  objectives: Objective[];
  materials: string[];
  resources: ResourceUse[];
  assessments: string[];
  depth: string;
  sections?: InstructionSection[];
};
export type Material = {
  item_id: string;
  role: "instruction" | "prerequisite" | "reference" | "extension";
  required: boolean;
  objective_ids: string[];
  lesson_id?: string;
};
export type InstructionSection = {
  id: string;
  title: string;
  description: string;
  objective_ids: string[];
  prerequisites: string[];
  materials: Material[];
  assessments: string[];
};
export type Owner = {
  id: string;
  kind: "path" | "topic" | "lesson";
  title: string;
  objectives: Objective[];
  assessments: string[];
  resources: ResourceUse[];
  sections: InstructionSection[];
};
export type Instruction = Pick<PathDetail, "activity" | "understanding"> & {
  owners: Owner[];
  concept_links?: import("./concepts").ConceptLink[];
  practice?: { concept_id: string; assessment_id: string }[];
  items: Record<string, { title: string; kind: ContentKind; assessments: string[] }>;
};
export type Placement = { topic: Owner; section: InstructionSection; material: Material };

export function useInstruction(ids: string[]) {
  const role = useSession().role;
  const item_ids = [...new Set(ids)].sort();
  return useLoad(
    () =>
      item_ids.length
        ? operation<Instruction>("get_instruction", { item_ids })
        : Promise.resolve(null),
    `instruction:${role}:${JSON.stringify(item_ids)}`
  );
}

export function sectionHref(topic: Owner, section: InstructionSection, path?: string | null) {
  return (
    itemHref(topic.id) +
    (path ? "?path=" + encodeURIComponent(path) : "") +
    "#section-" +
    section.id
  );
}

export function materialHref({ topic, section, material }: Placement, path?: string | null) {
  const params = new URLSearchParams({ topic: topic.id, section: section.id });
  if (path) {
    params.set("path", path);
  }
  return itemHref(material.item_id) + "?" + params;
}

export function placements(topic: Owner): Placement[] {
  return topic.sections.flatMap((section) =>
    section.materials.map((material) => ({ topic, section, material }))
  );
}

export function guided({ material }: Placement) {
  return material.role === "instruction" && !material.lesson_id;
}

export function alignedIds({ material, section }: Placement) {
  if (material.objective_ids.length) {
    return material.objective_ids;
  }
  const parent = section.materials.find((m) => m.item_id === material.lesson_id && !m.lesson_id);
  return parent?.objective_ids.length ? parent.objective_ids : section.objective_ids;
}

export function alignedMaterials(data: Instruction, id: string, objective?: string | null) {
  return data.owners.flatMap(placements).filter((p) => {
    if (p.topic.id === id) {
      return !objective || alignedIds(p).includes(objective);
    }
    // A concept or term can itself be a question target.
    if (objective) {
      return false;
    }
    return (
      p.material.item_id === id ||
      p.topic.objectives.some((o) => o.concept_ids?.includes(id) && alignedIds(p).includes(o.id))
    );
  });
}

export function objectiveText(data: Instruction | null, id: string, objective?: string | null) {
  return data?.owners.find((o) => o.id === id)?.objectives.find((o) => o.id === objective)?.text;
}

export function assessmentScopes(data: Instruction, id: string) {
  return data.owners.flatMap((owner) => {
    const scopes = owner.sections
      .filter((s) => s.assessments.includes(id))
      .map((s) => ({
        href: sectionHref(owner, s),
        label: "Section · " + owner.title + " / " + s.title,
      }));
    if (owner.assessments.includes(id)) {
      scopes.push({
        href: owner.kind === "path" ? pathHref(owner.id) : itemHref(owner.id),
        label: owner.kind[0].toUpperCase() + owner.kind.slice(1) + " · " + owner.title,
      });
    }
    return scopes;
  });
}
