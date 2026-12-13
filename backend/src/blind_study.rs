//! A study is a numbered set of immutable question revisions with three write-once
//! observations per item. Visibility follows the least advanced item in the bank.
use crate::{
    composition,
    content::Store,
    domain::{AnswerKey, Content, Document, deterministic_grade},
    error::{Error, Result},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{Postgres, Transaction, types::Json};
use std::collections::HashSet;
use uuid::Uuid;

type Tx<'a> = Transaction<'a, Postgres>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Selection {
    collection: Option<String>,
    target_id: Option<String>,
    question_ids: Option<Vec<String>>,
    assessment_id: Option<String>,
}

impl Selection {
    async fn questions(self, tx: &mut Tx<'_>) -> Result<(Vec<String>, Vec<i32>)> {
        match (
            self.collection,
            self.target_id,
            self.question_ids,
            self.assessment_id,
        ) {
            (None, None, None, Some(id)) => {
                let form = composition::resolve(tx, &id, None).await?;
                Ok((form.ids, form.revisions))
            }
            (Some(collection), target, None, None) => {
                let rows: Vec<(String, i32)> = sqlx::query_as(
                    "SELECT id,revision FROM published_content
                     WHERE kind='question' AND package_id=$1
                     AND ($2::text IS NULL OR document#>'{data,targets}' @>
                          jsonb_build_array(jsonb_build_object('item_id',$2::text)))
                     ORDER BY id",
                )
                .bind(collection)
                .bind(target)
                .fetch_all(&mut **tx)
                .await?;
                Ok(rows.into_iter().unzip())
            }
            (None, None, Some(ids), None) => {
                let rows: Vec<(String, i32)> = sqlx::query_as(
                    "SELECT id,revision FROM published_content WHERE kind='question'
                     AND id=ANY($1) ORDER BY array_position($1,id)",
                )
                .bind(&ids)
                .fetch_all(&mut **tx)
                .await?;
                if rows.len() != ids.len() {
                    return Err(Error::Invalid(
                        "question_ids must name distinct published questions".into(),
                    ));
                }
                Ok(rows.into_iter().unzip())
            }
            _ => Err(Error::Invalid(
                "choose collection (optional target_id), question_ids or assessment_id".into(),
            )),
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Page {
    study_id: Uuid,
    offset: Option<u32>,
    limit: Option<u32>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Commit {
    study_id: Uuid,
    stage: String,
    items: Vec<Value>,
}

#[derive(sqlx::FromRow)]
struct Item {
    number: i32,
    revision: i32,
    document: Json<Document>,
    solution: Option<Value>,
    inspection: Option<Value>,
    decision: Option<Value>,
}

fn valid_positions(item: &Item, entry: &Value) -> bool {
    let Content::Question { choices, .. } = &item.document.data else {
        return false;
    };
    let Some(positions) = entry["positions"].as_array() else {
        return false;
    };
    let mut seen = HashSet::new();
    positions.iter().all(|v| {
        v.as_u64()
            .is_some_and(|p| p > 0 && p <= choices.len() as u64 && seen.insert(p))
    })
}

fn check_fields(entry: &Value, fields: &[&str], positions: bool) -> bool {
    let Some(object) = entry.as_object() else {
        return false;
    };
    object.len() == 1 + fields.len() + usize::from(positions)
        && fields
            .iter()
            .all(|field| entry[field].as_str().is_some_and(|s| !s.trim().is_empty()))
}

fn validate(item: &Item, stage: &str, entry: &Value) -> Result<()> {
    let valid = match stage {
        "solve" => check_fields(entry, &["answer", "reasoning", "assumptions"], false),
        "inspect" => {
            check_fields(entry, &["verification", "findings", "capability"], true)
                && valid_positions(item, entry)
        }
        "reconcile" => {
            check_fields(entry, &["disposition", "rationale"], false)
                && matches!(
                    entry["disposition"].as_str(),
                    Some("accept" | "revise" | "reject")
                )
        }
        _ => false,
    };
    if !valid {
        return Err(Error::Invalid(format!(
            "invalid {stage} entry for item {}. See guide(topic='blind_study')",
            item.number
        )));
    }
    Ok(())
}

impl Item {
    fn comparison(&self, key: &AnswerKey) -> Value {
        let Some(inspection) = &self.inspection else {
            return Value::Null;
        };
        let Content::Question { choices, .. } = &self.document.data else {
            return Value::Null;
        };
        let response = match key {
            AnswerKey::Choices { .. } => {
                let ids: Vec<_> = inspection["positions"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|p| choices.get(p.as_u64()? as usize - 1))
                    .map(|c| &c.id)
                    .collect();
                json!(ids)
            }
            _ => self
                .solution
                .as_ref()
                .map(|s| s["answer"].clone())
                .unwrap_or_default(),
        };
        json!(deterministic_grade(key, &response).map(|v| v == 1.0))
    }

    fn view(&self, stage: &str) -> Result<Value> {
        let Content::Question {
            question_kind,
            choices,
            answer,
            ..
        } = &self.document.data
        else {
            return Err(Error::Invalid("study requires a question".into()));
        };
        // Allowlist the stem. Even stable IDs, titles and tags can suggest the answer.
        let mut entry =
            json!({"number":self.number, "prompt":self.document.body, "solution": self.solution});
        if stage != "solve" {
            entry["question_kind"] = json!(question_kind);
            entry["choices"] = json!(choices.iter().map(|c| &c.text).collect::<Vec<_>>());
            entry["inspection"] = json!(self.inspection);
        }
        if matches!(stage, "reconcile" | "complete") {
            entry["revision"] = json!(self.revision);
            entry["document"] = json!(self.document.0);
            entry["matches_key"] = self.comparison(answer);
            entry["decision"] = json!(self.decision);
        }
        Ok(entry)
    }
}

const STATUS: &str = "SELECT study_id, min(created_at) AS created_at, count(*)::int AS total,
    count(solution)::int AS solved, count(inspection)::int AS inspected, count(decision)::int AS decided,
    min(number) FILTER (WHERE solution IS NULL) AS solve,
    min(number) FILTER (WHERE inspection IS NULL) AS inspect,
    min(number) FILTER (WHERE decision IS NULL) AS reconcile
    FROM blind_study_items WHERE author_id=$1 AND ($2::uuid IS NULL OR study_id=$2)
    GROUP BY study_id ORDER BY created_at DESC";

#[derive(sqlx::FromRow)]
struct Progress {
    study_id: Uuid,
    created_at: chrono::DateTime<chrono::Utc>,
    total: i32,
    solved: i32,
    inspected: i32,
    decided: i32,
    solve: Option<i32>,
    inspect: Option<i32>,
    reconcile: Option<i32>,
}

impl Progress {
    fn stage(&self) -> (&'static str, i32) {
        match (self.solve, self.inspect, self.reconcile) {
            (Some(n), _, _) => ("solve", n),
            (_, Some(n), _) => ("inspect", n),
            (_, _, Some(n)) => ("reconcile", n),
            _ => ("complete", 1),
        }
    }

    fn summary(&self) -> Value {
        let (stage, number) = self.stage();
        json!({"study_id":self.study_id,"created_at":self.created_at,"stage":stage,
          "review_path":format!("/mcp?mode=blind&study_id={}",self.study_id),
          "total":self.total,"solved":self.solved,"inspected":self.inspected,
          "decided":self.decided,"next_offset":number-1})
    }
}

async fn progress(tx: &mut Tx<'_>, author: &str, id: Uuid) -> Result<Progress> {
    sqlx::query_as(STATUS)
        .bind(author)
        .bind(id)
        .fetch_optional(&mut **tx)
        .await?
        .ok_or_else(|| Error::Missing("blind study not found".into()))
}

async fn load_items(tx: &mut Tx<'_>, author: &str, id: Uuid, numbers: &[i32]) -> Result<Vec<Item>> {
    Ok(sqlx::query_as(
        "SELECT number, b.revision, r.document, solution, inspection, decision
         FROM blind_study_items b JOIN content_revisions r
         ON r.item_id=b.question_id AND r.revision=b.revision
         WHERE author_id=$1 AND study_id=$2 AND number=ANY($3) ORDER BY number",
    )
    .bind(author)
    .bind(id)
    .bind(numbers)
    .fetch_all(&mut **tx)
    .await?)
}

// Show claimed coverage alongside the skills reviewers actually observed.
// Preserve exact labels so similar wording never silently merges distinct capabilities.
async fn coverage(tx: &mut Tx<'_>, author: &str, id: Uuid) -> Result<Vec<Value>> {
    Ok(sqlx::query_scalar(
        "SELECT jsonb_build_object('capability', inspection->>'capability',
             'targets', document#>'{data,targets}', 'numbers', jsonb_agg(number ORDER BY number))
         FROM blind_study_items b JOIN content_revisions r
         ON r.item_id=b.question_id AND r.revision=b.revision
         WHERE author_id=$1 AND study_id=$2
         GROUP BY inspection->>'capability', document#>'{data,targets}'
         ORDER BY min(number)",
    )
    .bind(author)
    .bind(id)
    .fetch_all(&mut **tx)
    .await?)
}

impl Store {
    pub(crate) async fn start_blind_study(
        &self,
        author: &str,
        selection: Selection,
    ) -> Result<Value> {
        let mut tx = self.pool.begin().await?;
        let (ids, revisions) = selection.questions(&mut tx).await?;
        if ids.is_empty() {
            return Err(Error::Invalid(
                "no published questions match this selection".into(),
            ));
        }
        let id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO blind_study_items(study_id,author_id,number,question_id,revision)
             SELECT $1,$2,n,id,rev FROM unnest($3::text[],$4::int[]) WITH ORDINALITY AS q(id,rev,n)"
        ).bind(id).bind(author).bind(ids).bind(revisions).execute(&mut *tx).await?;
        let status = progress(&mut tx, author, id).await?;
        tx.commit().await?;
        Ok(status.summary())
    }

    pub(crate) async fn list_blind_studies(&self, author: &str) -> Result<Value> {
        let rows: Vec<Progress> = sqlx::query_as(STATUS)
            .bind(author)
            .bind(None::<Uuid>)
            .fetch_all(&self.pool)
            .await?;
        Ok(json!(
            rows.iter().map(Progress::summary).collect::<Vec<_>>()
        ))
    }

    pub(crate) async fn get_blind_study(&self, author: &str, page: Page) -> Result<Value> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await?;
        let status = progress(&mut tx, author, page.study_id).await?;
        let (stage, next) = status.stage();
        let offset = page.offset.unwrap_or((next - 1) as u32);
        let limit = page.limit.unwrap_or(10);
        if !(1..=50).contains(&limit) || offset >= status.total as u32 {
            return Err(Error::Invalid(
                "choose an offset within this study and limit 1 to 50".into(),
            ));
        }
        let numbers: Vec<i32> = (offset + 1..=(offset + limit).min(status.total as u32))
            .map(|n| n as i32)
            .collect();
        let items = load_items(&mut tx, author, page.study_id, &numbers).await?;
        let mut result = status.summary();
        result["offset"] = json!(offset);
        if offset == 0 && matches!(stage, "reconcile" | "complete") {
            result["coverage"] = json!(coverage(&mut tx, author, page.study_id).await?);
        }
        result["items"] = json!(
            items
                .iter()
                .map(|item| item.view(stage))
                .collect::<Result<Vec<_>>>()?
        );
        tx.commit().await?;
        Ok(result)
    }

    pub(crate) async fn commit_blind_review(
        &self,
        author: &str,
        mut input: Commit,
    ) -> Result<Value> {
        let mut tx = self.pool.begin().await?;
        let id = input.study_id;
        // Serialize stage transitions on one row. Read progress after acquiring the lock.
        sqlx::query("SELECT 1 FROM blind_study_items WHERE author_id=$1 AND study_id=$2 AND number=1 FOR UPDATE")
            .bind(author).bind(id).execute(&mut *tx).await?;
        let status = progress(&mut tx, author, id).await?;
        let stage = status.stage().0;
        if input.stage != stage || stage == "complete" {
            return Err(Error::StudyConflict(stage));
        }
        let numbers: Vec<i32> = input
            .items
            .iter()
            .map(|entry| {
                serde_json::from_value(entry["number"].clone())
                    .map_err(|_| Error::Invalid("item number required".into()))
            })
            .collect::<Result<_>>()?;
        let items = load_items(&mut tx, author, id, &numbers).await?;
        if items.len() != numbers.len() || items.is_empty() {
            return Err(Error::Invalid(
                "supply distinct item numbers from this study".into(),
            ));
        }
        input.items.sort_by_key(|entry| entry["number"].as_i64());
        for (item, entry) in items.iter().zip(&input.items) {
            validate(item, stage, entry)?;
        }
        store_entries(&mut tx, id, stage, &input.items).await?;
        let status = progress(&mut tx, author, id).await?;
        tx.commit().await?;
        Ok(status.summary())
    }
}

async fn store_entries(
    tx: &mut Tx<'_>,
    id: Uuid,
    stage: &'static str,
    items: &[Value],
) -> Result<()> {
    let column = match stage {
        "solve" => "solution",
        "inspect" => "inspection",
        "reconcile" => "decision",
        _ => return Err(Error::StudyConflict("complete")),
    };
    let query = format!(
        "UPDATE blind_study_items SET {column}=entry
         FROM jsonb_array_elements($2) AS entry
         WHERE study_id=$1 AND number=(entry->>'number')::int AND {column} IS NULL"
    );
    let count = sqlx::query(&query)
        .bind(id)
        .bind(Json(items))
        .execute(&mut **tx)
        .await?
        .rows_affected();
    if count != items.len() as u64 {
        return Err(Error::StudyConflict(stage));
    }
    Ok(())
}
