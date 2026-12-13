# Per-project DB credentials and shared auth parameters

data "aws_ssm_parameter" "db_username" {
  name = "/ahara/db/pathiel/username"
}

data "aws_ssm_parameter" "db_password" {
  name = "/ahara/db/pathiel/password"
}

data "aws_ssm_parameter" "db_database" {
  name = "/ahara/db/pathiel/database"
}

data "aws_ssm_parameter" "agent_issuer" {
  name = "/ahara-auth/agent-issuer"
}

# Ahara API keys: the edge swapper exchanges them for JWTs from this issuer,
# which the ALB key rules check.
data "aws_ssm_parameter" "key_issuer" {
  name = "/ahara-auth/key-issuer"
}

data "aws_ssm_parameter" "key_jwks" {
  name = "/ahara-auth/key-jwks"
}

# Platform owner subject: always holds the Author role in Pathiel.
data "aws_ssm_parameter" "owner_subject" {
  name = "/ahara/cognito/owner-subject"
}
