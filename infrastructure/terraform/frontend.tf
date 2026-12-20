locals {
  # Shared links carry the item id URI-encoded (`dl%3Atopic`); accept the raw or decoded form.
  og_id_param = "replace(replace(replace(replace($1, '%3A', ':'), '%3a', ':'), '%2F', '/'), '%2f', '/')"

  # Previews expose only canonical library metadata (title and summary of the published
  # revision). Learner data, answer keys and questions never reach the OG server.
  og_content_columns = "document->>'title' AS title, COALESCE(NULLIF(document->>'summary', ''), 'Part of the Pathiel library.') AS summary"

  og_routes = [
    {
      pattern     = "/knowledge/:id"
      query       = "SELECT ${local.og_content_columns} FROM published_content WHERE id = ${local.og_id_param} AND kind NOT IN ('path', 'question')"
      title       = "{{title}}"
      description = "{{summary}}"
      og_type     = "article"
    },
    {
      pattern     = "/paths/:id"
      query       = "SELECT ${local.og_content_columns} FROM published_content WHERE id = ${local.og_id_param} AND kind = 'path'"
      title       = "{{title}}"
      description = "{{summary}}"
      og_type     = "article"
    },
  ]
}

# Frontend: S3 static assets, with HTML served by the platform OG server Lambda so shared
# links to library items and paths get per-item previews.
module "frontend" {
  source         = "git::https://github.com/chris-arsenault/ahara-tf-patterns.git//modules/website"
  prefix         = local.prefix
  hostname       = local.frontend_hostname
  site_directory = "${path.module}/../../frontend/dist"

  # og_config is set → the website module needs the VPC (OG Lambda) and the OG artifact.
  vpc         = module.ctx.vpc
  og_artifact = module.ctx.og_server

  runtime_config = {
    apiBaseUrl           = "https://${local.api_hostname}"
    authIssuer           = module.ctx.cognito_issuer
    authDomain           = module.ctx.cognito_domain
    cognitoClientId      = local.web_client_id
    voltafloraApiBaseUrl = "https://api.voltaflora.ahara.io"
    voltafloraAppBaseUrl = "https://voltaflora.ahara.io"
  }

  og_config = {
    site_name = "Pathiel"

    defaults = {
      title       = "Learning paths and understanding"
      description = "Follow learning paths through readings and sources, check your understanding, and keep notes from tutor sessions in one place."
      image       = "/pathiel-social.png"
    }

    routes      = local.og_routes
    environment = local.db_env
  }
}
