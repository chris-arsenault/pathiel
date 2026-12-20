use base64::Engine;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::error::{Error, Result};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Learner,
    Author,
    Admin,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Learner => "learner",
            Self::Author => "author",
            Self::Admin => "admin",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Actor {
    Anonymous,
    Authenticated { sub: String, role: Role },
}

impl Actor {
    pub fn anonymous() -> Self {
        Self::Anonymous
    }

    pub fn authenticated(sub: impl Into<String>, role: Role) -> Self {
        Self::Authenticated {
            sub: sub.into(),
            role,
        }
    }

    pub fn user_id(&self) -> Option<&str> {
        match self {
            Self::Anonymous => None,
            Self::Authenticated { sub, .. } => Some(sub.as_str()),
        }
    }

    pub fn role(&self) -> Option<Role> {
        match self {
            Self::Anonymous => None,
            Self::Authenticated { role, .. } => Some(*role),
        }
    }

    pub fn is_authenticated(&self) -> bool {
        matches!(self, Self::Authenticated { .. })
    }

    pub fn can_author(&self) -> bool {
        matches!(
            self,
            Self::Authenticated {
                role: Role::Author | Role::Admin,
                ..
            }
        )
    }

    pub fn is_admin(&self) -> bool {
        self.role() == Some(Role::Admin)
    }

    pub fn require_user(&self) -> Result<&str> {
        self.user_id()
            .ok_or_else(|| Error::Unauthorized("sign in required for this operation".into()))
    }

    pub fn require_author(&self) -> Result<&str> {
        match self {
            Self::Anonymous => Err(Error::Unauthorized(
                "sign in with an author account to modify the shared library".into(),
            )),
            Self::Authenticated {
                role: Role::Learner,
                ..
            } => Err(Error::Forbidden(
                "author role required to modify the shared library".into(),
            )),
            Self::Authenticated {
                sub,
                role: Role::Author | Role::Admin,
            } => Ok(sub.as_str()),
        }
    }

    pub fn summary(&self) -> Value {
        let role = self.role().map_or("anonymous", Role::as_str);
        json!({
            "authenticated": self.is_authenticated(),
            "role": role,
            "can_author": self.can_author()
        })
    }
}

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

    #[test]
    fn enforces_actor_capabilities_for_anonymous_learner_and_author() {
        let anon = Actor::anonymous();
        let learner = Actor::authenticated("user-1", Role::Learner);
        let author = Actor::authenticated("owner-1", Role::Author);
        assert_eq!(
            (
                anon.is_authenticated(),
                anon.can_author(),
                matches!(anon.require_user(), Err(Error::Unauthorized(_))),
                matches!(anon.require_author(), Err(Error::Unauthorized(_))),
                anon.summary()["role"].as_str(),
            ),
            (false, false, true, true, Some("anonymous"))
        );
        assert_eq!(
            (
                learner.require_user().ok(),
                learner.can_author(),
                matches!(learner.require_author(), Err(Error::Forbidden(_))),
                learner.summary()["role"].as_str(),
            ),
            (Some("user-1"), false, true, Some("learner"))
        );
        assert_eq!(
            (
                author.require_author().ok(),
                author.can_author(),
                author.summary()["role"].as_str(),
            ),
            (Some("owner-1"), true, Some("author"))
        );
    }
}
