use crate::{
    content::{Store, digest},
    domain::*,
    error::{Error, Result},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{Postgres, Row, Transaction};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvaluationInput {
    pub score: f64,
    pub feedback: String,
    #[serde(default)]
    pub criterion_results: Value,
    pub source: Source,
}

struct EvaluationRecord<'a> {
    user: &'a str,
    attempt: Uuid,
    document: &'a Document,
    answer: &'a Value,
    score: f64,
    feedback: &'a str,
    criteria: Value,
    source: Value,
}

fn should_reveal(attempt: &Value, answer: &Option<Value>) -> bool {
    !attempt["submitted_at"].is_null()
        || (attempt["mode"] == "practice" && answer.is_some())
        || (attempt["mode"] == "review" && answer.is_some())
}

fn format_attempt_question(attempt: &Value, row: &sqlx::postgres::PgRow) -> Result<Value> {
    let doc: Document = serde_json::from_value(row.get("document"))?;
    let answer: Option<Value> = row.get("answer");
    let reveal = should_reveal(attempt, &answer);
    let evaluation: Option<Value> = row.get("evaluation");
    let mut item = json!({
        "question": doc.public(),
        "revision": row.get::<i32, _>("question_revision"),
        "answer": answer,
        "evaluation": if reveal { evaluation } else { None }
    });
    if reveal
        && let Content::Question {
            answer,
            explanation,
            ..
        } = doc.data
    {
        item["answer_key"] = serde_json::to_value(answer)?;
        item["explanation"] = json!(explanation);
    }
    Ok(item)
}

async fn maybe_grade_deterministic(
    tx: &mut Transaction<'_, Postgres>,
    user: &str,
    attempt: Uuid,
    doc: &Document,
    answer: &Value,
) -> Result<()> {
    if let Content::Question {
        answer: key,
        explanation,
        ..
    } = &doc.data
        && let Some(score) = deterministic_grade(key, answer)
    {
        record_evaluation(
            tx,
            EvaluationRecord {
                user,
                attempt,
                document: doc,
                answer,
                score,
                feedback: explanation,
                criteria: json!([]),
                source: source("deterministic"),
            },
        )
        .await?;
    }
    Ok(())
}

async fn fetch_editable_mode(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    user: &str,
) -> Result<String> {
    let row = sqlx::query(
        "SELECT submitted_at, mode FROM assessment_attempts WHERE id = $1 AND learner_id = $2 FOR UPDATE",
    )
    .bind(id)
    .bind(user)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or_else(|| Error::Missing("attempt".into()))?;
    if row
        .get::<Option<chrono::DateTime<chrono::Utc>>, _>("submitted_at")
        .is_some()
    {
        return Err(Error::Conflict("attempt already submitted".into()));
    }
    Ok(row.get("mode"))
}

async fn grade_attempt_questions(
    tx: &mut Transaction<'_, Postgres>,
    user: &str,
    id: Uuid,
) -> Result<()> {
    let rows = sqlx::query(
        "SELECT q.answer, r.document, \
         EXISTS(SELECT 1 FROM answer_evaluations e \
                WHERE e.attempt_id = q.attempt_id AND e.question_id = q.question_id) AS evaluated \
         FROM attempt_questions q \
         JOIN content_revisions r ON r.item_id = q.question_id AND r.revision = q.question_revision \
         WHERE q.attempt_id = $1",
    )
    .bind(id)
    .fetch_all(&mut **tx)
    .await?;

    for row in rows {
        let answer: Value = row
            .get::<Option<Value>, _>("answer")
            .ok_or_else(|| Error::Invalid("answer all questions before submitting".into()))?;
        if row.get::<bool, _>("evaluated") {
            continue;
        }
        let doc: Document = serde_json::from_value(row.get("document"))?;
        maybe_grade_deterministic(tx, user, id, &doc, &answer).await?;
    }
    Ok(())
}

async fn fetch_editable_question(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    question_id: &str,
    mode: &str,
) -> Result<Document> {
    let qrow = sqlx::query(
        "SELECT q.answer, r.document \
         FROM attempt_questions q \
         JOIN content_revisions r ON r.item_id = q.question_id AND r.revision = q.question_revision \
         WHERE q.attempt_id = $1 AND q.question_id = $2 FOR UPDATE OF q",
    )
    .bind(id)
    .bind(question_id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or_else(|| Error::Missing("question in attempt".into()))?;
    if matches!(mode, "practice" | "review") && qrow.get::<Option<Value>, _>("answer").is_some() {
        return Err(Error::Conflict(
            "answer locked after feedback; start a new attempt to retry".into(),
        ));
    }
    Ok(serde_json::from_value(qrow.get("document"))?)
}

impl Store {
    pub async fn start_attempt(&self, user: &str, id: &str) -> Result<Value> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await?;
        let row = sqlx::query(
            "SELECT revision, document FROM published_content WHERE id = $1 AND kind = 'assessment'",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| Error::Missing(id.into()))?;
        let rev: i32 = row.get("revision");
        let doc: Document = serde_json::from_value(row.get("document"))?;
        let Content::Assessment { mode, questions } = doc.data else {
            return Err(Error::Invalid("not an assessment".into()));
        };

        let attempt = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO assessment_attempts(id, learner_id, assessment_id, assessment_revision, mode) \
             VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(attempt)
        .bind(user)
        .bind(id)
        .bind(rev)
        .bind(mode.as_str())
        .execute(&mut *tx)
        .await?;

        for (position, question_id) in questions.iter().enumerate() {
            let question_rev: i32 = sqlx::query_scalar(
                "SELECT revision FROM published_content WHERE id = $1 AND kind = 'question'",
            )
            .bind(question_id)
            .fetch_one(&mut *tx)
            .await?;
            sqlx::query(
                "INSERT INTO attempt_questions(attempt_id, question_id, question_revision, position) \
                 VALUES ($1, $2, $3, $4)",
            )
            .bind(attempt)
            .bind(question_id)
            .bind(question_rev)
            .bind(position as i32)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        self.attempt(user, attempt).await
    }

    pub async fn attempts(&self, user: &str) -> Result<Value> {
        let rows: Vec<Value> = sqlx::query_scalar(
            "SELECT to_jsonb(a) - 'learner_id' || jsonb_build_object('title', r.document->>'title') \
             FROM assessment_attempts a \
             JOIN content_revisions r ON r.item_id = a.assessment_id AND r.revision = a.assessment_revision \
             WHERE learner_id = $1 \
             ORDER BY started_at DESC \
             LIMIT 100",
        )
        .bind(user)
        .fetch_all(&self.pool)
        .await?;
        Ok(json!(rows))
    }

    pub async fn attempt(&self, user: &str, id: Uuid) -> Result<Value> {
        let attempt: Value = sqlx::query_scalar(
            "SELECT to_jsonb(a) - 'learner_id' FROM assessment_attempts a WHERE learner_id = $1 AND id = $2",
        )
        .bind(user)
        .bind(id)
        .fetch_optional(&self.pool)
        .await?
        .ok_or_else(|| Error::Missing("attempt".into()))?;
        let rows = sqlx::query(
            "SELECT q.question_id, q.question_revision, q.answer, r.document, \
             (SELECT to_jsonb(e) FROM answer_evaluations e \
              WHERE e.attempt_id = q.attempt_id AND e.question_id = q.question_id \
              ORDER BY created_at DESC LIMIT 1) AS evaluation \
             FROM attempt_questions q \
             JOIN content_revisions r ON r.item_id = q.question_id AND r.revision = q.question_revision \
             WHERE attempt_id = $1 \
             ORDER BY position",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await?;

        let questions = rows
            .iter()
            .map(|r| format_attempt_question(&attempt, r))
            .collect::<Result<Vec<_>>>()?;
        Ok(json!({ "attempt": attempt, "questions": questions }))
    }

    pub async fn answer(
        &self,
        user: &str,
        id: Uuid,
        question_id: &str,
        answer: Value,
    ) -> Result<Value> {
        if answer.is_null() {
            return Err(Error::Invalid("answer required".into()));
        }
        let mut tx = self.pool.begin().await?;
        let mode = fetch_editable_mode(&mut tx, id, user).await?;
        let doc = fetch_editable_question(&mut tx, id, question_id, &mode).await?;
        sqlx::query(
            "UPDATE attempt_questions SET answer = $3, answered_at = now() \
             WHERE attempt_id = $1 AND question_id = $2",
        )
        .bind(id)
        .bind(question_id)
        .bind(&answer)
        .execute(&mut *tx)
        .await?;

        if matches!(mode.as_str(), "practice" | "review") {
            maybe_grade_deterministic(&mut tx, user, id, &doc, &answer).await?;
        }
        tx.commit().await?;
        self.attempt(user, id).await
    }

    pub async fn submit(&self, user: &str, id: Uuid) -> Result<Value> {
        let mut tx = self.pool.begin().await?;
        let submitted: Option<chrono::DateTime<chrono::Utc>> = sqlx::query_scalar(
            "SELECT submitted_at FROM assessment_attempts WHERE id = $1 AND learner_id = $2 FOR UPDATE",
        )
        .bind(id)
        .bind(user)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| Error::Missing("attempt".into()))?;

        if submitted.is_none() {
            grade_attempt_questions(&mut tx, user, id).await?;
            sqlx::query(
                "UPDATE assessment_attempts SET submitted_at = now() WHERE id = $1 AND learner_id = $2",
            )
            .bind(id)
            .bind(user)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        self.attempt(user, id).await
    }

    pub async fn evaluate(
        &self,
        user: &str,
        id: Uuid,
        question_id: &str,
        eval: EvaluationInput,
    ) -> Result<Value> {
        if !eval.score.is_finite()
            || !(0.0..=1.0).contains(&eval.score)
            || eval.feedback.trim().is_empty()
            || !matches!(
                eval.source.kind.as_str(),
                "self_assessment" | "tutor_evaluation"
            )
        {
            return Err(Error::Invalid("invalid evaluation".into()));
        }

        let mut tx = self.pool.begin().await?;
        let row = sqlx::query(
            "SELECT q.answer, r.document, a.submitted_at \
             FROM assessment_attempts a \
             JOIN attempt_questions q ON q.attempt_id = a.id \
             JOIN content_revisions r ON r.item_id = q.question_id AND r.revision = q.question_revision \
             WHERE a.id = $1 AND a.learner_id = $2 AND q.question_id = $3 FOR UPDATE OF a",
        )
        .bind(id)
        .bind(user)
        .bind(question_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| Error::Missing("answer".into()))?;

        if row
            .get::<Option<chrono::DateTime<chrono::Utc>>, _>("submitted_at")
            .is_none()
        {
            return Err(Error::Conflict(
                "submit attempt before rubric evaluation".into(),
            ));
        }
        let answer: Value = row
            .get::<Option<Value>, _>("answer")
            .ok_or_else(|| Error::Invalid("answer missing".into()))?;
        let doc: Document = serde_json::from_value(row.get("document"))?;
        if !matches!(
            &doc.data,
            Content::Question {
                answer: AnswerKey::Rubric { .. },
                ..
            }
        ) {
            return Err(Error::Invalid(
                "deterministic questions cannot be externally graded".into(),
            ));
        }

        record_evaluation(
            &mut tx,
            EvaluationRecord {
                user,
                attempt: id,
                document: &doc,
                answer: &answer,
                score: eval.score,
                feedback: &eval.feedback,
                criteria: eval.criterion_results,
                source: serde_json::to_value(eval.source)?,
            },
        )
        .await?;
        tx.commit().await?;
        self.attempt(user, id).await
    }
}

async fn record_evaluation(
    tx: &mut Transaction<'_, Postgres>,
    rec: EvaluationRecord<'_>,
) -> Result<()> {
    let eid = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO answer_evaluations \
         (id, attempt_id, question_id, answer_digest, score, feedback, criterion_results, source) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    )
    .bind(eid)
    .bind(rec.attempt)
    .bind(&rec.document.id)
    .bind(digest(rec.answer)?)
    .bind(rec.score)
    .bind(rec.feedback)
    .bind(rec.criteria)
    .bind(&rec.source)
    .execute(&mut **tx)
    .await?;

    if let Content::Question { targets, .. } = &rec.document.data {
        let outcome = if rec.score >= 0.8 && rec.source["kind"] != "self_assessment" {
            "success"
        } else if rec.score >= 0.8 {
            "familiar"
        } else {
            "difficulty"
        };
        for target in targets {
            let previous: Option<Uuid> = sqlx::query_scalar(
                "SELECT le.id FROM learning_evidence le \
                 JOIN answer_evaluations ae ON ae.id = le.evaluation_id \
                 WHERE le.learner_id = $1 AND ae.attempt_id = $2 AND ae.question_id = $3 \
                   AND le.target_id = $4 AND le.objective_id IS NOT DISTINCT FROM $5 \
                   AND le.dimension = $6 \
                 ORDER BY le.created_at DESC LIMIT 1",
            )
            .bind(rec.user)
            .bind(rec.attempt)
            .bind(&rec.document.id)
            .bind(&target.item_id)
            .bind(&target.objective_id)
            .bind(target.dimension.as_str())
            .fetch_optional(&mut **tx)
            .await?;

            sqlx::query(
                "INSERT INTO learning_evidence \
                 (id, learner_id, target_id, objective_id, evaluation_id, outcome, dimension, detail, source, supersedes_id) \
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
            )
            .bind(Uuid::new_v4())
            .bind(rec.user)
            .bind(&target.item_id)
            .bind(&target.objective_id)
            .bind(eid)
            .bind(outcome)
            .bind(target.dimension.as_str())
            .bind(rec.feedback)
            .bind(&rec.source)
            .bind(previous)
            .execute(&mut **tx)
            .await?;
        }
    }
    Ok(())
}
