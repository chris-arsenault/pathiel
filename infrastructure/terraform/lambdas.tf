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

  # create_upload presigns PUTs to the media bucket as this role (media.tf).
  iam_policy = [data.aws_iam_policy_document.media_upload.json]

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
      ]
    }
  }
}

data "aws_lb_target_group" "pathiel_api" {
  name       = "${local.prefix}-pathiel-api-tg"
  depends_on = [module.api]
}

# Drop the duplicate state address left by a failed route index shift without
# deleting the live /mcp listener rule (which remains managed at pathiel-api-2).
moved {
  from = module.api.aws_lb_listener_rule.this["pathiel-api-3"]
  to   = aws_lb_listener_rule.duplicate_mcp_rule
}

removed {
  from = aws_lb_listener_rule.duplicate_mcp_rule

  lifecycle {
    destroy = false
  }
}

# Unauthenticated public API route (evaluated at priority 477, ahead of /api/* at 478/481).
resource "aws_lb_listener_rule" "api_public" {
  listener_arn = module.ctx.alb.listener_arn
  priority     = 477

  condition {
    host_header {
      values = [local.api_hostname]
    }
  }

  condition {
    path_pattern {
      values = ["/api/public/*"]
    }
  }

  condition {
    http_request_method {
      values = ["GET", "POST", "HEAD"]
    }
  }

  action {
    type             = "forward"
    target_group_arn = data.aws_lb_target_group.pathiel_api.arn
  }
}
