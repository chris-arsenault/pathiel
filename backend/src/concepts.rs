use crate::domain::{Content, Document, Relation};
use crate::{content::Store, error};
use serde_json::Value;

pub(crate) fn validate_links(doc: &Document) -> Result<(), String> {
    for link in &doc.links {
        let source = match &link.relation {
            Relation::Teaches => "lesson",
            Relation::Demonstrates => "worked_example",
            Relation::PartOf => "concept",
            Relation::Aligns => {
                return Err("use objective concept_ids instead of explicit aligns links".into());
            }
            Relation::Covers {
                locator,
                start_seconds,
                end_seconds,
                ..
            } => {
                if locator.trim().is_empty() && start_seconds.is_none() {
                    return Err("covers needs a locator or start_seconds".into());
                }
                if end_seconds.is_some_and(|end| start_seconds.is_none_or(|start| start >= end)) {
                    return Err("covers needs start_seconds before end_seconds".into());
                }
                "resource"
            }
            _ => continue,
        };
        if doc.data.kind() != source {
            return Err(format!(
                "{} links must start at a {source}",
                link.relation.as_str()
            ));
        }
    }
    Ok(())
}

pub(crate) fn concept_ids(doc: &Document) -> impl Iterator<Item = &String> {
    let objectives = match &doc.data {
        Content::Topic { objectives, .. } => objectives.as_slice(),
        _ => &[],
    };
    doc.links
        .iter()
        .filter(|l| {
            matches!(
                l.relation,
                Relation::Teaches
                    | Relation::Demonstrates
                    | Relation::PartOf
                    | Relation::Covers { .. }
            )
        })
        .map(|l| &l.target_id)
        .chain(objectives.iter().flat_map(|o| &o.concept_ids))
}

impl Store {
    /// Read the actual versioned links so multiple passages at the same source survive
    /// the single (source, revision, target, relation) entry in the backlink index.
    pub(crate) async fn concept_links(&self, ids: &[String]) -> error::Result<Vec<Value>> {
        sqlx::query_scalar(
            "SELECT link || jsonb_build_object('source_id',p.id)
             FROM content_links l
             JOIN published_content p ON p.id=l.source_id AND p.revision=l.source_revision
             JOIN published_content c ON c.id=l.target_id AND c.kind='concept'
             CROSS JOIN LATERAL jsonb_array_elements(p.document->'links') link
             WHERE (l.source_id=ANY($1) OR l.target_id=ANY($1))
               AND p.kind IN ('lesson','concept','resource','worked_example')
               AND l.relation IN ('teaches','part_of','demonstrates','covers','prerequisite')
               AND link->>'target_id'=c.id AND link->>'relation'=l.relation
             ORDER BY p.document->>'title',p.id",
        )
        .bind(ids)
        .fetch_all(&self.pool)
        .await
        .map_err(Into::into)
    }

    /// Aggregate practice at assessment level. Question identities and keys stay out
    /// of instructional navigation, including for explicit pools and targeted draws.
    pub(crate) async fn concept_practice(&self, ids: &[String]) -> error::Result<Vec<Value>> {
        sqlx::query_scalar(
            "WITH focus AS (
               SELECT id AS concept_id, id AS item_id, NULL::text AS objective_id
               FROM published_content WHERE kind='concept' AND id=ANY($1)
               UNION ALL
               SELECT l.target_id, p.id, o->>'id'
               FROM content_links l
               JOIN published_content p ON p.id=l.source_id AND p.revision=l.source_revision
               CROSS JOIN LATERAL jsonb_array_elements(p.document#>'{data,objectives}') o
               WHERE l.relation='aligns' AND l.target_id=ANY($1) AND o->'concept_ids' ? l.target_id
             ), matched AS (
               SELECT f.concept_id, p.id, p.kind
               FROM focus f JOIN content_links l ON l.target_id=f.item_id AND l.relation='assesses'
               JOIN published_content p ON p.id=l.source_id AND p.revision=l.source_revision
               WHERE f.objective_id IS NULL OR EXISTS (
                 SELECT FROM jsonb_array_elements(coalesce(p.document#>'{data,targets}',p.document#>'{data,draws}')) t
                 WHERE coalesce(t->>'item_id',t->>'target_id')=f.item_id AND t->>'objective_id'=f.objective_id
               )
             ), practice AS (
               SELECT concept_id, id FROM matched WHERE kind='assessment'
               UNION
               SELECT m.concept_id, a.id FROM matched m
               JOIN content_links l ON l.target_id=m.id AND l.relation='contains'
               JOIN published_content a ON a.id=l.source_id AND a.revision=l.source_revision
               WHERE m.kind='question' AND a.kind='assessment'
             )
             SELECT jsonb_build_object('concept_id',concept_id,'assessment_id',id)
             FROM practice ORDER BY concept_id,id"
        ).bind(ids).fetch_all(&self.pool).await.map_err(Into::into)
    }
}
