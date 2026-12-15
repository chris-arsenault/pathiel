import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "./api";
import type { IndexEntry, StudioIndex } from "./authoringIndex";
import type { InstructionalDesign } from "./instructionalDesign";
import { KnowledgeForm } from "./KnowledgeForm";
import type { ContentData, LinkRef } from "./types";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function entry(id: string, title: string, data: ContentData, links: LinkRef[] = []): IndexEntry {
  return {
    collection: "sample",
    revision: 2,
    document: { id, title, summary: "", body: "Text.", tags: [], links, data },
  };
}

const answers = {
  entry_knowledge: "Counting.",
  conceptual_transition: "From totals to amounts per unit.",
  motivation: "Offers of different sizes need one scale.",
  teaching_approach: "A table scaled down to one unit.",
  formal_treatment: "The definition of a unit rate.",
  demonstration: "Compare two offers per unit.",
  depth_boundary: "Changing rates come later.",
};
const design: InstructionalDesign = {
  premise: "A rate compares two quantities that change together.",
  concepts: [{ concept_id: "sample:rate", ...answers }],
};
const teaches = (id: string): LinkRef => ({ target_id: id, relation: "teaches" });
const rate = entry("sample:rate", "Unit rate", { type: "concept" });
const ratio = entry("sample:ratio", "Ratio", { type: "concept" });
const designed = entry(
  "sample:designed",
  "Rates as comparisons",
  { type: "lesson", instructional_design: design },
  [teaches("sample:rate")]
);
const older = entry("sample:older", "An older lesson", { type: "lesson" }, [
  teaches("sample:rate"),
]);

const entries = [rate, ratio, designed, older];
const index: StudioIndex = {
  loading: false,
  refreshing: false,
  error: null,
  entries,
  collections: [{ id: "sample", title: "Sample", namespace: "sample" }],
  options: entries.map((e) => ({
    id: e.document.id,
    title: e.document.title,
    kind: e.document.data.type,
  })),
  byId: new Map(entries.map((e) => [e.document.id, e])),
  reload: vi.fn(),
};

function stubSave() {
  return vi.spyOn(api, "operation").mockResolvedValue({ saved: [{ id: "x", revision: 3 }] });
}
/** A field by the start of its label; the label also holds the field's hint. */
const named = (label: string, group?: HTMLElement) =>
  (group ? within(group) : screen).getByLabelText(new RegExp(`^${label}`)) as HTMLTextAreaElement;
const type = (label: string, value: string, group?: HTMLElement) =>
  fireEvent.change(named(label, group), { target: { value } });
const pick = (title: string) => {
  fireEvent.focus(screen.getByRole("combobox", { name: "Concepts taught" }));
  fireEvent.mouseDown(screen.getByRole("option", { name: new RegExp(title) }));
};
const intention = (title: string) =>
  screen.getByRole("group", { name: `How this lesson teaches ${title}` });
const sent = (save: ReturnType<typeof stubSave>) =>
  save.mock.calls[0][1] as { instructional_design?: InstructionalDesign; body: string };

it("asks a new lesson for its design before its text and saves one intention per concept", async () => {
  const save = stubSave();
  const onSaved = vi.fn();
  render(<KnowledgeForm index={index} existing={null} onSaved={onSaved} initialKind="lesson" />);

  // The design comes before the text, and a new lesson cannot leave it out.
  const premise = named("Premise");
  const text = named("Text");
  expect(premise.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(premise.required).toBe(true);
  expect(screen.getByText(/Pick the concepts this lesson teaches/)).toBeTruthy();

  type("Title", "Comparing offers");
  type("Premise", " One scale makes offers comparable. ");
  pick("Ratio");
  pick("Unit rate");
  for (const [title, mark] of [
    ["Ratio", "ratio"],
    ["Unit rate", "rate"],
  ]) {
    const group = intention(title);
    expect(within(group).getAllByRole("textbox")).toHaveLength(7);
    for (const label of [
      "Entry knowledge",
      "Conceptual transition",
      "Motivation",
      "Teaching approach",
      "Formal treatment",
      "Demonstration of understanding",
      "Depth boundary",
    ]) {
      type(label, `${label} for ${mark}`, group);
    }
  }
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());

  expect(save.mock.calls[0][0]).toBe("save_knowledge");
  const saved = sent(save).instructional_design;
  expect(saved?.premise).toBe("One scale makes offers comparable.");
  // One intention per taught concept, in the order the concepts were picked.
  expect(saved?.concepts.map((c) => c.concept_id)).toEqual(["sample:ratio", "sample:rate"]);
  expect(saved?.concepts[1].demonstration).toBe("Demonstration of understanding for rate");
  expect(save.mock.calls[0][1]).toMatchObject({
    links: [
      { target_id: "sample:ratio", relation: "teaches" },
      { target_id: "sample:rate", relation: "teaches" },
    ],
  });
});

it("shows a lesson's design for review and saves the revised design whole", async () => {
  const save = stubSave();
  const onSaved = vi.fn();
  render(<KnowledgeForm index={index} existing={designed} onSaved={onSaved} />);
  expect(named("Premise").value).toBe(design.premise);
  const group = intention("Unit rate");
  expect(named("Motivation", group).value).toBe(answers.motivation);
  type("Teaching approach", "Start from two real offers.", group);
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(sent(save).instructional_design).toEqual({
    premise: design.premise,
    concepts: [
      { concept_id: "sample:rate", ...answers, teaching_approach: "Start from two real offers." },
    ],
  });
});

it("leaves a lesson published without a design as it is until the author starts one", async () => {
  const save = stubSave();
  const onSaved = vi.fn();
  render(<KnowledgeForm index={index} existing={older} onSaved={onSaved} />);
  const premise = named("Premise");
  expect(premise.required).toBe(false);
  expect(screen.getByText(/This lesson was published without one/)).toBeTruthy();
  type("Text", "Text, corrected.");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(sent(save).body).toBe("Text, corrected.");
  expect("instructional_design" in sent(save)).toBe(false);

  // Once the author writes any of it, the whole design is asked for and sent.
  type("Premise", "A rate is a comparison.");
  expect(premise.required).toBe(true);
  expect(named("Motivation", intention("Unit rate")).required).toBe(true);
});

it("keeps the design section to lessons", () => {
  render(<KnowledgeForm index={index} existing={rate} onSaved={vi.fn()} />);
  expect(screen.queryByLabelText(/^Premise/)).toBeNull();
});
