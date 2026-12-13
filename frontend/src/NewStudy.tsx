import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { contentApi, operation } from "./api";
import { ErrorMessage } from "./components";
import { Field } from "./FormFields";
import { useAction, useLoad } from "./hooks";
import type { Summary } from "./types";

// Keep setup separate from the studio index, which fetches private answer keys.
async function assessments() {
  const forms: Summary[] = [];
  for (;;) {
    const page = await operation<Summary[]>("search", { kind: "assessment", offset: forms.length });
    forms.push(...page);
    if (page.length < 200) return forms;
  }
}

function studySelection(target: HTMLFormElement) {
  const form = new FormData(target);
  const args: Record<string, unknown> = Object.fromEntries(form);
  if (!args.target_id) delete args.target_id;
  if (args.question_ids)
    args.question_ids = String(args.question_ids)
      .trim()
      .split(/[\s,]+/);
  return args;
}

export function NewStudy() {
  const navigate = useNavigate();
  const [scope, setScope] = useState("collection");
  const action = useAction();
  const collections = useLoad(contentApi.packages, "collections");
  const forms = useLoad(assessments, "assessments");
  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const args = studySelection(event.currentTarget);
    action.run(
      () => operation<{ study_id: string }>("start_blind_study", args),
      (study) => navigate("/studies/" + study.study_id)
    );
  }
  return (
    <form className="question" onSubmit={start}>
      <div className="field-row">
        <Field label="Review scope">
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="collection">Question bank</option>
            <option value="assessment_id">Assessment draw</option>
            <option value="question_ids">Selected questions</option>
          </select>
        </Field>
        {scope === "collection" && (
          <>
            <Field label="Collection">
              <select name="collection" required>
                {collections.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Target ID (optional)">
              <input name="target_id" placeholder="All targets" />
            </Field>
          </>
        )}
        {scope === "assessment_id" && (
          <Field label="Assessment">
            <select name="assessment_id" required>
              {forms.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </Field>
        )}
        {scope === "question_ids" && (
          <Field label="Question IDs" hint="Separate IDs with spaces or commas.">
            <textarea name="question_ids" required />
          </Field>
        )}
      </div>
      <ErrorMessage error={action.error ?? collections.error ?? forms.error} />
      <div className="toolbar">
        <span className="muted">Each study keeps the current question revisions.</span>
        <button className="btn btn-primary" disabled={action.pending}>
          Start blind study
        </button>
      </div>
    </form>
  );
}
