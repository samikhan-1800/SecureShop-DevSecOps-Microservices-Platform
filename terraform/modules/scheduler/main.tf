# -----------------------------------------------------------------------------
# Automated cost control: EventBridge Scheduler calls the EC2 / RDS APIs
# directly (universal targets) - no Lambda to write, patch or pay for.
# Database and instances start together; services retry their DB connection
# and Kubernetes restarts any pod whose readiness check fails meanwhile.
# -----------------------------------------------------------------------------

variable "project" { type = string }
variable "enabled" { type = bool }
variable "timezone" { type = string }
variable "stop_cron" { type = string }
variable "start_cron" { type = string }
variable "instance_ids" { type = list(string) }
variable "db_identifier" { type = string }
variable "role_arn" { type = string }

locals {
  state = var.enabled ? "ENABLED" : "DISABLED"
}

resource "aws_scheduler_schedule_group" "this" {
  name = var.project
}

resource "aws_scheduler_schedule" "stop_instances" {
  name                         = "${var.project}-stop-instances"
  group_name                   = aws_scheduler_schedule_group.this.name
  schedule_expression          = var.stop_cron
  schedule_expression_timezone = var.timezone
  state                        = local.state

  flexible_time_window { mode = "OFF" }

  target {
    arn      = "arn:aws:scheduler:::aws-sdk:ec2:stopInstances"
    role_arn = var.role_arn
    input    = jsonencode({ InstanceIds = var.instance_ids })
  }
}

resource "aws_scheduler_schedule" "start_instances" {
  name                         = "${var.project}-start-instances"
  group_name                   = aws_scheduler_schedule_group.this.name
  schedule_expression          = var.start_cron
  schedule_expression_timezone = var.timezone
  state                        = local.state

  flexible_time_window { mode = "OFF" }

  target {
    arn      = "arn:aws:scheduler:::aws-sdk:ec2:startInstances"
    role_arn = var.role_arn
    input    = jsonencode({ InstanceIds = var.instance_ids })
  }
}

resource "aws_scheduler_schedule" "stop_db" {
  name                         = "${var.project}-stop-db"
  group_name                   = aws_scheduler_schedule_group.this.name
  schedule_expression          = var.stop_cron
  schedule_expression_timezone = var.timezone
  state                        = local.state

  flexible_time_window { mode = "OFF" }

  target {
    arn      = "arn:aws:scheduler:::aws-sdk:rds:stopDBInstance"
    role_arn = var.role_arn
    input    = jsonencode({ DbInstanceIdentifier = var.db_identifier })
    retry_policy {
      maximum_retry_attempts = 3
    }
  }
}

resource "aws_scheduler_schedule" "start_db" {
  name                         = "${var.project}-start-db"
  group_name                   = aws_scheduler_schedule_group.this.name
  schedule_expression          = var.start_cron
  schedule_expression_timezone = var.timezone
  state                        = local.state

  flexible_time_window { mode = "OFF" }

  target {
    arn      = "arn:aws:scheduler:::aws-sdk:rds:startDBInstance"
    role_arn = var.role_arn
    input    = jsonencode({ DbInstanceIdentifier = var.db_identifier })
    retry_policy {
      maximum_retry_attempts = 3
    }
  }
}
