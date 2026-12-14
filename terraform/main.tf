# -----------------------------------------------------------------------------
# SecureShop platform - single entry point (`terraform apply`, driven by
# ../bootstrap.sh). Provisions everything around the adopted tooling host and
# then hands off to Ansible automatically (see ansible.tf).
# -----------------------------------------------------------------------------

data "aws_caller_identity" "current" {}

# Resolves an assumed-role session ARN to the underlying role ARN, so the
# runtime role can trust "whoever is running Terraform on the tooling host".
data "aws_iam_session_context" "current" {
  arn = data.aws_caller_identity.current.arn
}

# --- Adopted tooling host -------------------------------------------------------
# Created by hand in the console (with its Elastic IP). Terraform reads it
# instead of owning it, so `terraform destroy` can never delete the machine
# that runs Terraform and Jenkins.

data "aws_instance" "tooling" {
  instance_id = var.tooling_instance_id
}

data "aws_subnet" "tooling" {
  id = data.aws_instance.tooling.subnet_id
}

data "aws_eip" "tooling" {
  filter {
    name   = "instance-id"
    values = [var.tooling_instance_id]
  }
}

data "aws_network_interface" "tooling" {
  filter {
    name   = "attachment.instance-id"
    values = [var.tooling_instance_id]
  }
  filter {
    name   = "attachment.device-index"
    values = ["0"]
  }
}

locals {
  account_id = data.aws_caller_identity.current.account_id
  repo_path  = trimsuffix(replace(replace(var.git_repo_url, "https://github.com/", ""), "git@github.com:", ""), ".git")
  repo_owner = split("/", local.repo_path)[0]
  repo_name  = split("/", local.repo_path)[1]
}

# --- Modules -------------------------------------------------------------------

module "network" {
  source               = "./modules/network"
  project              = var.project
  vpc_id               = data.aws_subnet.tooling.vpc_id
  cluster_subnet_cidrs = var.cluster_subnet_cidrs
  db_subnet_cidrs      = var.db_subnet_cidrs
  web_allowed_cidrs    = var.web_allowed_cidrs
  tooling_eni_id       = data.aws_network_interface.tooling.id
  instance_type        = var.worker_instance_type
}

#trivy:ignore:AWS-0095 SSE uses the AWS-managed SNS key (alias/aws/sns) to avoid KMS charges.
#trivy:ignore:AWS-0136 Same: order e-mails are encrypted with the AWS-managed key; a customer-managed KMS key adds cost, not protection, here.
resource "aws_sns_topic" "notifications" {
  name              = "${var.project}-notifications"
  kms_master_key_id = "alias/aws/sns"
}

resource "aws_sns_topic_subscription" "email" {
  count     = var.notification_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.notifications.arn
  protocol  = "email"
  endpoint  = var.notification_email
}

module "rds" {
  source               = "./modules/rds"
  project              = var.project
  subnet_ids           = module.network.db_subnet_ids
  security_group_id    = module.network.rds_sg_id
  instance_class       = var.db_instance_class
  engine_version       = var.db_engine_version
  allocated_storage_gb = var.db_allocated_storage_gb
}

module "secrets" {
  source  = "./modules/secrets"
  project = var.project
  db = {
    host     = module.rds.endpoint
    port     = module.rds.port
    name     = module.rds.db_name
    username = module.rds.username
    password = module.rds.password
  }
  github_token      = var.github_token
  slack_webhook_url = var.slack_webhook_url
}

module "iam" {
  source                  = "./modules/iam"
  project                 = var.project
  region                  = var.region
  account_id              = local.account_id
  bootstrap_principal_arn = data.aws_iam_session_context.current.issuer_arn
  secret_arn              = module.secrets.secret_arn
  sns_topic_arn           = aws_sns_topic.notifications.arn
}

module "compute" {
  source                      = "./modules/compute"
  project                     = var.project
  subnet_ids                  = module.network.cluster_subnet_ids
  security_group_id           = module.network.cluster_sg_id
  instance_profile            = module.iam.node_instance_profile
  control_plane_instance_type = var.control_plane_instance_type
  worker_instance_type        = var.worker_instance_type
  worker_count                = var.worker_count
  volume_size_gb              = var.node_volume_size_gb
}

# The tooling host is the platform's power switch: starting/stopping it
# starts/stops the cluster nodes and RDS automatically (EventBridge + Step Functions).
module "power" {
  source              = "./modules/power"
  project             = var.project
  region              = var.region
  account_id          = data.aws_caller_identity.current.account_id
  enabled             = var.power_follows_tooling_host
  tooling_instance_id = var.tooling_instance_id
  node_ids            = module.compute.node_ids
  db_identifier       = module.rds.identifier
}

# --- Adjustments to the adopted tooling host ---------------------------------------
# Tag it (so the runtime role may power it) and allow 2 metadata
# hops so containers on it (Grafana's CloudWatch data source) can use the
# instance role. Both calls are idempotent.
resource "null_resource" "tooling_host_settings" {
  triggers = {
    instance_id = var.tooling_instance_id
    project     = var.project
  }

  provisioner "local-exec" {
    interpreter = ["/bin/bash", "-c"]
    command     = <<-EOT
      set -euo pipefail
      aws ec2 create-tags --region ${var.region} --resources ${var.tooling_instance_id} \
        --tags Key=Project,Value=${var.project} Key=Role,Value=tooling
      aws ec2 modify-instance-metadata-options --region ${var.region} \
        --instance-id ${var.tooling_instance_id} \
        --http-tokens required --http-put-response-hop-limit 2 --http-endpoint enabled >/dev/null
    EOT
  }
}
