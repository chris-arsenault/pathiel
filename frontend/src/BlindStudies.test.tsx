import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "./api";
import { BlindStudies } from "./BlindStudies";
import { DEFAULT_SESSION, SessionContext } from "./sessionContext";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const STUDY_URL = ["/studies/review"];

function openStudy(author = true) {
  const session = author
    ? DEFAULT_SESSION
    : { ...DEFAULT_SESSION, canAuthor: false, role: "learner" as const };
  render(
    <SessionContext.Provider value={session}>
      <MemoryRouter initialEntries={STUDY_URL}>
        <Routes>
          <Route path="/studies/:studyId" element={<BlindStudies />} />
        </Routes>
      </MemoryRouter>
    </SessionContext.Provider>
  );
}

it("keeps the study route private even with a known URL", () => {
  const request = vi.spyOn(api, "operation");
  openStudy(false);
  expect(screen.getByText(/Author access is required/)).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
});

it("opens the prompt alone and sends one-based positions only after committing the solution", async () => {
  const page = {
    study_id: "review",
    review_path: "/mcp?mode=blind&study_id=review",
    total: 1,
    offset: 0,
    solved: 0,
    inspected: 0,
    decided: 0,
  };
  const item = { number: 1, prompt: "Independent prompt" };
  const solution = { answer: "Answer", reasoning: "Calculation", assumptions: "None" };
  const inspect = {
    ...page,
    stage: "inspect",
    solved: 1,
    items: [{ ...item, solution, choices: ["First", "Second"], question_kind: "single_choice" }],
  };
  const request = vi
    .spyOn(api, "operation")
    .mockResolvedValueOnce({ ...page, stage: "solve", items: [item] })
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce(inspect)
    .mockRejectedValueOnce(new Error("Already committed"));
  const exportBank = vi.spyOn(api.contentApi, "export");
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  openStudy();
  await screen.findByText("Independent prompt");
  expect(screen.queryByRole("checkbox")).toBeNull();
  const fill = (label: RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fill(/Independent answer/, solution.answer);
  fill(/Supporting reasoning/, solution.reasoning);
  fill(/Assumptions/, solution.assumptions);
  fireEvent.click(screen.getByText("Commit and continue"));
  await screen.findByText("Second");
  expect(request).toHaveBeenCalledWith("commit_blind_review", {
    study_id: "review",
    stage: "solve",
    items: [{ number: 1, ...solution }],
  });
  fireEvent.click(screen.getByText("First"));
  fireEvent.click(screen.getByText("Second"));
  fill(/Capability tested/, "Comparison");
  fill(/Verification method/, "Recomputed");
  fill(/Findings/, "Both choices hold");
  fireEvent.click(screen.getByText("Commit and continue"));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Already committed"));
  expect(screen.getByDisplayValue("Both choices hold")).toBeTruthy();
  expect(request).toHaveBeenLastCalledWith("commit_blind_review", {
    study_id: "review",
    stage: "inspect",
    items: [
      {
        number: 1,
        positions: [1, 2],
        capability: "Comparison",
        verification: "Recomputed",
        findings: "Both choices hold",
      },
    ],
  });
  expect(exportBank).not.toHaveBeenCalled();
});
