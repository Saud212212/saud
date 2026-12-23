variable "region" {
  description = "AWS region inside Saudi Arabia. The AWS Saudi region was announced for December 2026: set its code once it is listed in your account. No default on purpose, so data never lands elsewhere by accident."
  type        = string
}

variable "allowed_account_ids" {
  description = "AWS account ids this configuration may touch."
  type        = list(string)
}

variable "environment" {
  type    = string
  default = "prod"
}

variable "name" {
  type    = string
  default = "autocomply"
}

variable "vpc_cidr" {
  type    = string
  default = "10.40.0.0/16"
}

variable "az_count" {
  description = "Availability zones to spread across (2 or 3)."
  type        = number
  default     = 3
  validation {
    condition     = var.az_count >= 2 && var.az_count <= 3
    error_message = "Use 2 or 3 availability zones."
  }
}

variable "db_instance_class" {
  type    = string
  default = "db.r6g.large"
}

variable "db_allocated_storage_gb" {
  type    = number
  default = 100
}

variable "backup_retention_days" {
  description = "Daily automated database backups kept this many days (spec: 30)."
  type        = number
  default     = 30
  validation {
    condition     = var.backup_retention_days >= 7 && var.backup_retention_days <= 35
    error_message = "RDS keeps automated backups for 7 to 35 days."
  }
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.medium"
}

variable "eks_version" {
  type    = string
  default = "1.34"
}

variable "node_instance_types" {
  type    = list(string)
  default = ["m7g.large"]
}

variable "node_min" {
  type    = number
  default = 3
}

variable "node_max" {
  type    = number
  default = 12
}

variable "archive_retention_years" {
  description = "Signed invoice XML is kept unchangeable for this many years (VAT law requires at least 6; the product promises 7)."
  type        = number
  default     = 7
}

variable "archive_lock_mode" {
  description = "COMPLIANCE: nobody, root included, can delete or shorten retention. GOVERNANCE: admins with a special permission can. Use GOVERNANCE in staging."
  type        = string
  default     = "COMPLIANCE"
  validation {
    condition     = contains(["COMPLIANCE", "GOVERNANCE"], var.archive_lock_mode)
    error_message = "COMPLIANCE or GOVERNANCE."
  }
}

variable "admin_cidrs" {
  description = "CIDRs allowed to reach the EKS API endpoint."
  type        = list(string)
}
