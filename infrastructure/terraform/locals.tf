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
    API_BASE_URL  = "https://${local.api_hostname}"
    APP_BASE_URL  = "https://${local.frontend_hostname}"
    OWNER_SUBJECT = nonsensitive(data.aws_ssm_parameter.owner_subject.value)
    RUST_LOG      = "pathiel=info"

    # Where create_upload sends files and where readers fetch them (media.tf).
    MEDIA_BUCKET   = aws_s3_bucket.media.id
    MEDIA_BASE_URL = "https://${local.media_hostname}"
  })
}
