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
          paths         = ["/mcp"]
          authenticated = true
          jwt_claims = [
            { name = "aud", values = ["https://${local.api_hostname}/mcp"] },
            { name = "ahara_apps", format = "string-array", values = ["pathiel"] },
            { name = "token_use", values = ["access"] },
          ]
        },
      ]
    }
  }
}
