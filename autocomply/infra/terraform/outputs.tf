output "cluster_name" {
  value = aws_eks_cluster.main.name
}

output "ecr_repository_url" {
  value = aws_ecr_repository.app.repository_url
}

output "db_endpoint" {
  value = aws_db_instance.main.address
}

output "db_master_secret_arn" {
  description = "RDS-managed master password (used once by the bootstrap job)."
  value       = aws_db_instance.main.master_user_secret[0].secret_arn
}

output "app_secret_name" {
  value = aws_secretsmanager_secret.app.name
}

output "providers_secret_name" {
  value = aws_secretsmanager_secret.providers.name
}

output "archive_bucket" {
  value = aws_s3_bucket.archive.bucket
}

output "region" {
  value = var.region
}
