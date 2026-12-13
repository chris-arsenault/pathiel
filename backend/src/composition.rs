//! Resolve an assessment once, in the same snapshot used to pin its attempt.
use crate::{
    domain::{Content, Difficulty, Document, Draw, Mode, Selection, Target},
    error::{Error, Result},
};
use rand::seq::SliceRandom;
use serde::Deserialize;
use sqlx::{Postgres, Row, Transaction, types::Json};
use std::collections::{HashMap, HashSet, VecDeque};

pub(crate) struct Form {
    pub revision: i32,
    pub title: String,
    pub summary: String,
    pub mode: Mode,
    pub ids: Vec<String>,
    pub revisions: Vec<i32>,
}

#[derive(Deserialize)]
struct Candidate {
    id: String,
    revision: i32,
    collection: String,
    tags: Vec<String>,
    difficulty: Option<Difficulty>,
    targets: Vec<Target>,
    score: Option<f64>,
}

fn matches_target(draw: &Draw, target: &Target) -> bool {
    draw.target_id
        .as_ref()
        .is_none_or(|id| *id == target.item_id)
        && draw.dimension.is_none_or(|d| d == target.dimension)
        && draw
            .objective_id
            .as_ref()
            .is_none_or(|id| Some(id) == target.objective_id.as_ref())
}

fn eligible(
    draw: &Draw,
    collection: &str,
    pool: &[Candidate],
    fixed: &HashSet<&str>,
    rng: &mut impl rand::Rng,
) -> Vec<usize> {
    let explicit: HashSet<_> = draw.question_ids.iter().collect();
    let mut indices: Vec<_> = pool
        .iter()
        .enumerate()
        .filter(|(_, q)| !fixed.contains(q.id.as_str()))
        .filter(|(_, q)| {
            if explicit.is_empty() {
                q.collection == collection
            } else {
                explicit.contains(&q.id)
            }
        })
        .filter(|(_, q)| draw.difficulty.is_none_or(|d| Some(d) == q.difficulty))
        .filter(|(_, q)| draw.tags.iter().all(|tag| q.tags.contains(tag)))
        .filter(|(_, q)| q.targets.iter().any(|target| matches_target(draw, target)))
        .map(|(index, _)| index)
        .collect();
    indices.shuffle(rng);
    if draw.selection == Selection::Review {
        indices.sort_by(|&a, &b| {
            pool[a]
                .score
                .unwrap_or(-1.)
                .total_cmp(&pool[b].score.unwrap_or(-1.))
        });
    }
    indices
}

// Find an augmenting path between draws. A broad rule can give up a
// question to a narrower one if it can fill its own place elsewhere.
fn allocate(start: usize, choices: &[Vec<usize>], owner: &mut [Option<usize>]) -> bool {
    let mut queue = VecDeque::from([start]);
    let mut via = vec![None; choices.len()];
    while let Some(rule) = queue.pop_front() {
        for &q in &choices[rule] {
            if let Some(other) = owner[q] {
                if other != start && via[other].is_none() {
                    via[other] = Some((rule, q));
                    queue.push_back(other);
                }
            } else {
                owner[q] = Some(rule);
                let mut current = rule;
                while let Some((prev, moved)) = via[current] {
                    owner[moved] = Some(prev);
                    current = prev;
                }
                return true;
            }
        }
    }
    false
}

fn select(
    collection: &str,
    pool: &[Candidate],
    questions: &[String],
    draws: &[Draw],
    shuffle: bool,
    rng: &mut impl rand::Rng,
) -> Result<Vec<usize>> {
    let by_id: HashMap<_, _> = pool.iter().enumerate().map(|(i, q)| (&q.id, i)).collect();
    let mut selected = questions
        .iter()
        .map(|id| {
            by_id
                .get(id)
                .copied()
                .ok_or_else(|| Error::Missing(id.clone()))
        })
        .collect::<Result<Vec<_>>>()?;
    let fixed = questions.iter().map(String::as_str).collect();
    let choices: Vec<_> = draws
        .iter()
        .map(|draw| eligible(draw, collection, pool, &fixed, rng))
        .collect();
    let mut owner = vec![None; pool.len()];
    for (rule, draw) in draws.iter().enumerate() {
        for available in 0..draw.count {
            if !allocate(rule, &choices, &mut owner) {
                return Err(Error::InsufficientQuestions {
                    draw: rule + 1,
                    requested: draw.count,
                    available,
                });
            }
        }
    }
    for (rule, order) in choices.iter().enumerate() {
        selected.extend(order.iter().copied().filter(|&q| owner[q] == Some(rule)));
    }
    if shuffle {
        selected.shuffle(rng);
    }
    Ok(selected)
}

async fn candidates(
    tx: &mut Transaction<'_, Postgres>,
    collection: &str,
    fixed: &[String],
    draws: &[Draw],
    user: Option<&str>,
) -> Result<Vec<Candidate>> {
    let ids: Vec<_> = fixed
        .iter()
        .chain(draws.iter().flat_map(|d| &d.question_ids))
        .cloned()
        .collect();
    let include_bank = draws.iter().any(|d| d.question_ids.is_empty());
    let learner = user.filter(|_| draws.iter().any(|d| d.selection == Selection::Review));
    // Selection never needs answer keys, prompts or explanations.
    let rows: Vec<Json<Candidate>> = sqlx::query_scalar(
        "SELECT jsonb_build_object(
           'id',q.id,'revision',q.revision,'collection',q.package_id,
           'tags',coalesce(q.document->'tags','[]'::jsonb),
           'difficulty',q.document#>'{data,difficulty}','targets',q.document#>'{data,targets}',
           'score', CASE WHEN $4::text IS NOT NULL THEN (
             SELECT e.score FROM answer_evaluations e
             JOIN assessment_attempts a ON a.id=e.attempt_id
             WHERE a.learner_id=$4 AND e.question_id=q.id
             ORDER BY e.created_at DESC LIMIT 1
           ) END)
         FROM published_content q WHERE q.kind='question'
           AND (q.id=ANY($1) OR ($2 AND q.package_id=$3))",
    )
    .bind(ids)
    .bind(include_bank)
    .bind(collection)
    .bind(learner)
    .fetch_all(&mut **tx)
    .await?;
    Ok(rows.into_iter().map(|q| q.0).collect())
}

pub(crate) async fn resolve(
    tx: &mut Transaction<'_, Postgres>,
    id: &str,
    user: Option<&str>,
) -> Result<Form> {
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut **tx)
        .await?;
    let row = sqlx::query(
        "SELECT revision, package_id, document FROM published_content WHERE id=$1 AND kind='assessment'"
    ).bind(id).fetch_optional(&mut **tx).await?.ok_or_else(|| Error::Missing(id.into()))?;
    let doc: Document = serde_json::from_value(row.get("document"))?;
    let Content::Assessment {
        mode,
        questions,
        draws,
        shuffle,
    } = doc.data
    else {
        return Err(Error::Invalid("not an assessment".into()));
    };
    let collection = row.get::<&str, _>("package_id");
    let pool = candidates(tx, collection, &questions, &draws, user).await?;
    let selected = select(
        collection,
        &pool,
        &questions,
        &draws,
        shuffle,
        &mut rand::thread_rng(),
    )?;
    let (ids, revisions) = selected
        .into_iter()
        .map(|i| (pool[i].id.clone(), pool[i].revision))
        .unzip();
    Ok(Form {
        revision: row.get("revision"),
        title: doc.title,
        summary: doc.summary,
        mode,
        ids,
        revisions,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::{SeedableRng, rngs::StdRng};
    use serde_json::json;

    #[test]
    fn overlapping_pools_can_reassign_a_chain_of_previous_choices() {
        let choices = vec![vec![0, 1], vec![1, 2], vec![0]];
        let mut owner = vec![None; 3];
        for draw in 0..3 {
            assert!(allocate(draw, &choices, &mut owner));
        }
        assert_eq!(owner, [Some(2), Some(0), Some(1)]);
        assert!(!allocate(2, &choices, &mut owner));
    }

    #[test]
    fn repeated_draws_vary_without_repeating_questions_and_shuffle_moves_fixed_items() {
        let mut rng = StdRng::seed_from_u64(11);
        let pool: Vec<Candidate> = (0..100)
            .map(|i| {
                serde_json::from_value(json!({
                    "id":format!("q{i}"),"collection":"test","revision":1,"tags":["core"],
                    "targets":[{"item_id":"t","dimension":"application"}]
                }))
                .unwrap()
            })
            .collect();
        let draws: Vec<Draw> =
            serde_json::from_value(json!([{"count":10,"tags":["core"]}])).unwrap();
        let fixed = vec!["q0".into(), "q1".into()];
        let mut sets = HashSet::new();
        let mut positions = HashSet::new();
        for _ in 0..20 {
            let mut picked = select("test", &pool, &fixed, &draws, false, &mut rng).unwrap();
            assert_eq!(picked[..2], [0, 1]);
            picked.sort_unstable();
            picked.dedup();
            assert_eq!(picked.len(), 12);
            sets.insert(picked);
            let shuffled = select("test", &pool, &fixed, &[], true, &mut rng).unwrap();
            positions.insert(shuffled);
        }
        assert!(sets.len() > 1);
        assert_eq!(positions.len(), 2);
    }
}
