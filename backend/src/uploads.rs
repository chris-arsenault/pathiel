//! Uploads of images and other larger files.
//!
//! The library keeps text in PostgreSQL and files in the media bucket. An author asks for an
//! upload address, sends the bytes straight to S3 with one PUT, and links the public address the
//! distribution serves. Pathiel never carries the bytes: it only signs the address, which needs no
//! network call and no AWS SDK.

use crate::error::{Error, Result};
use chrono::{DateTime, Utc};
use hmac::{Hmac, Mac};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::env;

/// The largest file an author can upload.
pub const MAX_BYTES: u64 = 100 * 1024 * 1024;

/// How long an upload address can be used.
const EXPIRES_SECONDS: u64 = 900;

/// The longest name kept from the author's file name.
const MAX_STEM: usize = 60;

/// What an author can upload: each content type with the extension its file is stored under.
const TYPES: &[(&str, &str)] = &[
    ("image/png", "png"),
    ("image/jpeg", "jpg"),
    ("image/webp", "webp"),
    ("image/gif", "gif"),
    ("image/avif", "avif"),
    ("image/svg+xml", "svg"),
    ("application/pdf", "pdf"),
    ("audio/mpeg", "mp3"),
    ("audio/mp4", "m4a"),
    ("audio/ogg", "ogg"),
    ("audio/wav", "wav"),
    ("video/mp4", "mp4"),
    ("video/webm", "webm"),
    ("text/csv", "csv"),
    ("text/plain", "txt"),
    ("application/json", "json"),
    ("application/vnd.arconis", "arconis"),
    ("application/vnd.volvelle+json", "volvelle"),
    ("application/x-ipynb+json", "ipynb"),
    ("application/zip", "zip"),
];

/// The content types an author can upload.
pub fn content_types() -> Vec<&'static str> {
    TYPES.iter().map(|(name, _)| *name).collect()
}

/// What authors are told about uploading, from the same limits the operation enforces.
pub(crate) fn guide() -> Value {
    json!({
        "when": "Images and other larger files live in file storage, and documents link to them. Upload photographs, rendered plots, screenshots, PDFs, audio, video, data files and larger or picture-bearing .arconis diagrams or .volvelle figures. Keep a small diagram or figure in the document as a fenced svg drawing, a fenced arconis block or a fenced volvelle block.",
        "steps": [
            "1. Call create_upload with filename, content_type and bytes (the file's exact size).",
            "2. PUT the file's bytes to upload.url with the header in upload.headers, within 15 minutes. A body of another size or type is refused with 403.",
            "3. Link the returned url. An image goes in Markdown as ![description](url), inside ':::figure Caption' when it needs a caption. Any other file is an ordinary link, or the url of a resource.",
        ],
        "content_types": content_types(),
        "max_bytes": MAX_BYTES,
        "public": "An uploaded file is public to anyone who has its address, and its address never changes. Upload a corrected file to get a new address and relink it. Do not upload private material.",
        "example": "curl --fail -X PUT -H 'Content-Type: image/png' --data-binary @loss-curve.png 'UPLOAD_URL'",
    })
}

/// The keys that sign a request to AWS.
#[derive(Clone)]
pub struct Credentials {
    pub access_key: String,
    pub secret_key: String,
    pub session_token: Option<String>,
}

impl Credentials {
    /// The credentials of the role this process runs as, as Lambda supplies them.
    fn from_env() -> Option<Self> {
        Some(Self {
            access_key: env::var("AWS_ACCESS_KEY_ID").ok()?,
            secret_key: env::var("AWS_SECRET_ACCESS_KEY").ok()?,
            session_token: env::var("AWS_SESSION_TOKEN").ok().filter(|t| !t.is_empty()),
        })
    }
}

#[derive(Clone)]
enum CredentialSource {
    Environment,
    Fixed(Credentials),
}

/// Where uploaded files go and where readers fetch them.
#[derive(Clone)]
pub struct Media {
    bucket: String,
    region: String,
    base_url: String,
    credentials: CredentialSource,
}

/// One file an author wants to upload.
struct Upload {
    name: String,
    content_type: &'static str,
    bytes: u64,
}

/// The accepted type of a file and its extension: the declared type, or the one the file's
/// extension names. A browser reports no type, or a platform's own name, for some files.
fn accepted(declared: &str, filename: &str) -> Option<(&'static str, &'static str)> {
    let by_type = TYPES.iter().find(|(name, _)| *name == declared);
    let by_extension = || {
        let extension = filename.rsplit_once('.')?.1.to_ascii_lowercase();
        TYPES.iter().find(|(_, known)| *known == extension)
    };
    by_type.or_else(by_extension).copied()
}

fn rejected(message: String) -> Error {
    Error::Upload(message)
}

/// The stored name: the author's file name reduced to letters, digits and hyphens, with the
/// extension of the declared type. The name never decides how a file is served.
fn stored_name(filename: &str, extension: &str) -> String {
    let base = filename.rsplit(['/', '\\']).next().unwrap_or_default();
    let stem = base.rsplit_once('.').map_or(base, |(stem, _)| stem);
    let mut clean = String::new();
    for c in stem.chars() {
        if c.is_ascii_alphanumeric() {
            clean.push(c.to_ascii_lowercase());
        } else if !clean.ends_with('-') {
            clean.push('-');
        }
    }
    let clean: String = clean.trim_matches('-').chars().take(MAX_STEM).collect();
    let clean = clean.trim_end_matches('-');
    let stem = if clean.is_empty() { "file" } else { clean };
    format!("{stem}.{extension}")
}

impl Upload {
    fn parse(args: &Value) -> Result<Self> {
        let text = |key: &str| {
            args.get(key)
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
        };
        let filename = text("filename").ok_or_else(|| rejected("filename is required.".into()))?;
        let declared = text("content_type").unwrap_or_default();
        let Some((content_type, extension)) = accepted(declared, filename) else {
            return Err(rejected(format!(
                "content_type '{declared}' cannot be uploaded, and the name '{filename}' does not end in an accepted extension. Use one of: {}.",
                content_types().join(", ")
            )));
        };
        let bytes = args.get("bytes").and_then(Value::as_u64).unwrap_or(0);
        if bytes == 0 || bytes > MAX_BYTES {
            return Err(rejected(format!(
                "bytes must be the file's exact size, from 1 to {MAX_BYTES} (100 MiB). Got {}.",
                args.get("bytes").unwrap_or(&Value::Null)
            )));
        }
        Ok(Self {
            name: stored_name(filename, extension),
            content_type,
            bytes,
        })
    }

    fn is_image(&self) -> bool {
        self.content_type.starts_with("image/")
    }

    fn is_arconis(&self) -> bool {
        self.content_type == "application/vnd.arconis"
    }

    fn is_volvelle(&self) -> bool {
        self.content_type == "application/vnd.volvelle+json"
    }
}

impl Media {
    pub fn new(bucket: &str, region: &str, base_url: &str, credentials: Credentials) -> Self {
        Self {
            bucket: bucket.to_owned(),
            region: region.to_owned(),
            base_url: base_url.trim_end_matches('/').to_owned(),
            credentials: CredentialSource::Fixed(credentials),
        }
    }

    /// The media bucket of a hosted deployment. A server started without one has no uploads.
    pub fn from_env() -> Option<Self> {
        let value = |key: &str| env::var(key).ok().filter(|v| !v.trim().is_empty());
        Some(Self {
            bucket: value("MEDIA_BUCKET")?,
            base_url: value("MEDIA_BASE_URL")?.trim_end_matches('/').to_owned(),
            region: value("AWS_REGION")?,
            credentials: CredentialSource::Environment,
        })
    }

    fn credentials(&self) -> Result<Credentials> {
        match &self.credentials {
            CredentialSource::Fixed(credentials) => Ok(credentials.clone()),
            CredentialSource::Environment => {
                Credentials::from_env().ok_or(Error::UploadsUnavailable)
            }
        }
    }

    /// An address the author can PUT one file to, and the address readers will fetch it from.
    /// `id` is the unguessable folder the file is stored in.
    pub fn create_upload(&self, args: &Value, id: &str, now: DateTime<Utc>) -> Result<Value> {
        let upload = Upload::parse(args)?;
        let key = format!("{id}/{}", upload.name);
        let host = format!("{}.s3.{}.amazonaws.com", self.bucket, self.region);
        let signed = presign(
            &Request {
                method: "PUT",
                host: &host,
                path: &format!("/{key}"),
                headers: &[
                    ("content-length", upload.bytes.to_string()),
                    ("content-type", upload.content_type.to_owned()),
                ],
                region: &self.region,
                expires_seconds: EXPIRES_SECONDS,
            },
            &self.credentials()?,
            now,
        );
        let url = format!("{}/{key}", self.base_url);
        let markdown = if upload.is_image() {
            format!("![Describe the image]({url})")
        } else if upload.is_arconis() {
            format!("```arconis\n{{\"url\":\"{url}\"}}\n```")
        } else if upload.is_volvelle() {
            format!("```volvelle\n{{\"url\":\"{url}\"}}\n```")
        } else {
            format!("[{}]({url})", upload.name)
        };
        Ok(json!({
            "url": url,
            "markdown": markdown,
            "content_type": upload.content_type,
            "bytes": upload.bytes,
            "upload": {
                "method": "PUT",
                "url": signed,
                "headers": { "Content-Type": upload.content_type },
                "expires_in_seconds": EXPIRES_SECONDS,
            },
            "next_action": format!(
                "Send the file's bytes with one PUT to upload.url, with the header in upload.headers, within 15 minutes. The body must be exactly {} bytes of {}; any other size or type is refused with 403. Example: curl --fail -X PUT -H 'Content-Type: {}' --data-binary @FILE 'UPLOAD_URL'. After a 200 the file is public at url: put it in Markdown as shown in markdown.",
                upload.bytes, upload.content_type, upload.content_type
            ),
        }))
    }
}

/// A request to sign for S3. `headers` are the headers the sender must repeat exactly, besides
/// `host`, with lowercase names.
struct Request<'a> {
    method: &'a str,
    host: &'a str,
    path: &'a str,
    headers: &'a [(&'a str, String)],
    region: &'a str,
    expires_seconds: u64,
}

/// Percent-encode everything except the characters RFC 3986 leaves unreserved.
fn uri_encode(text: &str, keep_slash: bool) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        let plain = byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~');
        if plain || (keep_slash && byte == b'/') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn hmac(key: &[u8], message: &str) -> Vec<u8> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("HMAC takes a key of any length");
    mac.update(message.as_bytes());
    mac.finalize().into_bytes().to_vec()
}

/// A URL that carries its own AWS Signature Version 4, so whoever holds it can send this one
/// request until it expires. The body is not signed; its length and type are, as headers.
fn presign(request: &Request, credentials: &Credentials, now: DateTime<Utc>) -> String {
    let timestamp = now.format("%Y%m%dT%H%M%SZ").to_string();
    let date = &timestamp[..8];
    let scope = format!("{date}/{}/s3/aws4_request", request.region);

    let mut headers: Vec<(&str, &str)> = vec![("host", request.host)];
    headers.extend(
        request
            .headers
            .iter()
            .map(|(name, value)| (*name, value.as_str())),
    );
    headers.sort_unstable();
    let canonical_headers: String = headers
        .iter()
        .map(|(name, value)| format!("{name}:{}\n", value.trim()))
        .collect();
    let signed_headers = headers
        .iter()
        .map(|(name, _)| *name)
        .collect::<Vec<_>>()
        .join(";");

    let mut query = vec![
        ("X-Amz-Algorithm", "AWS4-HMAC-SHA256".to_owned()),
        (
            "X-Amz-Credential",
            format!("{}/{scope}", credentials.access_key),
        ),
        ("X-Amz-Date", timestamp.clone()),
        ("X-Amz-Expires", request.expires_seconds.to_string()),
        ("X-Amz-SignedHeaders", signed_headers.clone()),
    ];
    if let Some(token) = &credentials.session_token {
        query.push(("X-Amz-Security-Token", token.clone()));
    }
    query.sort_unstable();
    let canonical_query = query
        .iter()
        .map(|(name, value)| format!("{name}={}", uri_encode(value, false)))
        .collect::<Vec<_>>()
        .join("&");

    let path = uri_encode(request.path, true);
    let canonical_request = format!(
        "{}\n{path}\n{canonical_query}\n{canonical_headers}\n{signed_headers}\nUNSIGNED-PAYLOAD",
        request.method
    );
    let string_to_sign = format!(
        "AWS4-HMAC-SHA256\n{timestamp}\n{scope}\n{}",
        hex::encode(Sha256::digest(canonical_request.as_bytes()))
    );
    let mut key = hmac(format!("AWS4{}", credentials.secret_key).as_bytes(), date);
    for part in [request.region, "s3", "aws4_request"] {
        key = hmac(&key, part);
    }
    let signature = hex::encode(hmac(&key, &string_to_sign));
    format!(
        "https://{}{path}?{canonical_query}&X-Amz-Signature={signature}",
        request.host
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn example_credentials() -> Credentials {
        Credentials {
            access_key: "AKIAIOSFODNN7EXAMPLE".into(),
            secret_key: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".into(),
            session_token: None,
        }
    }

    /// The worked example in the Amazon S3 API reference, "Authenticating Requests: Using Query
    /// Parameters (AWS Signature Version 4)".
    #[test]
    fn reproduces_the_signature_aws_publishes_for_its_example_request() {
        let url = presign(
            &Request {
                method: "GET",
                host: "examplebucket.s3.amazonaws.com",
                path: "/test.txt",
                headers: &[],
                region: "us-east-1",
                expires_seconds: 86400,
            },
            &example_credentials(),
            Utc.with_ymd_and_hms(2013, 5, 24, 0, 0, 0).unwrap(),
        );
        assert_eq!(
            url,
            "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"
        );
    }

    fn media() -> Media {
        Media::new(
            "pathiel-media-test",
            "us-east-1",
            "https://media.example.test/",
            Credentials {
                session_token: Some("token/with+symbols==".into()),
                ..example_credentials()
            },
        )
    }

    fn at_noon() -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 15, 12, 0, 0).unwrap()
    }

    /// The same request signed by botocore 2.x (`s3.generate_presigned_url('put_object', ...)`
    /// with ContentType and ContentLength, at this instant, with these credentials).
    #[test]
    fn signs_an_upload_the_way_the_aws_tools_do() {
        let made = media()
            .create_upload(
                &json!({"filename":"Loss curve (v2).PNG","content_type":"image/png","bytes":48211}),
                "0123456789abcdef0123456789abcdef",
                at_noon(),
            )
            .unwrap();
        assert_eq!(
            made["url"],
            "https://media.example.test/0123456789abcdef0123456789abcdef/loss-curve-v2.png"
        );
        assert_eq!(
            made["markdown"],
            "![Describe the image](https://media.example.test/0123456789abcdef0123456789abcdef/loss-curve-v2.png)"
        );
        let upload = made["upload"]["url"].as_str().unwrap();
        assert!(upload.starts_with(
            "https://pathiel-media-test.s3.us-east-1.amazonaws.com/0123456789abcdef0123456789abcdef/loss-curve-v2.png?"
        ));
        for part in [
            "X-Amz-Expires=900",
            "X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost",
            "X-Amz-Security-Token=token%2Fwith%2Bsymbols%3D%3D",
            "X-Amz-Date=20261215T120000Z",
        ] {
            assert!(upload.contains(part), "{part} in {upload}");
        }
        assert!(
            upload.ends_with(BOTOCORE_SIGNATURE),
            "signature differs from botocore's: {upload}"
        );
        assert_eq!(
            made["upload"]["headers"],
            json!({"Content-Type":"image/png"})
        );
    }

    const BOTOCORE_SIGNATURE: &str =
        "X-Amz-Signature=a184b640687da84756f1d648979ddf4dd81ddf081983dcba073cdf63a3c3876c";

    #[test]
    fn names_files_by_their_declared_type() {
        for (given, extension, stored) in [
            ("plot.png", "png", "plot.png"),
            ("../../etc/passwd", "txt", "passwd.txt"),
            (
                "C:\\Users\\me\\Final Report.docx.pdf",
                "pdf",
                "final-report-docx.pdf",
            ),
            ("évolution des coûts.svg", "svg", "volution-des-co-ts.svg"),
            ("....", "csv", "file.csv"),
            ("page.html", "png", "page.png"),
        ] {
            assert_eq!(stored_name(given, extension), stored, "{given}");
        }
        let long = stored_name(&"a-very-long-name".repeat(20), "png");
        assert!(long.len() <= MAX_STEM + 4 && !long.contains("-."), "{long}");
    }

    #[test]
    fn settles_the_type_from_the_extension_when_the_declared_one_is_not_accepted() {
        // What browsers report for these files: nothing, and two platform-specific names.
        for (filename, declared, settled, stored) in [
            (
                "Week 3.ipynb",
                "",
                "application/x-ipynb+json",
                "week-3.ipynb",
            ),
            (
                "data.ZIP",
                "application/x-zip-compressed",
                "application/zip",
                "data.zip",
            ),
            ("talk.m4a", "audio/x-m4a", "audio/mp4", "talk.m4a"),
        ] {
            let grant = media()
                .create_upload(
                    &json!({"filename": filename, "content_type": declared, "bytes": 9}),
                    "id",
                    at_noon(),
                )
                .unwrap();
            assert_eq!(grant["content_type"], settled, "{filename}");
            assert_eq!(
                grant["upload"]["headers"]["Content-Type"], settled,
                "{filename}"
            );
            assert!(
                grant["url"]
                    .as_str()
                    .unwrap()
                    .ends_with(&format!("/id/{stored}"))
            );
        }
        // A declared type that is accepted wins over the name.
        let named_wrong = media()
            .create_upload(
                &json!({"filename":"plot.txt","content_type":"image/png","bytes":9}),
                "id",
                at_noon(),
            )
            .unwrap();
        assert_eq!(named_wrong["content_type"], "image/png");
    }

    #[test]
    fn refuses_types_and_sizes_outside_the_limits_and_says_what_is_allowed() {
        let refused = |args: Value| match media().create_upload(&args, "id", at_noon()) {
            Err(Error::Upload(message)) => message,
            other => panic!("expected a refusal, got {other:?}"),
        };
        let html = refused(json!({"filename":"x.html","content_type":"text/html","bytes":10}));
        assert!(html.contains("'text/html' cannot be uploaded") && html.contains("image/png"));
        let large =
            refused(json!({"filename":"x.mp4","content_type":"video/mp4","bytes":MAX_BYTES + 1}));
        assert!(
            large.contains("100 MiB") && large.contains("104857601"),
            "{large}"
        );
        let empty = refused(json!({"filename":"x.png","content_type":"image/png","bytes":0}));
        assert!(empty.contains("exact size"), "{empty}");
        let unnamed = refused(json!({"content_type":"image/png","bytes":5}));
        assert_eq!(unnamed, "filename is required.");
        let untyped = refused(json!({"filename":"notes.docx","content_type":"","bytes":5}));
        assert!(untyped.contains("'notes.docx' does not end in an accepted extension"));
        let other = media()
            .create_upload(
                &json!({"filename":"notes.pdf","content_type":"application/pdf","bytes":MAX_BYTES}),
                "id",
                at_noon(),
            )
            .unwrap();
        assert_eq!(
            other["markdown"],
            "[notes.pdf](https://media.example.test/id/notes.pdf)"
        );

        let diagram = media()
            .create_upload(
                &json!({"filename":"Biquad Flow.arconis","content_type":"","bytes":1024}),
                "id",
                at_noon(),
            )
            .unwrap();
        assert_eq!(diagram["content_type"], "application/vnd.arconis");
        assert_eq!(
            diagram["markdown"],
            "```arconis\n{\"url\":\"https://media.example.test/id/biquad-flow.arconis\"}\n```"
        );
    }

    #[test]
    fn generates_ready_to_paste_volvelle_markdown_for_volvelle_uploads() {
        let volvelle = media()
            .create_upload(
                &json!({"filename":"Lead the Moon.volvelle","content_type":"","bytes":2048}),
                "id",
                at_noon(),
            )
            .unwrap();
        assert_eq!(volvelle["content_type"], "application/vnd.volvelle+json");
        assert_eq!(
            volvelle["markdown"],
            "```volvelle\n{\"url\":\"https://media.example.test/id/lead-the-moon.volvelle\"}\n```"
        );
    }
}
