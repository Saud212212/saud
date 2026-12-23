# Production deployment on AWS / النشر على AWS

Everything stays in one Saudi AWS region (data residency). AWS announced its Saudi Arabia region for
December 2026: put its region code in `terraform.tfvars` once your account lists it. Until then, do not
deploy customer data elsewhere.

كل الموارد في منطقة AWS سعودية واحدة لتوطين البيانات. أعلنت AWS منطقتها في السعودية لشهر ديسمبر 2026؛ ضع رمزها في الإعدادات عند توفّرها.

## What Terraform creates (`infra/terraform`)

| Part | Detail |
|---|---|
| Network | VPC over 2–3 zones: public subnets (load balancer, NAT), private (app nodes), data (DB, Redis; no internet route). Rejected-traffic flow logs. |
| Database | PostgreSQL 16 on RDS, Multi-AZ, KMS-encrypted, TLS enforced, deletion protection. **Daily automated backups kept 30 days** with point-in-time recovery, plus AWS Backup: daily snapshots (30 days) and monthly (1 year) in a locked vault. |
| Redis 7 | ElastiCache, two nodes with failover, TLS and auth token (BullMQ queues). |
| Kubernetes | EKS with KMS-encrypted secrets, API endpoint limited to `admin_cidrs`, managed Graviton nodes in private subnets, Pod Identity roles. |
| Invoice archive | S3 with Object Lock: objects cannot be changed or deleted for 7 years (`COMPLIANCE` mode). |
| Secrets | Secrets Manager: generated JWT key, encryption key, DB passwords, Redis URL; a second secret for payment/AI keys you fill in. |
| Images | ECR, immutable tags, scan on push. |

## First deployment

```bash
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars   # region, account id, admin CIDRs
terraform init && terraform apply

# 1. Database roles (once). RDS does not allow BYPASSRLS, so the system role reaches tenant rows
#    through the `system_access` policy (infra/sql/system-access.sql) instead.
#    Run from a pod or bastion inside the VPC:
psql "host=$(terraform output -raw db_endpoint) dbname=autocomply user=autocomply_admin sslmode=verify-full sslrootcert=rds-global-bundle.pem" \
  -v owner_pw="<DB_OWNER_PASSWORD from autocomply/app>" -v app_pw="<DB_APP_PASSWORD>" -f ../sql/rds-bootstrap.sql
#    The admin password is in the secret named by `terraform output db_master_secret_arn`.

# 2. Payment gateway and AI keys: edit the `autocomply/providers` secret in Secrets Manager.

# 3. Cluster add-ons (Helm): AWS Load Balancer Controller, External Secrets Operator
#    (namespace external-secrets, service account external-secrets), metrics-server, cluster-autoscaler.

# 4. Image
docker build -f infra/docker/node.Dockerfile -t "$(terraform output -raw ecr_repository_url):$(git rev-parse --short HEAD)" .
docker push ...

# 5. Edit infra/k8s/overlays/prod (image, region, hosts, ACM certificate), then
kubectl apply -k infra/k8s/overlays/prod
kubectl -n autocomply wait --for=condition=complete job/autocomply-migrate --timeout=10m
```

For each release: build and push a new tag, set it in the overlay, delete the old
`autocomply-migrate` job, and apply again. The migrate job runs `prisma migrate deploy` and re-applies
`system-access.sql`, so new tables get the system policy automatically.

## Restore / الاستعادة

- Point in time (last 30 days): `aws rds restore-db-instance-to-point-in-time --source-db-instance-identifier autocomply --target-db-instance-identifier autocomply-restore --restore-time <UTC>`, then switch `DATABASE_URL_*` in the `autocomply/app` secret to the new endpoint.
- From a vault snapshot: AWS Backup console → vault `autocomply` → restore.
- Test a restore every quarter; a backup that was never restored is not a backup.

## Before go-live, still outside this code / ما زال مطلوباً قبل الإطلاق

- External DAST/penetration test, SAMA Cybersecurity Framework and PDPL review, SOC 2 / ISO 27001 audits.
- Load test against the stated targets (response time, concurrency) on staging sized like production.
- CloudWatch alarms and on-call paging; WAF rules on the load balancer (`alb.ingress.kubernetes.io/wafv2-acl-arn`).
