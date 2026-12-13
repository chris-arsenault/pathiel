import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { apiUrl, operation } from "./api";
import { Expected } from "./AssessmentFeedback";
import { DateText, Empty, ErrorMessage, Loading, PageHeader, Section } from "./components";
import { useCrumbs } from "./crumbs";
import { Field } from "./FormFields";
import { useAction, useLoad } from "./hooks";
import { Markdown } from "./MarkdownView";
import { useSession } from "./sessionContext";
import { NewStudy } from "./NewStudy";
import type { AttemptQuestion } from "./types";

type Study = {
  study_id: string;
  created_at: string;
  stage: "solve" | "inspect" | "reconcile" | "complete";
  total: number;
  solved: number;
  inspected: number;
  decided: number;
};

type Item = {
  number: number;
  prompt: string;
  solution?: { answer: string; reasoning: string; assumptions: string };
  choices?: string[];
  question_kind?: string;
  inspection?: { positions: number[]; verification: string; findings: string; capability: string };
  document?: AttemptQuestion["question"];
  revision?: number;
  matches_key?: boolean | null;
  decision?: { disposition: string; rationale: string };
};

type Page = Study & {
  review_path: string;
  items: Item[];
  offset: number;
  coverage?: {
    capability: string;
    numbers: number[];
    targets: AttemptQuestion["question"]["data"]["targets"];
  }[];
};
const STAGES = { solve: "Solve", inspect: "Inspect", reconcile: "Reconcile", complete: "Complete" };

function StudyList() {
  const list = useLoad(() => operation<Study[]>("list_blind_studies"), "studies");
  return (
    <>
      <PageHeader
        title="Blind studies"
        meta="Review questions independently without recording learner attempts or progress."
      />
      <NewStudy />
      <ErrorMessage error={list.error} />
      {list.loading && <Loading />}
      <Section title="Your studies" count={list.data?.length}>
        <ul className="list">
          {list.data?.map((s) => (
            <li key={s.study_id} className="row">
              <div className="row-main">
                <Link className="row-title" to={"/studies/" + s.study_id}>
                  {STAGES[s.stage]} · {s.total} questions · {s.study_id.slice(0, 8)}
                </Link>
                <span className="row-sub">
                  {s.solved} solved · {s.inspected} inspected · {s.decided} decisions
                </span>
              </div>
              <DateText value={s.created_at} />
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function Solution({ item }: { item: Item }) {
  if (!item.solution)
    return (
      <>
        <Field label="Independent answer">
          <textarea required name="answer" rows={3} />
        </Field>
        <Field label="Supporting reasoning">
          <textarea required name="reasoning" rows={4} />
        </Field>
        <Field label="Assumptions" hint="State if none are needed.">
          <input required name="assumptions" />
        </Field>
      </>
    );
  return (
    <section className="feedback">
      <h3>Independent solution</h3>
      <Markdown>{item.solution.answer}</Markdown>
      <Markdown>{item.solution.reasoning}</Markdown>
      <p>Assumptions · {item.solution.assumptions}</p>
    </section>
  );
}

function Inspection({ item }: { item: Item }) {
  if (!item.choices) return null;
  return (
    <>
      {item.choices.length > 0 && (
        <fieldset className="choices" disabled={!!item.inspection}>
          <legend>
            {item.question_kind === "single_choice" ? "Single choice" : "Multiple choice"} · Select
            every defensible option. Leave all unchecked if none qualify.
          </legend>
          {item.choices.map((text, i) => (
            <label className="choice" key={i}>
              <input
                name="positions"
                value={i + 1}
                type="checkbox"
                defaultChecked={item.inspection?.positions.includes(i + 1)}
              />
              <Markdown>{text}</Markdown>
            </label>
          ))}
        </fieldset>
      )}
      {item.inspection ? (
        <section className="feedback">
          <h3>{item.inspection.capability}</h3>
          <Markdown>{item.inspection.verification}</Markdown>
          <Markdown>{item.inspection.findings}</Markdown>
        </section>
      ) : (
        <>
          <Field label="Capability tested">
            <input required name="capability" />
          </Field>
          <Field label="Verification method and result">
            <textarea required name="verification" rows={3} />
          </Field>
          <Field label="Findings" hint="Check ambiguity, distractors, clues, depth and difficulty.">
            <textarea required name="findings" rows={3} />
          </Field>
        </>
      )}
    </>
  );
}

function comparison(matches?: boolean | null) {
  if (matches == null) return "Review against the rubric";
  return matches ? "Matches the key" : "Differs from the key";
}

function Reconciliation({ item }: { item: Item }) {
  if (!item.document) return null;
  const { data, title, id } = item.document;
  return (
    <section className="feedback">
      <h3>{comparison(item.matches_key)}</h3>
      <p>
        {title} · {id} · revision {item.revision}
      </p>
      <Expected answerKey={data.answer} choices={data.choices} />
      <Markdown>{data.explanation ?? ""}</Markdown>
      <p className="muted">
        {data.targets
          .map((t) => [t.item_id, t.objective_id, t.dimension].filter(Boolean).join(" / "))
          .join(", ")}
      </p>
      {item.decision ? (
        <>
          <h3>Decision · {item.decision.disposition}</h3>
          <Markdown>{item.decision.rationale}</Markdown>
        </>
      ) : (
        <>
          <Field label="Decision">
            <select required name="disposition" defaultValue="">
              <option value="" disabled>
                Choose a disposition
              </option>
              <option value="accept">Accept</option>
              <option value="revise">Revise</option>
              <option value="reject">Reject</option>
            </select>
          </Field>
          <Field
            label="Rationale"
            hint="Address discrepancies, feedback, curriculum fit and any corrections."
          >
            <textarea name="rationale" required rows={4} />
          </Field>
        </>
      )}
    </section>
  );
}

function ReviewItem({ page, onSaved }: { page: Page; onSaved: () => void }) {
  const item = page.items[0];
  const action = useAction();
  const saved = {
    solve: item.solution,
    inspect: item.inspection,
    reconcile: item.decision,
    complete: true,
  }[page.stage];
  function commit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const entry: Record<string, unknown> = Object.fromEntries(fields);
    if (page.stage === "inspect") entry.positions = fields.getAll("positions").map(Number);
    action.run(
      () =>
        operation("commit_blind_review", {
          study_id: page.study_id,
          stage: page.stage,
          items: [{ number: item.number, ...entry }],
        }),
      onSaved
    );
  }
  return (
    <form className="question" onSubmit={commit}>
      <Markdown>{item.prompt}</Markdown>
      <Solution item={item} />
      <Inspection item={item} />
      <Reconciliation item={item} />
      <ErrorMessage error={action.error} />
      {!saved && (
        <div className="toolbar">
          <span className="muted">Committed responses are permanent.</span>
          <button className="btn btn-primary" disabled={action.pending}>
            Commit and continue
          </button>
        </div>
      )}
    </form>
  );
}

function Coverage({ rows }: { rows: NonNullable<Page["coverage"]> }) {
  return (
    <details>
      <summary>Bank coverage · {rows.length} groups</summary>
      <ul className="list">
        {rows.map((row) => (
          <li className="row stacked" key={row.numbers[0]}>
            <strong>
              {row.capability} ({row.numbers.length})
            </strong>
            <span>
              {row.targets
                .map((t) => [t.item_id, t.objective_id, t.dimension].filter(Boolean).join(" / "))
                .join(", ")}
            </span>
            <span className="muted">Questions {row.numbers.join(", ")}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function StudyPage({ id }: { id: string }) {
  const [offset, setOffset] = useState<number>();
  const load = useLoad(
    () => operation<Page>("get_blind_study", { study_id: id, limit: 1, offset }),
    JSON.stringify([id, offset])
  );
  const { data: page } = load;
  if (!page) return load.loading ? <Loading /> : <ErrorMessage error={load.error} />;
  function resume() {
    if (offset === undefined) load.reload();
    else setOffset(undefined);
    window.scrollTo(0, 0);
  }
  return (
    <>
      <PageHeader
        title={STAGES[page.stage] + " · Question " + (page.offset + 1) + " of " + page.total}
        meta={`${page.solved} solved · ${page.inspected} inspected · ${page.decided} decisions`}
        actions={
          <div className="toolbar-end">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!page.offset}
              onClick={() => setOffset(page.offset - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={page.offset + 1 === page.total}
              onClick={() => setOffset(page.offset + 1)}
            >
              Next
            </button>
          </div>
        }
      />
      <details>
        <summary>Independent MCP review · {id.slice(0, 8)}</summary>
        <Field label="Use only this connection in a fresh conversation with the same author account.">
          <input
            readOnly
            onFocus={(e) => e.target.select()}
            value={new URL(apiUrl(page.review_path), window.location.origin).href}
          />
        </Field>
      </details>
      {page.coverage && <Coverage rows={page.coverage} />}
      <ReviewItem key={page.stage + ":" + page.offset} page={page} onSaved={resume} />
    </>
  );
}

export function BlindStudies() {
  const { studyId } = useParams();
  const session = useSession();
  useCrumbs(
    { label: "Blind studies", to: "/studies" },
    (studyId && { label: studyId.slice(0, 8) }) || null
  );
  if (!session.canAuthor) return <Empty>Author access is required to review questions.</Empty>;
  return (
    <div className="page">{studyId ? <StudyPage key={studyId} id={studyId} /> : <StudyList />}</div>
  );
}
