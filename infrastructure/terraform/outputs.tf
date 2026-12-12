output "frontend_url" {
  value = module.frontend.url
}

output "api_url" {
  value = "https://${local.api_hostname}"
}

output "mcp_server_url" {
  value = "https://${local.api_hostname}/mcp"
}
