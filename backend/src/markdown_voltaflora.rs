//! Fenced `voltaflora` synthesizer exercise embeds in authored Markdown, as publication checks them.
//!
//! A `voltaflora` fence references a published Voltaflora Seedbank item by slug (either as a plain
//! slug line or as a JSON object `{"seedbank": "<slug>", ...}`), optionally pinned to an immutable
//! 64-hex `sha256` component digest with a default-locked `editable` capability allowlist and
//! pinned `inspect` signal displays.

use crate::markdown_blocks::Problem;
use serde_json::{Map, Value};

pub const MIN_HEIGHT: u64 = 240;
pub const MAX_HEIGHT: u64 = 1600;
pub const MAX_INSPECT_TARGETS: usize = 6;

const ALLOWED_FIELDS: &[&str] = &[
    "seedbank", "sha256", "modules", "editable", "inspect", "style", "height", "title", "caption",
];
const EDITABLE_FIELDS: &[&str] = &["params", "wires", "mods", "analog", "bypass"];
const ALLOWED_STYLES: &[&str] = &[
    "Keys", "Bass", "Arp", "Pads", "Chord", "Sequence", "Hit", "Rack", "Evolving", "Textures",
];

fn is_valid_seedbank_slug(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.is_empty() || bytes.len() > 120 {
        return false;
    }
    if !bytes[0].is_ascii_lowercase() && !bytes[0].is_ascii_digit() {
        return false;
    }
    if bytes[bytes.len() - 1] == b'-' {
        return false;
    }
    bytes
        .iter()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

fn is_valid_sha256(raw: &str) -> bool {
    raw.len() == 64
        && raw
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn is_non_empty_token_array(val: &Value, max_len: usize) -> bool {
    let Some(arr) = val.as_array() else {
        return false;
    };
    !arr.is_empty()
        && arr.len() <= max_len
        && arr.iter().all(|v| {
            v.as_str()
                .is_some_and(|s| !s.trim().is_empty() && s.len() <= 80)
        })
}

fn is_valid_param_clamp(val: &Value) -> bool {
    if val.is_boolean() {
        return true;
    }
    let Some(arr) = val.as_array() else {
        return false;
    };
    if arr.len() != 2 {
        return false;
    }
    let (Some(lo), Some(hi)) = (arr[0].as_f64(), arr[1].as_f64()) else {
        return false;
    };
    (0.0..=1.0).contains(&lo) && (0.0..=1.0).contains(&hi) && lo <= hi
}

fn is_valid_params_spec(val: &Value) -> bool {
    if val.is_array() {
        return val.as_array().is_some_and(|arr| {
            arr.iter()
                .all(|v| v.as_str().is_some_and(|s| !s.trim().is_empty()))
        });
    }
    let Some(map) = val.as_object() else {
        return false;
    };
    map.iter()
        .all(|(k, v)| !k.trim().is_empty() && is_valid_param_clamp(v))
}

fn is_bool_or_token_list(val: &Value) -> bool {
    val.is_boolean()
        || val.as_array().is_some_and(|arr| {
            arr.iter()
                .all(|v| v.as_str().is_some_and(|s| !s.trim().is_empty()))
        })
}

fn validate_editable(fence_line: usize, val: &Value) -> Vec<Problem> {
    let Some(obj) = val.as_object() else {
        return vec![Problem {
            line: fence_line,
            code: "voltaflora_editable",
            message: "A voltaflora 'editable' field must be an object with keys from: params, wires, mods, analog, bypass.".into(),
        }];
    };
    let mut problems: Vec<Problem> = obj
        .keys()
        .filter(|k| !EDITABLE_FIELDS.contains(&k.as_str()))
        .map(|k| Problem {
            line: fence_line,
            code: "voltaflora_editable",
            message: format!(
                "Unknown key '{k}' in voltaflora 'editable'. Allowed keys: {}.",
                EDITABLE_FIELDS.join(", ")
            ),
        })
        .collect();
    if let Some(params) = obj.get("params").filter(|v| !v.is_null())
        && !is_valid_params_spec(params)
    {
        problems.push(Problem {
            line: fence_line,
            code: "voltaflora_editable",
            message: "voltaflora 'editable.params' must be an array of 'node.Param' strings or an object mapping 'node.Param' to true or [min, max] within 0..1.".into(),
        });
    }
    for key in ["wires", "mods", "analog", "bypass"] {
        if let Some(field_val) = obj.get(key).filter(|v| !v.is_null())
            && !is_bool_or_token_list(field_val)
        {
            problems.push(Problem {
                line: fence_line,
                code: "voltaflora_editable",
                message: format!(
                    "voltaflora 'editable.{key}' must be true, false, or an array of target strings."
                ),
            });
        }
    }
    problems
}

fn validate_identity_fields(fence_line: usize, obj: &Map<String, Value>) -> Vec<Problem> {
    let mut problems = Vec::new();
    match obj.get("seedbank").and_then(Value::as_str).map(str::trim) {
        Some(slug) if is_valid_seedbank_slug(slug) => {}
        _ => problems.push(Problem {
            line: fence_line,
            code: "voltaflora_seedbank",
            message: "A voltaflora block requires 'seedbank' set to a lowercase Seedbank slug (letters, digits and hyphens).".into(),
        }),
    }
    if let Some(sha_val) = obj.get("sha256").filter(|v| !v.is_null())
        && !sha_val.as_str().is_some_and(is_valid_sha256)
    {
        problems.push(Problem {
            line: fence_line,
            code: "voltaflora_sha256",
            message: "A voltaflora 'sha256' must be a 64-character lowercase hex component digest."
                .into(),
        });
    }
    problems
}

fn validate_optional_fields(fence_line: usize, obj: &Map<String, Value>) -> Vec<Problem> {
    let mut problems = Vec::new();
    if let Some(modules) = obj.get("modules").filter(|v| !v.is_null())
        && !is_non_empty_token_array(modules, 32)
    {
        problems.push(Problem {
            line: fence_line,
            code: "voltaflora_modules",
            message: "A voltaflora 'modules' field must be a non-empty array of module ID strings."
                .into(),
        });
    }
    if let Some(inspect) = obj.get("inspect").filter(|v| !v.is_null())
        && !is_non_empty_token_array(inspect, MAX_INSPECT_TARGETS)
    {
        problems.push(Problem {
            line: fence_line,
            code: "voltaflora_inspect",
            message: format!(
                "A voltaflora 'inspect' field must be a non-empty array of at most {MAX_INSPECT_TARGETS} display targets (such as 'scope', 'spectrum', or module IDs)."
            ),
        });
    }
    if let Some(style) = obj.get("style").filter(|v| !v.is_null())
        && !style.as_str().is_some_and(|s| ALLOWED_STYLES.contains(&s))
    {
        problems.push(Problem {
            line: fence_line,
            code: "voltaflora_style",
            message: format!(
                "A voltaflora 'style' must be one of: {}.",
                ALLOWED_STYLES.join(", ")
            ),
        });
    }
    if let Some(height) = obj.get("height").filter(|v| !v.is_null())
        && !height
            .as_u64()
            .is_some_and(|h| (MIN_HEIGHT..=MAX_HEIGHT).contains(&h))
    {
        problems.push(Problem {
            line: fence_line,
            code: "voltaflora_height",
            message: format!(
                "A voltaflora 'height' must be an integer between {MIN_HEIGHT} and {MAX_HEIGHT} pixels."
            ),
        });
    }
    for text_field in ["title", "caption"] {
        if let Some(val) = obj.get(text_field).filter(|v| !v.is_null())
            && !val.is_string()
        {
            problems.push(Problem {
                line: fence_line,
                code: "voltaflora_field_type",
                message: format!("A voltaflora '{text_field}' field must be a string."),
            });
        }
    }
    problems
}

fn validate_json_fields(fence_line: usize, obj: &Map<String, Value>) -> Vec<Problem> {
    let mut problems: Vec<Problem> = obj
        .keys()
        .filter(|key| !ALLOWED_FIELDS.contains(&key.as_str()))
        .map(|key| Problem {
            line: fence_line,
            code: "voltaflora_unknown_field",
            message: format!(
                "Unknown field '{key}' in voltaflora block. Allowed fields: {}.",
                ALLOWED_FIELDS.join(", ")
            ),
        })
        .collect();
    problems.extend(validate_identity_fields(fence_line, obj));
    if let Some(editable) = obj.get("editable").filter(|v| !v.is_null()) {
        problems.extend(validate_editable(fence_line, editable));
    }
    problems.extend(validate_optional_fields(fence_line, obj));
    problems
}

/// Check the content of one `voltaflora` fence. `fence_line` is the 1-based opener line.
pub(crate) fn check(fence_line: usize, lines: &[&str]) -> Vec<Problem> {
    let joined = lines.join("\n");
    let trimmed = joined.trim();
    if trimmed.is_empty() {
        return vec![Problem {
            line: fence_line,
            code: "voltaflora_empty",
            message: "A voltaflora block cannot be empty. Provide a Seedbank slug or JSON {\"seedbank\":\"<slug>\", ...}.".into(),
        }];
    }
    if !trimmed.starts_with('{') {
        if is_valid_seedbank_slug(trimmed) {
            return Vec::new();
        }
        return vec![Problem {
            line: fence_line,
            code: "voltaflora_seedbank",
            message: "A plain voltaflora block must be a single lowercase Seedbank slug, or JSON {\"seedbank\":\"<slug>\", ...}.".into(),
        }];
    }
    match serde_json::from_str::<Value>(trimmed) {
        Ok(Value::Object(obj)) => validate_json_fields(fence_line, &obj),
        Ok(_) => vec![Problem {
            line: fence_line,
            code: "voltaflora_json",
            message: "A voltaflora JSON block must be a JSON object.".into(),
        }],
        Err(err) => vec![Problem {
            line: fence_line,
            code: "voltaflora_json",
            message: format!("Invalid JSON in voltaflora block: {err}."),
        }],
    }
}
