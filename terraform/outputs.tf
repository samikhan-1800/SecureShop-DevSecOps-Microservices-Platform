output "storefront_url" {
  value = "http://${module.compute.ingress_public_ip}/"
}

output "admin_url" {
  description = "Admin portal - a separate node and Elastic IP from the storefront."
  value       = "http://${module.compute.admin_public_ip}/"
}

output "admin_ingress_ip" {
  value = module.compute.admin_public_ip
}

output "media_bucket" {
  value = aws_s3_bucket.media.bucket
}

output "tooling_url" {
  value = "http://${data.aws_eip.tooling.public_ip}/"
}

output "jenkins_url" {
  value = "http://${data.aws_eip.tooling.public_ip}/jenkins/"
}

output "sonarqube_url" {
  value = "http://${data.aws_eip.tooling.public_ip}/sonarqube/"
}

output "grafana_url" {
  value = "http://${data.aws_eip.tooling.public_ip}/grafana/"
}

output "prometheus_url" {
  value = "http://${data.aws_eip.tooling.public_ip}/prometheus/"
}

output "cluster_ingress_ip" {
  value = module.compute.ingress_public_ip
}

output "control_plane_private_ip" {
  value = module.compute.control_plane.private_ip
}

output "worker_private_ips" {
  value = { for k, v in module.compute.workers : k => v.private_ip }
}

output "rds_endpoint" {
  value = module.rds.endpoint
}

output "secret_name" {
  description = "All generated credentials: aws secretsmanager get-secret-value --secret-id <this>"
  value       = module.secrets.secret_name
}

output "tooling_runtime_role_arn" {
  value = module.iam.tooling_runtime_role_arn
}
