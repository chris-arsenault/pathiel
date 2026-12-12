# Cognito client for the Pathiel SPA (shared platform pool)
module "cognito_app" {
  source  = "git::https://github.com/chris-arsenault/ahara-tf-patterns.git//modules/cognito-app"
  name    = "${local.prefix}-app"
  cognito = module.ctx.cognito

  public_oauth_client = true
  callback_urls       = ["https://${local.frontend_hostname}/"]
  logout_urls         = ["https://${local.frontend_hostname}/"]
}
