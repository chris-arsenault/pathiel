locals {
  prefix      = "pathiel"
  domain_name = "ahara.io"

  api_hostname      = "api.pathiel.${local.domain_name}"
  frontend_hostname = "pathiel.${local.domain_name}"

  db_env = {
    DB_HOST     = module.ctx.rds_address
    DB_PORT     = module.ctx.rds_port
    DB_NAME     = nonsensitive(data.aws_ssm_parameter.db_database.value)
    DB_USERNAME = nonsensitive(data.aws_ssm_parameter.db_username.value)
    DB_PASSWORD = nonsensitive(data.aws_ssm_parameter.db_password.value)
  }

  common_env = merge(local.db_env, {
    API_BASE_URL = "https://${local.api_hostname}"
    APP_BASE_URL = "https://${local.frontend_hostname}"
    RUST_LOG     = "pathiel=info"
  })
}
