//! How one learning path relates to the others, read from the links authors put on either path.

use crate::{content::Store, error::Result};
use serde_json::Value;

impl Store {
    /// Paths to take before or after this one, and paths on a related subject. One link on
    /// either path connects both, and an order takes precedence over a plain relation.
    pub(crate) async fn path_connections(&self, id: &str) -> Result<Vec<Value>> {
        Ok(sqlx::query_scalar(
            "WITH connected AS (
               SELECT l.target_id AS id, CASE l.relation
                 WHEN 'prerequisite' THEN 'before' WHEN 'progression' THEN 'after' ELSE 'related' END AS position
               FROM content_links l
               JOIN published_content s ON s.id=l.source_id AND s.revision=l.source_revision
               WHERE l.source_id=$1 AND l.relation IN ('prerequisite','progression','related')
               UNION ALL
               SELECT l.source_id, CASE l.relation
                 WHEN 'prerequisite' THEN 'after' WHEN 'progression' THEN 'before' ELSE 'related' END
               FROM content_links l
               JOIN published_content s ON s.id=l.source_id AND s.revision=l.source_revision
               WHERE l.target_id=$1 AND l.relation IN ('prerequisite','progression','related')
             ), closest AS (
               SELECT DISTINCT ON (p.id) p.id, p.document->>'title' AS title, c.position
               FROM connected c
               JOIN published_content p ON p.id=c.id AND p.kind='path'
               WHERE p.id<>$1
               ORDER BY p.id, c.position='related', c.position
             )
             SELECT jsonb_build_object('id',id,'title',title,'position',position)
             FROM closest ORDER BY title, id",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await?)
    }
}
