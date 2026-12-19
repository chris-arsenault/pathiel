//! Fenced `arconis` diagram embeds in authored Markdown, as publication checks them.
//!
//! An `arconis` fence holds either Arconis canvas-language statements directly as text (within
//! the inline byte limit and without embedded base64 `data` picture blobs) or a JSON object
//! pointing to an uploaded `.arconis` file in media storage (`{"url": "https://..."}`) with
//! optional viewport settings (`height`, `focus`, `caption`, `grid`).

use crate::markdown_blocks::Problem;
use serde_json::{Map, Value};

pub const MIN_HEIGHT: u64 = 160;
pub const MAX_HEIGHT: u64 = 1600;

const ALLOWED_FIELDS: &[&str] = &["url", "source", "height", "focus", "caption", "grid"];

fn is_inline_picture_data_line(trimmed: &str) -> bool {
    let Some(rest) = trimmed.strip_prefix("data ") else {
        return false;
    };
    let mut parts = rest.split_whitespace();
    let Some(hash) = parts.next() else {
        return false;
    };
    let Some(media_type) = parts.next() else {
        return false;
    };
    let valid_hash = hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit());
    valid_hash && media_type.starts_with("image/")
}

fn is_allowed_diagram_url(url: &str) -> bool {
    url.starts_with("https://")
        || url.starts_with("http://127.0.0.1")
        || url.starts_with("http://localhost")
}

fn check_inline_lines(fence_line: usize, lines: &[&str]) -> Vec<Problem> {
    let mut problems = Vec::new();
    for (offset, raw) in lines.iter().enumerate() {
        let trimmed = raw.trim_start();
        if is_inline_picture_data_line(trimmed) {
            problems.push(Problem {
                line: fence_line + 1 + offset,
                code: "arconis_inline_picture",
                message: "Inline arconis blocks cannot carry embedded picture bytes ('data ...'). Upload the .arconis file with create_upload and embed {\"url\":\"ADDRESS\"}.".into(),
            });
            break;
        }
    }
    problems
}

fn validate_json_url(fence_line: usize, obj: &Map<String, Value>) -> Option<Problem> {
    let url_val = obj.get("url").filter(|v| !v.is_null())?;
    match url_val.as_str().map(str::trim) {
        Some(url) if is_allowed_diagram_url(url) => None,
        _ => Some(Problem {
            line: fence_line,
            code: "arconis_url",
            message: "An arconis 'url' must be an https:// address returned by create_upload."
                .into(),
        }),
    }
}

fn validate_json_inline_source(fence_line: usize, obj: &Map<String, Value>) -> Option<Problem> {
    let src_val = obj.get("source").filter(|v| !v.is_null())?;
    let Some(src) = src_val.as_str().filter(|s| !s.trim().is_empty()) else {
        return Some(Problem {
            line: fence_line,
            code: "arconis_source",
            message: "An arconis 'source' field must be a non-empty string of canvas statements."
                .into(),
        });
    };
    let src_lines: Vec<&str> = src.lines().collect();
    (!check_inline_lines(fence_line, &src_lines).is_empty()).then(|| Problem {
        line: fence_line,
        code: "arconis_inline_picture",
        message: "Inline arconis 'source' cannot carry embedded picture bytes ('data ...'). Upload the .arconis file with create_upload and use 'url'.".into(),
    })
}

fn validate_json_fields(fence_line: usize, obj: &Map<String, Value>) -> Vec<Problem> {
    let mut problems: Vec<Problem> = obj
        .keys()
        .filter(|key| !ALLOWED_FIELDS.contains(&key.as_str()))
        .map(|key| Problem {
            line: fence_line,
            code: "arconis_unknown_field",
            message: format!(
                "Unknown field '{key}' in arconis block. Allowed fields: {}.",
                ALLOWED_FIELDS.join(", ")
            ),
        })
        .collect();
    let has_url = obj.get("url").is_some_and(|v| !v.is_null());
    let has_source = obj.get("source").is_some_and(|v| !v.is_null());
    if has_url == has_source {
        problems.push(Problem {
            line: fence_line,
            code: "arconis_source",
            message: "An arconis JSON block must specify either 'url' (from create_upload) or inline 'source', not both.".into(),
        });
    }
    problems.extend(validate_json_url(fence_line, obj));
    problems.extend(validate_json_inline_source(fence_line, obj));
    problems.extend(validate_optional_json_props(fence_line, obj));
    problems
}

fn validate_optional_json_props(fence_line: usize, obj: &Map<String, Value>) -> Vec<Problem> {
    let mut problems = Vec::new();
    if let Some(height) = obj.get("height").filter(|v| !v.is_null())
        && !height
            .as_u64()
            .is_some_and(|h| (MIN_HEIGHT..=MAX_HEIGHT).contains(&h))
    {
        problems.push(Problem {
            line: fence_line,
            code: "arconis_height",
            message: format!(
                "An arconis 'height' must be an integer between {MIN_HEIGHT} and {MAX_HEIGHT} pixels."
            ),
        });
    }
    for text_field in ["focus", "caption"] {
        if let Some(val) = obj.get(text_field).filter(|v| !v.is_null())
            && !val.is_string()
        {
            problems.push(Problem {
                line: fence_line,
                code: "arconis_field_type",
                message: format!("An arconis '{text_field}' field must be a string."),
            });
        }
    }
    if let Some(grid) = obj.get("grid").filter(|v| !v.is_null())
        && !grid.is_boolean()
    {
        problems.push(Problem {
            line: fence_line,
            code: "arconis_field_type",
            message: "An arconis 'grid' field must be true or false.".into(),
        });
    }
    problems
}

/// Check the content of one `arconis` fence. `fence_line` is the 1-based opener line.
pub(crate) fn check(max_bytes: usize, fence_line: usize, lines: &[&str]) -> Vec<Problem> {
    let joined = lines.join("\n");
    let trimmed = joined.trim();
    if trimmed.is_empty() {
        return vec![Problem {
            line: fence_line,
            code: "arconis_empty",
            message: "An arconis block cannot be empty. Write Arconis canvas statements or JSON {\"url\":\"ADDRESS\"}.".into(),
        }];
    }
    let mut problems = Vec::new();
    if trimmed.len() > max_bytes {
        problems.push(Problem {
            line: fence_line,
            code: "arconis_too_large",
            message: format!(
                "This arconis block is {} bytes and an inline diagram can be at most {max_bytes}. Upload the .arconis file with create_upload and embed {{\"url\":\"ADDRESS\"}}.",
                trimmed.len()
            ),
        });
    }
    if trimmed.starts_with('{') {
        match serde_json::from_str::<Value>(trimmed) {
            Ok(Value::Object(obj)) => problems.extend(validate_json_fields(fence_line, &obj)),
            Ok(_) => problems.push(Problem {
                line: fence_line,
                code: "arconis_json",
                message: "An arconis JSON block must be a JSON object.".into(),
            }),
            Err(err) => problems.push(Problem {
                line: fence_line,
                code: "arconis_json",
                message: format!("Invalid JSON in arconis block: {err}."),
            }),
        }
        return problems;
    }
    if trimmed.starts_with('<') {
        problems.push(Problem {
            line: fence_line,
            code: "arconis_malformed",
            message: "An arconis block holds Arconis canvas statements or JSON {\"url\":\"ADDRESS\"}, not HTML or XML. Use a fenced svg block for an <svg> drawing.".into(),
        });
        return problems;
    }
    problems.extend(check_inline_lines(fence_line, lines));
    problems
}
