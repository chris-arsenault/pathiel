//! A lesson's instructional design: the understanding the lesson is for, and how it will teach
//! each concept. Authors write it before the lesson and read it back; learners never receive it.

use crate::domain::{Content, Document, Relation};
use crate::error::{Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeSet;

/// The question a lesson's premise answers.
pub const PREMISE: &str = "What central understanding should the learner develop?";

/// The answers of one teaching intention, in order, with the question each one answers.
pub const QUESTIONS: &[(&str, &str)] = &[
    ("entry_knowledge", "What can reasonably be assumed?"),
    (
        "conceptual_transition",
        "What changes in the learner's mental model when they understand this concept?",
    ),
    ("motivation", "Why does the learner need this idea?"),
    (
        "teaching_approach",
        "What explanation, analogy, example or representation best establishes understanding?",
    ),
    (
        "formal_treatment",
        "What definitions, notation and relationships need to be established?",
    ),
    (
        "demonstration",
        "How can the learner recognize or apply the idea independently?",
    ),
    (
        "depth_boundary",
        "What belongs in this lesson, and what belongs in supporting reference material?",
    ),
];

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstructionalDesign {
    #[serde(default)]
    pub premise: String,
    #[serde(default)]
    pub concepts: Vec<TeachingIntention>,
}

/// How one lesson will teach one concept. The same concept can be taught differently elsewhere.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TeachingIntention {
    pub concept_id: String,
    #[serde(default)]
    pub entry_knowledge: String,
    #[serde(default)]
    pub conceptual_transition: String,
    #[serde(default)]
    pub motivation: String,
    #[serde(default)]
    pub teaching_approach: String,
    #[serde(default)]
    pub formal_treatment: String,
    #[serde(default)]
    pub demonstration: String,
    #[serde(default)]
    pub depth_boundary: String,
}

impl TeachingIntention {
    /// The answers in the order of `QUESTIONS`.
    fn answers(&self) -> [&str; 7] {
        [
            &self.entry_knowledge,
            &self.conceptual_transition,
            &self.motivation,
            &self.teaching_approach,
            &self.formal_treatment,
            &self.demonstration,
            &self.depth_boundary,
        ]
    }
}

fn problem(code: &str, concept_id: Option<&str>, field: &str, message: String) -> Value {
    let mut found = json!({ "code": code, "field": field, "message": message });
    if let Some(id) = concept_id {
        found["concept_id"] = json!(id);
    }
    found
}

fn intention_problems(intention: &TeachingIntention, taught: &BTreeSet<&str>) -> Vec<Value> {
    let id = intention.concept_id.as_str();
    let mut found = Vec::new();
    if !taught.contains(id) {
        found.push(problem(
            "untaught_concept",
            Some(id),
            "concepts",
            format!(
                "The design plans '{id}', which the lesson does not teach. Add a teaches link to it, or remove its teaching intention."
            ),
        ));
    }
    for ((field, question), answer) in QUESTIONS.iter().zip(intention.answers()) {
        if answer.trim().is_empty() {
            found.push(problem(
                "missing_answer",
                Some(id),
                field,
                format!("'{id}' has no {field}. {question}"),
            ));
        }
    }
    found
}

/// Everything wrong with a design, so the author can fix it in one pass.
fn problems(design: &InstructionalDesign, taught: &[&str]) -> Vec<Value> {
    let mut found = Vec::new();
    if design.premise.trim().is_empty() {
        found.push(problem(
            "missing_premise",
            None,
            "premise",
            format!("State the premise. {PREMISE}"),
        ));
    }
    let known: BTreeSet<&str> = taught.iter().copied().collect();
    let mut planned = BTreeSet::new();
    for intention in &design.concepts {
        let id = intention.concept_id.as_str();
        if !planned.insert(id) {
            found.push(problem(
                "repeated_concept",
                Some(id),
                "concepts",
                format!("'{id}' has more than one teaching intention. Keep one."),
            ));
            continue;
        }
        found.extend(intention_problems(intention, &known));
    }
    for id in taught.iter().filter(|id| !planned.contains(*id)) {
        found.push(problem(
            "unplanned_concept",
            Some(id),
            "concepts",
            format!(
                "The lesson teaches '{id}', and the design has no teaching intention for it. Add one to instructional_design.concepts."
            ),
        ));
    }
    found
}

fn design_of(document: &Document) -> Option<&InstructionalDesign> {
    match &document.data {
        Content::Lesson {
            instructional_design,
            ..
        } => instructional_design.as_ref(),
        _ => None,
    }
}

fn refused(document: &Document, problems: Vec<Value>) -> Error {
    Error::InstructionalDesign {
        item_id: document.id.clone(),
        problems,
    }
}

/// A design that is present must state its premise and plan exactly the concepts the lesson teaches.
pub(crate) fn check(document: &Document) -> Result<()> {
    let Some(design) = design_of(document) else {
        return Ok(());
    };
    let taught: Vec<&str> = document
        .links
        .iter()
        .filter(|link| link.relation == Relation::Teaches)
        .map(|link| link.target_id.as_str())
        .collect();
    let found = problems(design, &taught);
    if found.is_empty() {
        Ok(())
    } else {
        Err(refused(document, found))
    }
}

/// What an author's save may leave a lesson without. A lesson published before designs existed
/// stays editable as it is; a new lesson needs a design, and an edit cannot take one away.
pub(crate) fn require(document: &Document, existed: bool, had_design: bool) -> Result<()> {
    if !matches!(document.data, Content::Lesson { .. }) || design_of(document).is_some() {
        return Ok(());
    }
    let (code, message) = if !existed {
        (
            "missing_design",
            "A new lesson needs instructional_design: its premise and a teaching intention for each concept it teaches. Write it before the body.",
        )
    } else if had_design {
        (
            "removed_design",
            "This lesson has an instructional design, and an edit cannot remove it. Send the revised design instead.",
        )
    } else {
        return Ok(());
    };
    Err(refused(
        document,
        vec![problem(code, None, "instructional_design", message.into())],
    ))
}

/// What an author needs to know to write a design, for guide(topic='instructional_design').
pub(crate) fn guide() -> Value {
    let questions: Vec<Value> = QUESTIONS
        .iter()
        .map(|(field, question)| json!({ "field": field, "question": question }))
        .collect();
    json!({
        "topic": "instructional_design",
        "summary": "A lesson's instructional design says what the lesson is for and how it will teach each concept. Only authors read it. It is saved with the lesson, so each revision of a lesson keeps the design it was written against.",
        "procedure": [
            "1. Decide the premise and the concepts the lesson teaches before writing any of the body. Give the lesson a teaches link to each of those concepts.",
            "2. For each taught concept, answer every question below as a decision about this lesson. The same concept can be taught differently in another lesson.",
            "3. If the premises of two groups of concepts differ, make two lessons. A lesson has one premise.",
            "4. Write the body from the design, in the order of its concepts.",
            "5. Read the finished lesson against the design. Where they differ, change whichever is wrong, and save both together.",
        ],
        "premise": { "field": "premise", "question": PREMISE },
        "concepts": {
            "field": "concepts",
            "shape": "An ordered list with one entry per taught concept: concept_id and the answers below.",
            "questions": questions,
        },
        "answers": "An answer is a decision, not a box to fill. It can be a decision to leave something out, with the reason: 'No analogy: the definition is already concrete.' A design does not oblige a lesson to give every concept an analogy, a figure and an exercise.",
        "rules": [
            "A new lesson needs a design. A lesson published before designs existed can still be edited without one; add a design when you revise its body.",
            "The design plans exactly the concepts the lesson teaches: one teaching intention for each teaches link, and none for any other concept.",
            "Send the whole instructional_design when changing it. An edit that omits it keeps it, and an edit cannot remove it.",
            "Changing a lesson's teaches links means changing its design in the same save.",
        ],
        "reading": "read(id) returns document.data.instructional_design to authors. Learners and visitors never receive it, and search does not look inside it.",
        "example": {
            "id": "example:lesson-rates",
            "kind": "lesson",
            "title": "Rates as comparisons",
            "links": [{ "relation": "teaches", "target_id": "example:unit-rate" }],
            "instructional_design": {
                "premise": "A rate compares two quantities that change together, so it can be scaled to answer questions about either one.",
                "concepts": [{
                    "concept_id": "example:unit-rate",
                    "entry_knowledge": "Division of whole numbers, and reading a two-column table.",
                    "conceptual_transition": "From seeing two separate totals to seeing one quantity per one unit of the other.",
                    "motivation": "Two offers with different sizes and prices cannot be compared until both are stated per unit.",
                    "teaching_approach": "Start from a table of paired amounts. Scale a row down to one unit, then use that row to predict a row that is not in the table.",
                    "formal_treatment": "The definition of a unit rate, and its units written as a quotient.",
                    "demonstration": "Given two offers, the learner states each per unit and says which is better and by how much.",
                    "depth_boundary": "Rates that change over time belong in a later lesson. No algebraic notation here."
                }]
            },
            "body": "Written after the design, from it."
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn intention(concept_id: &str) -> TeachingIntention {
        let filled = || "Decided.".to_owned();
        TeachingIntention {
            concept_id: concept_id.to_owned(),
            entry_knowledge: filled(),
            conceptual_transition: filled(),
            motivation: filled(),
            teaching_approach: filled(),
            formal_treatment: filled(),
            demonstration: filled(),
            depth_boundary: filled(),
        }
    }

    fn codes(design: &InstructionalDesign, taught: &[&str]) -> Vec<(String, String)> {
        problems(design, taught)
            .iter()
            .map(|p| {
                let subject = p["concept_id"].as_str().unwrap_or("-");
                (p["code"].as_str().unwrap().to_owned(), subject.to_owned())
            })
            .collect()
    }

    fn pair(code: &str, subject: &str) -> (String, String) {
        (code.to_owned(), subject.to_owned())
    }

    #[test]
    fn a_design_that_plans_each_taught_concept_once_passes() {
        let design = InstructionalDesign {
            premise: "One idea.".into(),
            concepts: vec![intention("x:a"), intention("x:b")],
        };
        assert!(problems(&design, &["x:a", "x:b"]).is_empty());
        let no_concepts = InstructionalDesign {
            premise: "One idea.".into(),
            concepts: Vec::new(),
        };
        assert!(problems(&no_concepts, &[]).is_empty());
    }

    #[test]
    fn every_problem_is_reported_at_once_with_its_concept() {
        let mut thin = intention("x:a");
        thin.motivation = "  ".into();
        thin.depth_boundary = String::new();
        let design = InstructionalDesign {
            premise: String::new(),
            concepts: vec![thin, intention("x:a"), intention("x:other")],
        };
        assert_eq!(
            codes(&design, &["x:a", "x:b"]),
            vec![
                pair("missing_premise", "-"),
                pair("missing_answer", "x:a"),
                pair("missing_answer", "x:a"),
                pair("repeated_concept", "x:a"),
                pair("untaught_concept", "x:other"),
                pair("unplanned_concept", "x:b"),
            ]
        );
        let found = problems(&design, &["x:a", "x:b"]);
        assert_eq!(found[1]["field"], "motivation");
        assert!(
            found[1]["message"]
                .as_str()
                .unwrap()
                .contains("Why does the learner need this idea?")
        );
    }

    #[test]
    fn the_web_form_asks_the_same_questions() {
        let spec: Value = serde_json::from_str(include_str!(
            "../../frontend/src/instructionalDesign.spec.json"
        ))
        .unwrap();
        assert_eq!(spec["premise"], PREMISE);
        let asked: Vec<(&str, &str)> = spec["questions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|q| {
                (
                    q["field"].as_str().unwrap(),
                    q["question"].as_str().unwrap(),
                )
            })
            .collect();
        assert_eq!(asked, QUESTIONS);
    }

    #[test]
    fn the_guide_example_is_a_design_that_passes() {
        let example = &guide()["example"];
        let design: InstructionalDesign =
            serde_json::from_value(example["instructional_design"].clone()).unwrap();
        let taught: Vec<&str> = example["links"]
            .as_array()
            .unwrap()
            .iter()
            .map(|link| link["target_id"].as_str().unwrap())
            .collect();
        assert!(problems(&design, &taught).is_empty());
        assert_eq!(
            guide()["concepts"]["questions"].as_array().unwrap().len(),
            7
        );
    }
}
