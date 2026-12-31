//! Fenced `volvelle` interactive visualization embeds in authored Markdown, as publication checks them.
//!
//! A `volvelle` fence holds either an inline v1.0 Volvelle figure or suite JSON object (within the
//! inline byte limit and without embedded `data:image/` raster blobs) or a JSON embed descriptor
//! pointing to an uploaded `.volvelle` file (`{"url": "https://..."}`) or inline `"document"` with
//! optional presentation settings (`figure`, `scene`, `height`, `caption`, `controls`, `preset`,
//! `initialState`).

use crate::markdown_blocks::Problem;
use serde_json::{Map, Value};
use std::collections::BTreeSet;

pub const MIN_HEIGHT: u64 = 160;
pub const MAX_HEIGHT: u64 = 1600;

const ALLOWED_FIELDS: &[&str] = &[
    "url",
    "document",
    "figure",
    "scene",
    "height",
    "caption",
    "controls",
    "preset",
    "initialState",
];

const INLINE_ASSET_MESSAGE: &str = "Inline volvelle blocks cannot carry embedded 'data:image/' raster assets. Upload the .volvelle file or image asset with create_upload and embed {\"url\":\"ADDRESS\"}.";

fn is_allowed_volvelle_url(url: &str) -> bool {
    url.starts_with("https://")
        || url.starts_with("http://127.0.0.1")
        || url.starts_with("http://localhost")
}

fn has_non_empty_str(obj: &Map<String, Value>, key: &str) -> bool {
    obj.get(key)
        .and_then(Value::as_str)
        .is_some_and(|s| !s.trim().is_empty())
}

fn line_has_inline_raster(raw: &str) -> bool {
    raw.to_ascii_lowercase().contains("data:image/")
}

fn value_has_inline_raster(val: &Value) -> bool {
    match val {
        Value::String(s) => line_has_inline_raster(s),
        Value::Array(items) => items.iter().any(value_has_inline_raster),
        Value::Object(map) => map.values().any(value_has_inline_raster),
        _ => false,
    }
}

fn check_inline_raster_lines(fence_line: usize, lines: &[&str], val: &Value) -> Option<Problem> {
    for (offset, raw) in lines.iter().enumerate() {
        if line_has_inline_raster(raw) {
            return Some(Problem {
                line: fence_line + 1 + offset,
                code: "volvelle_inline_asset",
                message: INLINE_ASSET_MESSAGE.into(),
            });
        }
    }
    value_has_inline_raster(val).then(|| Problem {
        line: fence_line,
        code: "volvelle_inline_asset",
        message: INLINE_ASSET_MESSAGE.into(),
    })
}

fn is_valid_layout_mode(val: Option<&Value>, frames: &Map<String, Value>) -> bool {
    let Some(mode) = val.and_then(Value::as_object) else {
        return false;
    };
    let valid_order = mode
        .get("frameOrder")
        .and_then(Value::as_array)
        .is_some_and(|arr| {
            !arr.is_empty()
                && arr
                    .iter()
                    .all(|v| v.as_str().is_some_and(|id| frames.contains_key(id)))
        });
    has_non_empty_str(mode, "columns") && valid_order
}

fn is_valid_layouts(val: Option<&Value>, frames: &Map<String, Value>) -> bool {
    val.and_then(Value::as_object).is_some_and(|layouts| {
        is_valid_layout_mode(layouts.get("desktop"), frames)
            && is_valid_layout_mode(layouts.get("compact"), frames)
    })
}

fn is_valid_presentation_base(val: Option<&Value>, frames: &Map<String, Value>) -> bool {
    let Some(base) = val.and_then(Value::as_object) else {
        return false;
    };
    let valid_frames = base
        .get("frames")
        .and_then(Value::as_array)
        .is_some_and(|arr| {
            arr.iter()
                .all(|v| v.as_str().is_some_and(|id| frames.contains_key(id)))
        });
    let valid_show = base
        .get("show")
        .and_then(Value::as_array)
        .is_some_and(|arr| arr.iter().all(Value::is_string));
    valid_frames && valid_show
}

fn is_valid_scenes_map(scenes: &Map<String, Value>) -> bool {
    !scenes.is_empty()
        && scenes.values().all(|entry| {
            entry
                .as_object()
                .is_some_and(|s| has_non_empty_str(s, "title"))
        })
}

fn is_valid_scene_order(val: Option<&Value>, scenes: &Map<String, Value>) -> bool {
    let Some(order) = val.and_then(Value::as_array).filter(|arr| !arr.is_empty()) else {
        return false;
    };
    let mut seen = BTreeSet::new();
    order.iter().all(|entry| {
        entry
            .as_str()
            .filter(|id| !id.trim().is_empty() && scenes.contains_key(*id))
            .is_some_and(|id| seen.insert(id))
    })
}

fn is_valid_presentation(val: Option<&Value>, frames: &Map<String, Value>) -> bool {
    let Some(pres) = val.and_then(Value::as_object) else {
        return false;
    };
    let Some(scenes) = pres.get("scenes").and_then(Value::as_object) else {
        return false;
    };
    is_valid_presentation_base(pres.get("base"), frames)
        && is_valid_scenes_map(scenes)
        && is_valid_scene_order(pres.get("order"), scenes)
}

fn is_valid_single_figure_core(obj: &Map<String, Value>) -> bool {
    let Some(frames) = obj
        .get("frames")
        .and_then(Value::as_object)
        .filter(|m| !m.is_empty())
    else {
        return false;
    };
    has_non_empty_str(obj, "id")
        && has_non_empty_str(obj, "title")
        && obj.get("state").is_some_and(Value::is_object)
        && obj.get("marks").is_some_and(Value::is_object)
        && is_valid_layouts(obj.get("layouts"), frames)
        && is_valid_presentation(obj.get("presentation"), frames)
}

fn is_valid_suite_entry(val: &Value, seen_ids: &mut BTreeSet<String>) -> bool {
    let Some(entry) = val.as_object() else {
        return false;
    };
    let Some(id) = entry
        .get("id")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return false;
    };
    if !seen_ids.insert(id.to_owned()) {
        return false;
    }
    let Some(doc) = entry.get("document").and_then(Value::as_object) else {
        return false;
    };
    has_non_empty_str(entry, "numberLabel")
        && has_non_empty_str(entry, "shortLabel")
        && doc.get("formatVersion").and_then(Value::as_str) == Some("1.0")
        && is_valid_single_figure_core(doc)
}

fn is_valid_suite_figures(val: Option<&Value>) -> bool {
    let Some(arr) = val.and_then(Value::as_array).filter(|a| !a.is_empty()) else {
        return false;
    };
    let mut seen_ids = BTreeSet::new();
    arr.iter()
        .all(|entry| is_valid_suite_entry(entry, &mut seen_ids))
}

fn is_valid_v1_core(obj: &Map<String, Value>) -> bool {
    if obj.contains_key("figures") {
        return has_non_empty_str(obj, "id")
            && has_non_empty_str(obj, "title")
            && is_valid_suite_figures(obj.get("figures"));
    }
    is_valid_single_figure_core(obj)
}

fn invalid_document_problem(fence_line: usize) -> Problem {
    Problem {
        line: fence_line,
        code: "volvelle_document",
        message: "A v1.0 volvelle document requires non-empty 'id' and 'title', and either a non-empty 'figures' suite array (with unique 'id', 'numberLabel', 'shortLabel', and 'document') or 'state', 'layouts' ('desktop' and 'compact'), 'frames', 'marks', and 'presentation' ('base', unique 'order', and titled 'scenes').".into(),
    }
}

fn validate_direct_document(
    fence_line: usize,
    lines: &[&str],
    val: &Value,
    obj: &Map<String, Value>,
) -> Vec<Problem> {
    let mut problems = Vec::new();
    if !is_valid_v1_core(obj) {
        problems.push(invalid_document_problem(fence_line));
    }
    problems.extend(check_inline_raster_lines(fence_line, lines, val));
    problems
}

fn validate_descriptor_url(fence_line: usize, obj: &Map<String, Value>) -> Option<Problem> {
    let url_val = obj.get("url").filter(|v| !v.is_null())?;
    match url_val.as_str().map(str::trim) {
        Some(url) if is_allowed_volvelle_url(url) => None,
        _ => Some(Problem {
            line: fence_line,
            code: "volvelle_url",
            message: "A volvelle 'url' must be an https:// address returned by create_upload."
                .into(),
        }),
    }
}

fn validate_descriptor_document(
    fence_line: usize,
    lines: &[&str],
    obj: &Map<String, Value>,
) -> Vec<Problem> {
    let Some(doc_val) = obj.get("document").filter(|v| !v.is_null()) else {
        return Vec::new();
    };
    let Some(doc_obj) = doc_val.as_object() else {
        return vec![Problem {
            line: fence_line,
            code: "volvelle_source",
            message:
                "A volvelle 'document' field must be an inline v1.0 Volvelle figure or suite JSON object."
                    .into(),
        }];
    };
    if doc_obj.get("formatVersion").and_then(Value::as_str) != Some("1.0") {
        return vec![Problem {
            line: fence_line,
            code: "volvelle_source",
            message: "A volvelle 'document' field must carry \"formatVersion\": \"1.0\".".into(),
        }];
    }
    validate_direct_document(fence_line, lines, doc_val, doc_obj)
}

fn is_valid_initial_state(val: &Value) -> bool {
    val.as_object().is_some_and(|map| {
        map.iter().all(|(k, v)| {
            !k.trim().is_empty() && (v.is_string() || v.is_number() || v.is_boolean())
        })
    })
}

fn validate_descriptor_optional_props(fence_line: usize, obj: &Map<String, Value>) -> Vec<Problem> {
    let mut problems = Vec::new();
    if let Some(height) = obj.get("height").filter(|v| !v.is_null())
        && !height
            .as_u64()
            .is_some_and(|h| (MIN_HEIGHT..=MAX_HEIGHT).contains(&h))
    {
        problems.push(Problem {
            line: fence_line,
            code: "volvelle_height",
            message: format!(
                "A volvelle 'height' must be an integer between {MIN_HEIGHT} and {MAX_HEIGHT} pixels."
            ),
        });
    }
    for text_field in ["figure", "scene", "caption", "preset"] {
        if let Some(val) = obj.get(text_field).filter(|v| !v.is_null())
            && !val.is_string()
        {
            problems.push(Problem {
                line: fence_line,
                code: "volvelle_field_type",
                message: format!("A volvelle '{text_field}' field must be a string."),
            });
        }
    }
    if let Some(controls) = obj.get("controls").filter(|v| !v.is_null())
        && !controls.is_boolean()
    {
        problems.push(Problem {
            line: fence_line,
            code: "volvelle_field_type",
            message: "A volvelle 'controls' field must be true or false.".into(),
        });
    }
    if let Some(state) = obj.get("initialState").filter(|v| !v.is_null())
        && !is_valid_initial_state(state)
    {
        problems.push(Problem {
            line: fence_line,
            code: "volvelle_initial_state",
            message: "A volvelle 'initialState' field must be an object mapping non-empty state names to string, number, or boolean values.".into(),
        });
    }
    problems
}

fn validate_descriptor(
    fence_line: usize,
    lines: &[&str],
    obj: &Map<String, Value>,
) -> Vec<Problem> {
    let mut problems: Vec<Problem> = obj
        .keys()
        .filter(|key| !ALLOWED_FIELDS.contains(&key.as_str()))
        .map(|key| Problem {
            line: fence_line,
            code: "volvelle_unknown_field",
            message: format!(
                "Unknown field '{key}' in volvelle block. Allowed fields: {}.",
                ALLOWED_FIELDS.join(", ")
            ),
        })
        .collect();
    let has_url = obj.get("url").is_some_and(|v| !v.is_null());
    let has_doc = obj.get("document").is_some_and(|v| !v.is_null());
    if has_url == has_doc {
        problems.push(Problem {
            line: fence_line,
            code: "volvelle_source",
            message: "A volvelle descriptor block must specify either 'url' (from create_upload) or inline 'document', not both.".into(),
        });
    }
    problems.extend(validate_descriptor_url(fence_line, obj));
    problems.extend(validate_descriptor_document(fence_line, lines, obj));
    problems.extend(validate_descriptor_optional_props(fence_line, obj));
    problems
}

fn is_direct_v1_object(obj: &Map<String, Value>) -> bool {
    !obj.contains_key("url")
        && !obj.contains_key("document")
        && obj.get("formatVersion").and_then(Value::as_str) == Some("1.0")
}

/// Check the content of one `volvelle` fence. `fence_line` is the 1-based opener line.
pub(crate) fn check(max_bytes: usize, fence_line: usize, lines: &[&str]) -> Vec<Problem> {
    let joined = lines.join("\n");
    let trimmed = joined.trim();
    if trimmed.is_empty() {
        return vec![Problem {
            line: fence_line,
            code: "volvelle_empty",
            message: "A volvelle block cannot be empty. Provide a v1.0 Volvelle figure or suite JSON object, or {\"url\":\"ADDRESS\"}.".into(),
        }];
    }
    let mut problems = Vec::new();
    if trimmed.len() > max_bytes {
        problems.push(Problem {
            line: fence_line,
            code: "volvelle_too_large",
            message: format!(
                "This volvelle block is {} bytes and an inline figure can be at most {max_bytes}. Upload the .volvelle file with create_upload and embed {{\"url\":\"ADDRESS\"}}.",
                trimmed.len()
            ),
        });
    }
    match serde_json::from_str::<Value>(trimmed) {
        Ok(val) => {
            if let Some(obj) = val.as_object() {
                let checked = if is_direct_v1_object(obj) {
                    validate_direct_document(fence_line, lines, &val, obj)
                } else {
                    validate_descriptor(fence_line, lines, obj)
                };
                problems.extend(checked);
            } else {
                problems.push(Problem {
                    line: fence_line,
                    code: "volvelle_json",
                    message: "A volvelle block must be a JSON object.".into(),
                });
            }
        }
        Err(err) => problems.push(Problem {
            line: fence_line,
            code: "volvelle_json",
            message: format!("Invalid JSON in volvelle block: {err}."),
        }),
    }
    problems
}
