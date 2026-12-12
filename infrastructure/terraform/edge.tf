# CloudFront in front of the API: adds WWW-Authenticate on ALB 401s so chat agents
# discover OAuth metadata, and owns the api.pathiel.ahara.io Route53 record.
module "edge" {
  source = "git::https://github.com/chris-arsenault/ahara-tf-patterns.git//modules/edge"

  hostname        = local.api_hostname
  certificate_arn = module.api.certificate_arn
  alb             = module.ctx.alb
}
