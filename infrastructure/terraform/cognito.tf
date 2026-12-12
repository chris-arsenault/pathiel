# Cognito client for the Pathiel SPA (shared platform pool)
module "cognito_app" {
  source  = "git::https://github.com/chris-arsenault/ahara-tf-patterns.git//modules/cognito-app"
  name    = "${local.prefix}-app"
  cognito = module.ctx.cognito

  public_oauth_client = true
  callback_urls       = ["https://${local.frontend_hostname}/"]
  logout_urls         = ["https://${local.frontend_hostname}/"]
}

# Publish the client ID so ahara-infra folds it into /ahara/auth-trigger/client-map
# and attaches managed login branding on its next apply.
resource "aws_ssm_parameter" "cognito_client" {
  name  = "/ahara/auth-trigger/clients/${local.prefix}"
  type  = "String"
  value = module.cognito_app.client_id
}
