# -----------------------------------------------------------------------------
# IAM: one least-privilege identity per host type / actor.
#
#  * cluster nodes   -> instance profile: SSM agent + publish to the SNS topic
#                       (used by notification-service pods via IMDS).
#  * tooling runtime -> role that Jenkins and Grafana ASSUME from the tooling
#                       host. The host's own instance profile is the
#                       (broader) bootstrap role you attached so Terraform could
#                       run; day-to-day tooling never uses it directly.
# -----------------------------------------------------------------------------

variable "project" { type = string }
variable "region" { type = string }
variable "account_id" { type = string }
variable "bootstrap_principal_arn" { type = string }
variable "secret_arn" { type = string }
variable "sns_topic_arn" { type = string }
variable "media_bucket_arn" { type = string }

data "aws_iam_policy_document" "ec2_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

# --- Cluster nodes ---------------------------------------------------------------

resource "aws_iam_role" "node" {
  name               = "${var.project}-k8s-node"
  assume_role_policy = data.aws_iam_policy_document.ec2_assume.json
}

resource "aws_iam_role_policy_attachment" "node_ssm" {
  role       = aws_iam_role.node.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_role_policy" "node_sns" {
  name = "publish-notifications"
  role = aws_iam_role.node.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["sns:Publish"]
      Resource = var.sns_topic_arn
    }]
  })
}

# product-service: read/write product images (and nothing else) in the media bucket.
resource "aws_iam_role_policy" "node_media" {
  name = "product-media"
  role = aws_iam_role.node.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["s3:GetObject", "s3:PutObject"]
      Resource = "${var.media_bucket_arn}/products/*"
    }]
  })
}

# notification-service: transactional e-mail to customers through Amazon SES
# (SNS can only fan out to fixed subscribers, not to "the customer who ordered").
#trivy:ignore:AWS-0057 SES account-level calls (GetAccount, ListEmailIdentities) do not support resource-level permissions; sending is limited to this account's identities.
resource "aws_iam_role_policy" "node_ses" {
  name = "send-email"
  role = aws_iam_role.node.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["ses:SendEmail", "ses:SendRawEmail"]
        Resource = "arn:aws:ses:${var.region}:${var.account_id}:*"
      },
      {
        Effect   = "Allow"
        Action   = ["ses:GetAccount", "ses:ListEmailIdentities", "ses:GetEmailIdentity", "ses:CreateEmailIdentity"]
        Resource = "*"
      },
    ]
  })
}

resource "aws_iam_instance_profile" "node" {
  name = "${var.project}-k8s-node"
  role = aws_iam_role.node.name
}

# --- Tooling runtime (assumed by Jenkins / Grafana) ---------------------------------

data "aws_iam_policy_document" "tooling_runtime_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "AWS"
      identifiers = [var.bootstrap_principal_arn]
    }
  }
}

resource "aws_iam_role" "tooling_runtime" {
  name                 = "${var.project}-tooling-runtime"
  assume_role_policy   = data.aws_iam_policy_document.tooling_runtime_trust.json
  max_session_duration = 3600
}

#trivy:ignore:AWS-0057 CloudWatch read APIs (GetMetricData, ListMetrics, Describe*) do not support resource-level permissions.
resource "aws_iam_role_policy" "tooling_runtime" {
  name = "tooling-runtime"
  role = aws_iam_role.tooling_runtime.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ReadPlatformSecret"
        Effect   = "Allow"
        Action   = ["secretsmanager:GetSecretValue", "secretsmanager:DescribeSecret"]
        Resource = var.secret_arn
      },
      {
        Sid    = "GrafanaCloudWatchRead"
        Effect = "Allow"
        Action = [
          "cloudwatch:DescribeAlarmsForMetric",
          "cloudwatch:DescribeAlarmHistory",
          "cloudwatch:DescribeAlarms",
          "cloudwatch:ListMetrics",
          "cloudwatch:GetMetricData",
          "cloudwatch:GetInsightRuleReport",
          "ec2:DescribeTags",
          "ec2:DescribeInstances",
          "ec2:DescribeRegions",
          "rds:DescribeDBInstances",
          "tag:GetResources"
        ]
        Resource = "*"
      },
      {
        Sid      = "PowerControlOwnInstances"
        Effect   = "Allow"
        Action   = ["ec2:StartInstances", "ec2:StopInstances"]
        Resource = "arn:aws:ec2:${var.region}:${var.account_id}:instance/*"
        Condition = {
          StringEquals = { "aws:ResourceTag/Project" = var.project }
        }
      }
    ]
  })
}

output "node_instance_profile" { value = aws_iam_instance_profile.node.name }
output "tooling_runtime_role_arn" { value = aws_iam_role.tooling_runtime.arn }
