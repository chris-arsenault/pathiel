# ── Platform context ────────────────────────────────────────

module "ctx" {
  source = "git::https://github.com/chris-arsenault/ahara-tf-patterns.git//modules/platform-context"
}

# ── ALB API & MCP ───────────────────────────────────────────

module "api" {
  source   = "git::https://github.com/chris-arsenault/ahara-tf-patterns.git//modules/alb-api"
  prefix   = local.prefix
  hostname = local.api_hostname

  vpc     = module.ctx.vpc
  alb     = module.ctx.alb
  cognito = module.ctx.cognito

  environment = local.common_env

  # The edge module (edge.tf) owns the hostname DNS record.
  dns_record = false

  # RFC 9728 protected resource metadata read by chat agents after a 401 from /mcp.
  protected_resource = {
    priority             = 483
    resource             = "https://${local.api_hostname}/mcp"
    authorization_server = nonsensitive(data.aws_ssm_parameter.agent_issuer.value)
  }

  # Ahara API keys, swapped for JWTs by the edge (edge.tf). The token's aud is
  # the API base URL registered in the ahara-auth app registry.
  key_auth = {
    issuer   = nonsensitive(data.aws_ssm_parameter.key_issuer.value)
    jwks     = nonsensitive(data.aws_ssm_parameter.key_jwks.value)
    audience = "https://${local.api_hostname}"
  }

  lambdas = {
    pathiel-api = {
      binary = "${path.module}/../../backend/target/lambda/pathiel-api/bootstrap"
      routes = [
        {
          priority      = 480
          paths         = ["/health"]
          methods       = ["GET", "HEAD"]
          authenticated = false
        },
        {
          priority      = 481
          key_priority  = 478
          paths         = ["/api/*"]
          authenticated = true
          jwt_claims = [
            { name = "client_id", values = [module.cognito_app.client_id] },
            { name = "ahara_apps", format = "string-array", values = ["pathiel"] },
            { name = "token_use", values = ["access"] },
          ]
        },
        {
          priority      = 482
          key_priority  = 479
          paths         = ["/mcp"]
          authenticated = true
          jwt_claims = [
            { name = "aud", values = ["https://${local.api_hostname}/mcp"] },
            { name = "ahara_apps", format = "string-array", values = ["pathiel"] },
            { name = "token_use", values = ["access"] },
          ]
        },
        # Appended so existing index-keyed rules (0..2) keep their priorities; ALB evaluates 477 before 478/481.
        {
          priority      = 477
          paths         = ["/api/public/*"]
          methods       = ["GET", "POST", "HEAD"]
          authenticated = false
        },
      ]
    }
  }
}
