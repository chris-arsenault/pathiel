use crate::{
    content::Store,
    domain::{Objective, Relation, check_acyclic, valid_id},
    error::{Error, Result},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MaterialRole {
    Instruction,
    Prerequisite,
    Reference,
    Extension,
}

impl MaterialRole {
    pub fn relation(self) -> Relation {
        match self {
            Self::Instruction => Relation::Contains,
            Self::Prerequisite => Relation::Prerequisite,
            Self::Reference => Relation::Reference,
            Self::Extension => Relation::Extension,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Material {
    pub item_id: String,
    pub role: MaterialRole,
    pub required: bool,
    #[serde(default)]
    pub objective_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lesson_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Section {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub objective_ids: Vec<String>,
    #[serde(default)]
    pub prerequisites: Vec<String>,
    #[serde(default)]
    pub materials: Vec<Material>,
    #[serde(default)]
    pub assessments: Vec<String>,
}

fn validate_materials(section: &Section) -> std::result::Result<(), String> {
    let mut seen = HashSet::new();
    for m in &section.materials {
        if !seen.insert((&m.lesson_id, &m.item_id)) {
            return Err(format!(
                "duplicate material {} in {}",
                m.item_id, section.id
            ));
        }
        if m.role == MaterialRole::Extension && m.required {
            return Err("extensions must be supplementary".into());
        }
        if !m
            .objective_ids
            .iter()
            .all(|id| section.objective_ids.contains(id))
        {
            return Err(format!(
                "material {} refers to an objective outside section {}",
                m.item_id, section.id
            ));
        }
        if let Some(id) = &m.lesson_id {
            let guided = section.materials.iter().any(|other| {
                other.lesson_id.is_none()
                    && other.item_id == *id
                    && other.role == MaterialRole::Instruction
            });
            if !guided || id == &m.item_id {
                return Err(format!(
                    "lesson_id must name another guided lesson in section {}",
                    section.id
                ));
            }
        }
    }
    Ok(())
}

pub(crate) fn validate_sections(
    sections: &[Section],
    objectives: &[Objective],
) -> std::result::Result<(), String> {
    let mut ids = HashSet::new();
    let mut edges = Vec::new();
    for s in sections {
        if !valid_id(&s.id) || !ids.insert(&s.id) || s.title.trim().is_empty() {
            return Err(format!(
                "invalid or duplicate section id or missing title: {}",
                s.id
            ));
        }
        if !s
            .objective_ids
            .iter()
            .all(|id| objectives.iter().any(|o| &o.id == id))
        {
            return Err(format!("unknown topic objective in section {}", s.id));
        }
        for id in &s.prerequisites {
            if !sections.iter().any(|other| &other.id == id) {
                return Err(format!("unknown prerequisite section {id}"));
            }
            edges.push((s.id.clone(), id.clone()));
        }
        validate_materials(s)?;
    }
    check_acyclic(&edges)
}

fn instruction_ids(ids: &[String], owners: &[Value]) -> Result<(Vec<String>, Vec<String>)> {
    let mut related = ids.to_vec();
    let mut lookup = ids.to_vec();
    for owner in owners {
        related.push(serde_json::from_value(owner["id"].clone())?);
        if ids.iter().any(|id| owner["id"] == *id) {
            for objective in serde_json::from_value::<Vec<Objective>>(owner["objectives"].clone())?
            {
                lookup.extend(objective.concept_ids);
            }
        }
        related.extend(serde_json::from_value::<Vec<String>>(
            owner["assessments"].clone(),
        )?);
        for section in serde_json::from_value::<Vec<Section>>(owner["sections"].clone())? {
            related.extend(section.materials.into_iter().map(|m| m.item_id));
            related.extend(section.assessments);
        }
    }
    Ok((related, lookup))
}

impl Store {
    /// Resolve current routes from stable item IDs, including IDs from pinned question targets.
    /// Project only instructional fields, never item bodies, answer keys or author notes.
    pub(crate) async fn instruction(&self, user: Option<&str>, ids: &[String]) -> Result<Value> {
        if ids.is_empty() {
            return Err(Error::Invalid(
                "item_ids must contain at least one ID".into(),
            ));
        }
        let owners: Vec<Value> = sqlx::query_scalar(
            "SELECT jsonb_build_object(
               'id', p.id, 'kind', p.kind, 'title', p.document->'title', 'revision', p.revision,
               'assessments', coalesce(p.document#>'{data,assessments}', '[]'),
               'objectives', coalesce(p.document#>'{data,objectives}', '[]'),
               'sections', coalesce(p.document#>'{data,sections}', '[]'),
               'resources', coalesce(p.document#>'{data,resources}', '[]'))
             FROM published_content p
             WHERE p.kind IN ('topic','path','lesson') AND
               (p.id = ANY($1) OR EXISTS (
                 SELECT 1 FROM content_links l WHERE l.source_id=p.id
                   AND l.source_revision=p.revision AND l.target_id=ANY($1)
                   AND (l.relation='aligns' OR (p.document#>'{data,assessments}') ? l.target_id OR EXISTS (
                     SELECT FROM jsonb_array_elements(p.document#>'{data,sections}') s
                     WHERE s->'assessments' ? l.target_id
                        OR s->'materials' @> jsonb_build_array(jsonb_build_object('item_id',l.target_id))
                   ))))
             ORDER BY p.id",
        )
        .bind(ids)
        .fetch_all(&self.pool)
        .await?;

        let (mut related, lookup) = instruction_ids(ids, &owners)?;
        let concept_links = self.concept_links(&lookup).await?;
        let practice = self.concept_practice(&lookup).await?;
        related.extend(lookup);
        for link in &concept_links {
            related.push(serde_json::from_value(link["source_id"].clone())?);
            related.push(serde_json::from_value(link["target_id"].clone())?);
        }
        for entry in &practice {
            related.push(serde_json::from_value(entry["assessment_id"].clone())?);
        }
        related.sort();
        related.dedup();
        let items: Value = sqlx::query_scalar(
            "SELECT coalesce(jsonb_object_agg(id, jsonb_build_object(
                'title', document->'title', 'kind', kind,
                'assessments', coalesce(document#>'{data,assessments}', '[]'))), '{}')
             FROM published_content WHERE kind <> 'question' AND (id=ANY($1) OR id IN (
                SELECT jsonb_array_elements_text(document#>'{data,assessments}')
                FROM published_content WHERE kind='lesson' AND id=ANY($1)
             ))",
        )
        .bind(&related)
        .fetch_one(&self.pool)
        .await?;
        let (activity, understanding) = match user {
            Some(user) => self.load_path_learner_overlay(user, &related).await?,
            None => (vec![], vec![]),
        };
        Ok(
            json!({"concept_links":concept_links,"practice":practice,"owners": owners, "items": items, "activity": activity, "understanding": understanding}),
        )
    }
}
