# Generated application secrets. Values never appear in the Kubernetes manifests: External Secrets
# Operator copies them into the cluster. / الأسرار تُولَّد هنا ولا تظهر في ملفات النشر.
resource "random_password" "jwt" {
  length  = 64
  special = false
}

resource "random_bytes" "secrets_key" {
  length = 32
}

resource "random_password" "db_owner" {
  length  = 40
  special = false
}

resource "random_password" "db_app" {
  length  = 40
  special = false
}

locals {
  db_host = aws_db_instance.main.address
  db_tail = "${local.db_host}:5432/autocomply?sslmode=verify-full"
}

resource "aws_secretsmanager_secret" "app" {
  name                    = "${var.name}/app"
  kms_key_id              = aws_kms_key.main.arn
  recovery_window_in_days = 30
}

resource "aws_secretsmanager_secret_version" "app" {
  secret_id = aws_secretsmanager_secret.app.id
  secret_string = jsonencode({
    JWT_SECRET          = random_password.jwt.result
    SECRETS_KEY         = random_bytes.secrets_key.base64
    DB_OWNER_PASSWORD   = random_password.db_owner.result
    DB_APP_PASSWORD     = random_password.db_app.result
    DATABASE_URL_SYSTEM = "postgresql://autocomply_owner:${random_password.db_owner.result}@${local.db_tail}"
    DATABASE_URL        = "postgresql://autocomply_owner:${random_password.db_owner.result}@${local.db_tail}"
    DATABASE_URL_APP    = "postgresql://autocomply_app:${random_password.db_app.result}@${local.db_tail}"
    REDIS_URL           = "rediss://:${random_password.redis.result}@${aws_elasticache_replication_group.main.primary_endpoint_address}:6379"
  })
}

# Payment gateway, AI and similar third-party keys: filled in by operators after apply.
# مفاتيح بوابات الدفع والذكاء الاصطناعي: يضيفها فريق التشغيل بعد الإنشاء.
resource "aws_secretsmanager_secret" "providers" {
  name                    = "${var.name}/providers"
  kms_key_id              = aws_kms_key.main.arn
  recovery_window_in_days = 30
}

resource "aws_secretsmanager_secret_version" "providers" {
  secret_id     = aws_secretsmanager_secret.providers.id
  secret_string = jsonencode({ PAYMENT_PROVIDER = "moyasar", MOYASAR_SECRET_KEY = "", MOYASAR_WEBHOOK_SECRET = "", LLM_API_KEY = "" })
  lifecycle {
    ignore_changes = [secret_string]
  }
}
