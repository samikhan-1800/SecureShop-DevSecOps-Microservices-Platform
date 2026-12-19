# -----------------------------------------------------------------------------
# Power follows the tooling host.
#
# The tooling host is the "main switch" for the whole platform:
#   tooling host -> running        => start the Kubernetes nodes + RDS
#   tooling host -> stopping       => stop  the Kubernetes nodes + RDS
#   RDS auto-started by AWS (it restarts stopped databases after 7 days)
#   while the tooling host is off  => stop RDS again
#
# EventBridge reacts to the EC2 / RDS state-change events (within seconds, no
# matter how the host was stopped: console, CLI, OS shutdown) and runs a Step
# Functions workflow that calls the EC2 / RDS APIs directly - no Lambda code,
# nothing running on the host itself. The workflow waits until each resource
# is in a state where the action is allowed (e.g. RDS cannot be stopped while
# it is still starting) and treats "already in the desired state" as success.
# -----------------------------------------------------------------------------

variable "project" { type = string }
variable "region" { type = string }
variable "account_id" { type = string }
variable "enabled" { type = bool }
variable "tooling_instance_id" { type = string }
variable "node_ids" { type = list(string) }
variable "db_identifier" { type = string }

locals {
  name = "${var.project}-power"

  # Reads the tooling host's current state into $.state. Every action
  # re-checks it first, so a stop that is still waiting can never undo a
  # start that happened meanwhile (and vice versa).
  describe_tooling = {
    Type           = "Task"
    Resource       = "arn:aws:states:::aws-sdk:ec2:describeInstances"
    Parameters     = { InstanceIds = [var.tooling_instance_id] }
    ResultSelector = { "state.$" = "$.Reservations[0].Instances[0].State.Name" }
    Retry          = [{ ErrorEquals = ["States.ALL"], IntervalSeconds = 15, MaxAttempts = 5, BackoffRate = 2 }]
  }

  # Polls a resource until it can be acted on. Every loop waits 30 s; the
  # whole execution is capped by TimeoutSeconds below.
  definition = {
    Comment        = "Start/stop the SecureShop cluster nodes and RDS together with the tooling host"
    TimeoutSeconds = 3600
    StartAt        = "Route"
    States = {
      Route = {
        Type = "Choice"
        Choices = [
          { Variable = "$.action", StringEquals = "start", Next = "StartPlatform" },
          { Variable = "$.action", StringEquals = "stop", Next = "SettleBeforeStop" },
          { Variable = "$.action", StringEquals = "db-guard", Next = "CheckToolingHost" },
        ]
        Default = "Done"
      }

      # ---------------------------------------------------------------- start
      StartPlatform = {
        Type = "Parallel"
        Branches = [
          {
            StartAt = "NodesStartCheck"
            States = {
              NodesStartCheck = merge(local.describe_tooling, { Next = "NodesStartCheckDecision" })
              NodesStartCheckDecision = {
                Type = "Choice"
                Choices = [
                  { Variable = "$.state", StringEquals = "running", Next = "StartNodes" },
                  { Variable = "$.state", StringEquals = "pending", Next = "StartNodes" },
                ]
                Default = "NodesStartSkipped"
              }
              NodesStartSkipped = { Type = "Succeed" }
              StartNodes = {
                Type       = "Task"
                Resource   = "arn:aws:states:::aws-sdk:ec2:startInstances"
                Parameters = { InstanceIds = var.node_ids }
                # IncorrectInstanceState while the nodes are still stopping.
                Retry = [{ ErrorEquals = ["States.ALL"], IntervalSeconds = 30, MaxAttempts = 20, BackoffRate = 1 }]
                End   = true
              }
            }
          },
          {
            StartAt = "DescribeDbForStart"
            States = {
              DescribeDbForStart = {
                Type           = "Task"
                Resource       = "arn:aws:states:::aws-sdk:rds:describeDBInstances"
                Parameters     = { DbInstanceIdentifier = var.db_identifier }
                ResultSelector = { "status.$" = "$.DbInstances[0].DbInstanceStatus" }
                Retry          = [{ ErrorEquals = ["States.ALL"], IntervalSeconds = 15, MaxAttempts = 5, BackoffRate = 2 }]
                Next           = "DbStartDecision"
              }
              DbStartDecision = {
                Type = "Choice"
                Choices = [
                  { Variable = "$.status", StringEquals = "stopped", Next = "DbStartCheck" },
                  { Variable = "$.status", StringEquals = "available", Next = "DbStarted" },
                  { Variable = "$.status", StringEquals = "starting", Next = "DbStarted" },
                ]
                Default = "WaitBeforeStartingDb"
              }
              WaitBeforeStartingDb = { Type = "Wait", Seconds = 30, Next = "DescribeDbForStart" }
              DbStartCheck         = merge(local.describe_tooling, { Next = "DbStartCheckDecision" })
              DbStartCheckDecision = {
                Type = "Choice"
                Choices = [
                  { Variable = "$.state", StringEquals = "running", Next = "StartDb" },
                  { Variable = "$.state", StringEquals = "pending", Next = "StartDb" },
                ]
                Default = "DbStarted"
              }
              StartDb = {
                Type       = "Task"
                Resource   = "arn:aws:states:::aws-sdk:rds:startDBInstance"
                Parameters = { DbInstanceIdentifier = var.db_identifier }
                Catch      = [{ ErrorEquals = ["States.ALL"], Next = "WaitBeforeStartingDb" }]
                Next       = "DbStarted"
              }
              DbStarted = { Type = "Succeed" }
            }
          },
        ]
        End = true
      }

      # ---------------------------------------------------------------- stop
      # EventBridge delivers the "stopping" event before DescribeInstances
      # reflects it: an immediate check can still read "running" and skip the
      # nodes. Wait, then re-check (a quick restart in the meantime still
      # reads running/pending and correctly cancels the stop).
      SettleBeforeStop = { Type = "Wait", Seconds = 30, Next = "StopPlatform" }

      StopPlatform = {
        Type = "Parallel"
        Branches = [
          {
            StartAt = "NodesStopCheck"
            States = {
              NodesStopCheck = merge(local.describe_tooling, { Next = "NodesStopCheckDecision" })
              NodesStopCheckDecision = {
                Type = "Choice"
                Choices = [
                  { Variable = "$.state", StringEquals = "running", Next = "NodesStopSkipped" },
                  { Variable = "$.state", StringEquals = "pending", Next = "NodesStopSkipped" },
                ]
                Default = "StopNodes"
              }
              NodesStopSkipped = { Type = "Succeed" }
              StopNodes = {
                Type       = "Task"
                Resource   = "arn:aws:states:::aws-sdk:ec2:stopInstances"
                Parameters = { InstanceIds = var.node_ids }
                # IncorrectInstanceState while the nodes are still starting.
                Retry = [{ ErrorEquals = ["States.ALL"], IntervalSeconds = 30, MaxAttempts = 20, BackoffRate = 1 }]
                End   = true
              }
            }
          },
          {
            StartAt = "DescribeDbForStop"
            States = {
              DescribeDbForStop = {
                Type           = "Task"
                Resource       = "arn:aws:states:::aws-sdk:rds:describeDBInstances"
                Parameters     = { DbInstanceIdentifier = var.db_identifier }
                ResultSelector = { "status.$" = "$.DbInstances[0].DbInstanceStatus" }
                Retry          = [{ ErrorEquals = ["States.ALL"], IntervalSeconds = 15, MaxAttempts = 5, BackoffRate = 2 }]
                Next           = "DbStopDecision"
              }
              DbStopDecision = {
                Type = "Choice"
                Choices = [
                  { Variable = "$.status", StringEquals = "available", Next = "DbStopCheck" },
                  { Variable = "$.status", StringEquals = "stopped", Next = "DbStopped" },
                  { Variable = "$.status", StringEquals = "stopping", Next = "DbStopped" },
                ]
                # starting, backing-up, modifying, ... : wait until it settles.
                Default = "WaitBeforeStoppingDb"
              }
              WaitBeforeStoppingDb = { Type = "Wait", Seconds = 30, Next = "DescribeDbForStop" }
              DbStopCheck          = merge(local.describe_tooling, { Next = "DbStopCheckDecision" })
              DbStopCheckDecision = {
                Type = "Choice"
                Choices = [
                  { Variable = "$.state", StringEquals = "running", Next = "DbStopped" },
                  { Variable = "$.state", StringEquals = "pending", Next = "DbStopped" },
                ]
                Default = "StopDb"
              }
              StopDb = {
                Type       = "Task"
                Resource   = "arn:aws:states:::aws-sdk:rds:stopDBInstance"
                Parameters = { DbInstanceIdentifier = var.db_identifier }
                Catch      = [{ ErrorEquals = ["States.ALL"], Next = "WaitBeforeStoppingDb" }]
                Next       = "DbStopped"
              }
              DbStopped = { Type = "Succeed" }
            }
          },
        ]
        End = true
      }

      # ---------------------------------------------------------------- RDS 7-day auto-start guard
      CheckToolingHost = merge(local.describe_tooling, { Next = "ToolingHostOn" })
      ToolingHostOn = {
        Type = "Choice"
        Choices = [
          { Variable = "$.state", StringEquals = "running", Next = "Done" },
          { Variable = "$.state", StringEquals = "pending", Next = "Done" },
        ]
        # The host is off, so the database must be off too.
        Default = "StopPlatform"
      }

      Done = { Type = "Succeed" }
    }
  }
}

# --- Step Functions workflow -------------------------------------------------------

data "aws_iam_policy_document" "sfn_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["states.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [var.account_id]
    }
  }
}

resource "aws_iam_role" "sfn" {
  name               = "${local.name}-workflow"
  assume_role_policy = data.aws_iam_policy_document.sfn_trust.json
}

resource "aws_iam_role_policy" "sfn" {
  name = "power-control"
  role = aws_iam_role.sfn.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Action    = ["ec2:StartInstances", "ec2:StopInstances"]
        Resource  = "arn:aws:ec2:${var.region}:${var.account_id}:instance/*"
        Condition = { StringEquals = { "aws:ResourceTag/Project" = var.project } }
      },
      {
        # Describe* calls do not support resource-level permissions.
        Effect   = "Allow"
        Action   = ["ec2:DescribeInstances"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["rds:StartDBInstance", "rds:StopDBInstance", "rds:DescribeDBInstances"]
        Resource = "arn:aws:rds:${var.region}:${var.account_id}:db:${var.db_identifier}"
      },
      {
        # Required by Step Functions to deliver execution logs to CloudWatch.
        Effect = "Allow"
        Action = [
          "logs:CreateLogDelivery", "logs:GetLogDelivery", "logs:UpdateLogDelivery", "logs:DeleteLogDelivery",
          "logs:ListLogDeliveries", "logs:PutResourcePolicy", "logs:DescribeResourcePolicies", "logs:DescribeLogGroups",
        ]
        Resource = "*"
      },
    ]
  })
}

#trivy:ignore:AWS-0017 Execution logs contain only instance/DB ids and states; the AWS-managed key is sufficient.
resource "aws_cloudwatch_log_group" "sfn" {
  name              = "/aws/vendedlogs/states/${local.name}"
  retention_in_days = 14
}

resource "aws_sfn_state_machine" "power" {
  name       = local.name
  role_arn   = aws_iam_role.sfn.arn
  definition = jsonencode(local.definition)

  logging_configuration {
    log_destination        = "${aws_cloudwatch_log_group.sfn.arn}:*"
    include_execution_data = true
    level                  = "ALL"
  }

  depends_on = [aws_iam_role_policy.sfn]
}

# --- EventBridge rules -------------------------------------------------------------

data "aws_iam_policy_document" "events_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [var.account_id]
    }
  }
}

resource "aws_iam_role" "events" {
  name               = "${local.name}-events"
  assume_role_policy = data.aws_iam_policy_document.events_trust.json
}

resource "aws_iam_role_policy" "events" {
  name = "start-power-workflow"
  role = aws_iam_role.events.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["states:StartExecution"]
      Resource = aws_sfn_state_machine.power.arn
    }]
  })
}

locals {
  rules = {
    tooling-started = {
      description = "Tooling host is running -> start the cluster nodes and RDS"
      action      = "start"
      pattern = {
        source        = ["aws.ec2"]
        "detail-type" = ["EC2 Instance State-change Notification"]
        detail        = { "instance-id" = [var.tooling_instance_id], state = ["running"] }
      }
    }
    tooling-stopping = {
      description = "Tooling host is stopping -> stop the cluster nodes and RDS"
      action      = "stop"
      pattern = {
        source        = ["aws.ec2"]
        "detail-type" = ["EC2 Instance State-change Notification"]
        detail        = { "instance-id" = [var.tooling_instance_id], state = ["stopping", "shutting-down"] }
      }
    }
    db-started = {
      description = "RDS started (incl. AWS's 7-day auto-start) -> stop it again if the tooling host is off"
      action      = "db-guard"
      pattern = {
        source        = ["aws.rds"]
        "detail-type" = ["RDS DB Instance Event"]
        detail = {
          SourceIdentifier = [var.db_identifier]
          # 0154: starting because it exceeded the maximum stop time; 0088: started.
          EventID = ["RDS-EVENT-0154", "RDS-EVENT-0088"]
        }
      }
    }
  }
}

resource "aws_cloudwatch_event_rule" "power" {
  for_each      = local.rules
  name          = "${local.name}-${each.key}"
  description   = each.value.description
  event_pattern = jsonencode(each.value.pattern)
  state         = var.enabled ? "ENABLED" : "DISABLED"
}

resource "aws_cloudwatch_event_target" "power" {
  for_each = local.rules
  rule     = aws_cloudwatch_event_rule.power[each.key].name
  arn      = aws_sfn_state_machine.power.arn
  role_arn = aws_iam_role.events.arn
  input    = jsonencode({ action = each.value.action })

  retry_policy {
    maximum_event_age_in_seconds = 3600
    maximum_retry_attempts       = 10
  }
}

output "state_machine_arn" { value = aws_sfn_state_machine.power.arn }
