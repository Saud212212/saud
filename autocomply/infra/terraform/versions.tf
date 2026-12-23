# AutoComply.sa production infrastructure on AWS, kept inside one Saudi region (data residency).
# البنية التحتية للإنتاج على AWS داخل منطقة سعودية واحدة (توطين البيانات).
terraform {
  required_version = ">= 1.9"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.0" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
    tls    = { source = "hashicorp/tls", version = "~> 4.0" }
  }
  # Remote state: create the bucket once, then uncomment (same region).
  # backend "s3" {
  #   bucket       = "autocomply-tfstate-<account>"
  #   key          = "prod/terraform.tfstate"
  #   region       = "<saudi-region>"
  #   encrypt      = true
  #   use_lockfile = true
  # }
}

provider "aws" {
  region = var.region
  # Refuse to run against any other region by mistake. / يمنع التشغيل على منطقة أخرى.
  allowed_account_ids = var.allowed_account_ids
  default_tags {
    tags = { Project = "autocomply", Environment = var.environment, ManagedBy = "terraform", DataResidency = "SA" }
  }
}
