use base64::Engine;
use serde::Deserialize;

use crate::error::{Error, Result};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UserContext {
    pub sub: String,
    pub email: Option<String>,
    pub username: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TokenClaims {
    sub: String,
    email: Option<String>,
    username: Option<String>,
}

/// Extract a bearer token from an Authorization header value.
pub fn extract_bearer(auth_header: Option<&str>) -> Result<&str> {
    let header =
        auth_header.ok_or_else(|| Error::Unauthorized("missing Authorization header".into()))?;
    header
        .strip_prefix("Bearer ")
        .or_else(|| header.strip_prefix("bearer "))
        .filter(|token| !token.is_empty())
        .ok_or_else(|| Error::Unauthorized("missing Bearer token".into()))
}

/// Decode user identity from an ALB-validated JWT.
/// Cryptographic signature, issuer, expiry, and audience checks run in ALB jwt-validation.
pub fn decode_token(token: &str) -> Result<UserContext> {
    let payload_b64 = token
        .split('.')
        .nth(1)
        .ok_or_else(|| Error::Unauthorized("malformed token".into()))?;
    let payload_bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload_b64)
        .map_err(|_| Error::Unauthorized("invalid token encoding".into()))?;
    let claims: TokenClaims = serde_json::from_slice(&payload_bytes)
        .map_err(|_| Error::Unauthorized("invalid token claims".into()))?;

    if claims.sub.trim().is_empty() {
        return Err(Error::Unauthorized("missing subject claim".into()));
    }

    Ok(UserContext {
        sub: claims.sub,
        email: claims.email,
        username: claims.username,
    })
}

pub fn authenticate_header(auth_header: Option<&str>) -> Result<UserContext> {
    let token = extract_bearer(auth_header)?;
    decode_token(token)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake_jwt(payload_json: &str) -> String {
        let header = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(r#"{"alg":"RS256"}"#);
        let payload = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(payload_json);
        format!("{header}.{payload}.sig")
    }

    #[test]
    fn extracts_and_decodes_valid_bearer_jwt() {
        let token = fake_jwt(r#"{"sub":"user-123","email":"a@example.com","username":"alice"}"#);
        let header = format!("Bearer {token}");
        let ctx = authenticate_header(Some(&header)).expect("valid jwt");
        assert_eq!(ctx.sub, "user-123");
        assert_eq!(ctx.email.as_deref(), Some("a@example.com"));
        assert_eq!(ctx.username.as_deref(), Some("alice"));
    }

    #[test]
    fn rejects_missing_or_malformed_auth() {
        assert!(authenticate_header(None).is_err());
        assert!(authenticate_header(Some("Basic abc")).is_err());
        assert!(authenticate_header(Some("Bearer ")).is_err());
        assert!(authenticate_header(Some("Bearer not-a-jwt")).is_err());
        let empty_sub = format!("Bearer {}", fake_jwt(r#"{"sub":"   "}"#));
        assert!(authenticate_header(Some(&empty_sub)).is_err());
    }
}
