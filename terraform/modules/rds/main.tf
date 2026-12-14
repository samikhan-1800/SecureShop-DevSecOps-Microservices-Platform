# -----------------------------------------------------------------------------
# RDS PostgreSQL (Free-Tier class). One database, one schema per service
# (auth, catalog, orders) - schemas are created by each service's Prisma
# migrations, run automatically from the Jenkins pipeline.
# -----------------------------------------------------------------------------

variable "project" { type = string }
variable "subnet_ids" { type = list(string) }
variable "security_group_id" { type = string }
variable "instance_class" { type = string }
variable "engine_version" { type = string }
variable "allocated_storage_gb" { type = number }

resource "random_password" "master" {
  length  = 32
  special = false # avoids URL-encoding issues in DATABASE_URL
}

resource "aws_db_subnet_group" "this" {
  name       = "${var.project}-db"
  subnet_ids = var.subnet_ids
}

#trivy:ignore:AVD-AWS-0077 Backups are kept for 1 day to stay inside the free tier; this is a demo database.
#trivy:ignore:AVD-AWS-0176 IAM DB authentication is not used; credentials live in Secrets Manager.
#trivy:ignore:AVD-AWS-0177 Deletion protection is off so `terraform destroy` can tear the demo down cleanly.
#trivy:ignore:AVD-AWS-0133 Performance Insights is a paid feature on this instance class.
resource "aws_db_instance" "this" {
  identifier     = "${var.project}-db"
  engine         = "postgres"
  engine_version = var.engine_version
  instance_class = var.instance_class

  allocated_storage = var.allocated_storage_gb
  storage_type      = "gp2"
  storage_encrypted = true

  db_name  = "secureshop"
  username = "secureshop_admin"
  password = random_password.master.result
  port     = 5432

  db_subnet_group_name   = aws_db_subnet_group.this.name
  vpc_security_group_ids = [var.security_group_id]
  publicly_accessible    = false
  multi_az               = false

  backup_retention_period    = 1
  auto_minor_version_upgrade = true
  apply_immediately          = true
  skip_final_snapshot        = true
  deletion_protection        = false
  copy_tags_to_snapshot      = true

  enabled_cloudwatch_logs_exports = ["postgresql"]

  lifecycle {
    # Minor upgrades are applied by AWS; do not fight them on every plan.
    ignore_changes = [engine_version]
  }
}

output "endpoint" { value = aws_db_instance.this.address }
output "port" { value = aws_db_instance.this.port }
output "identifier" { value = aws_db_instance.this.identifier }
output "arn" { value = aws_db_instance.this.arn }
output "db_name" { value = aws_db_instance.this.db_name }
output "username" { value = aws_db_instance.this.username }
output "password" {
  value     = random_password.master.result
  sensitive = true
}
