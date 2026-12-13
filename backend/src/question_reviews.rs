//! Shared author findings. Only explicit author reads may return review notes.
use crate::{
    content::Store,
    error::{Error, Result},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::types::Json;
use std::collections::HashSet;
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct QuestionReview {
    reviewer: Option<String>,
    #[serde(default)]
    notes: String,
    items: Vec<Finding>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Finding {
    question_id: String,
    revision: i32,
    disposition: Disposition,
    notes: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Disposition {
    Accept,
    Revise,
    Reject,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReviewQuery {
    review_id: Option<Uuid>,
    question_ids: Option<Vec<String>>,
    target_id: Option<String>,
    collection: Option<String>,
    #[serde(default)]
    offset: u32,
    limit: Option<u32>,
}

impl QuestionReview {
    fn validate(&self) -> Result<()> {
        if self.items.is_empty() {
            return Err(Error::Invalid(
                "provide at least one reviewed question".into(),
            ));
        }
        let mut seen = HashSet::new();
        for item in &self.items {
            if !seen.insert(&item.question_id) {
                return Err(Error::Invalid(format!(
                    "duplicate question {}",
                    item.question_id
                )));
            }
            if item.notes.trim().is_empty() {
                return Err(Error::Invalid(format!(
                    "include review notes for {}",
                    item.question_id
                )));
            }
        }
        Ok(())
    }
}

impl Store {
    pub(crate) async fn submit_question_review(
        &self,
        author: &str,
        review: QuestionReview,
    ) -> Result<Value> {
        review.validate()?;
        let id = Uuid::new_v4();
        let mut tx = self.pool.begin().await?;
        sqlx::query(
            "INSERT INTO question_reviews(id, author_id, reviewer, notes) VALUES ($1,$2,$3,$4)",
        )
        .bind(id)
        .bind(author)
        .bind(review.reviewer)
        .bind(review.notes)
        .execute(&mut *tx)
        .await?;

        // Match the exact revisions inspected, even if an author has since edited them.
        let saved: Vec<String> = sqlx::query_scalar(
            "INSERT INTO question_review_items(review_id, question_id, revision, disposition, notes)
             SELECT $1, f.question_id, f.revision, f.disposition, f.notes
             FROM jsonb_to_recordset($2) AS f(question_id text, revision int, disposition text, notes text)
             JOIN content_items c ON c.id=f.question_id AND c.kind='question'
             JOIN content_revisions r ON r.item_id=c.id AND r.revision=f.revision
             RETURNING question_id",
        )
        .bind(id)
        .bind(Json(&review.items))
        .fetch_all(&mut *tx)
        .await?;
        if saved.len() != review.items.len() {
            let saved: HashSet<_> = saved.into_iter().collect();
            let missing = review
                .items
                .iter()
                .filter(|f| !saved.contains(&f.question_id))
                .map(|f| format!("{}@{}", f.question_id, f.revision))
                .collect::<Vec<_>>();
            return Err(Error::Invalid(format!(
                "unknown question revisions: {}",
                missing.join(", ")
            )));
        }
        tx.commit().await?;
        Ok(json!({"review_id": id, "count": saved.len()}))
    }

    pub(crate) async fn get_question_reviews(&self, query: ReviewQuery) -> Result<Value> {
        let limit = query.limit.unwrap_or(100);
        if !(1..=100).contains(&limit) || query.question_ids.as_ref().is_some_and(Vec::is_empty) {
            return Err(Error::Invalid(
                "use limit 1 to 100 and omit question_ids or supply a nonempty list".into(),
            ));
        }
        // Filter on historical targets and page individual findings before grouping.
        let reviews: Vec<Value> = sqlx::query_scalar(
            "WITH page AS (
                SELECT f.review_id, f.question_id, f.revision, f.disposition, f.notes,
                       c.current_revision, c.package_id, r.document#>'{data,targets}' AS targets
                FROM question_review_items f
                JOIN question_reviews h ON h.id=f.review_id
                JOIN content_items c ON c.id=f.question_id
                JOIN content_revisions r ON r.item_id=c.id AND r.revision=f.revision
                WHERE ($1::uuid IS NULL OR h.id=$1)
                  AND ($2::text[] IS NULL OR f.question_id=ANY($2))
                  AND ($3::text IS NULL OR c.package_id=$3)
                  AND ($4::text IS NULL OR r.document#>'{data,targets}' @>
                       jsonb_build_array(jsonb_build_object('item_id',$4::text)))
                ORDER BY h.created_at DESC, h.id, f.question_id LIMIT $5 OFFSET $6
             )
             SELECT jsonb_build_object('review_id', h.id, 'author_id', h.author_id,
                    'reviewer', h.reviewer, 'notes', h.notes, 'created_at', h.created_at,
                    'items', jsonb_agg(jsonb_build_object(
                        'question_id', p.question_id, 'revision', p.revision,
                        'current_revision', p.current_revision, 'collection', p.package_id,
                        'targets', p.targets, 'disposition', p.disposition, 'notes', p.notes
                    ) ORDER BY p.question_id))
             FROM page p JOIN question_reviews h ON h.id=p.review_id
             GROUP BY h.id ORDER BY h.created_at DESC, h.id",
        )
        .bind(query.review_id)
        .bind(query.question_ids)
        .bind(query.collection)
        .bind(query.target_id)
        .bind(i64::from(limit))
        .bind(i64::from(query.offset))
        .fetch_all(&self.pool)
        .await?;
        Ok(Value::Array(reviews))
    }
}
