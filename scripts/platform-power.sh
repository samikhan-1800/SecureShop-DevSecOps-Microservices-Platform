#!/usr/bin/env bash
# -----------------------------------------------------------------------------
# platform-power.sh - start/stop the cluster nodes + RDS by hand. Normally not
# needed: they start/stop automatically with the tooling host (EventBridge +
# Step Functions, terraform/modules/power). Finds resources by the
# Project tag, so it never touches anything else in the account.
# Usage: scripts/platform-power.sh start|stop|status [--include-tooling]
# -----------------------------------------------------------------------------
set -euo pipefail

ACTION="${1:-status}"
INCLUDE_TOOLING=false
[[ "${2:-}" == "--include-tooling" ]] && INCLUDE_TOOLING=true
PROJECT="${PROJECT:-secureshop}"
DB_ID="${PROJECT}-db"

# Every Kubernetes node (control plane, workers and the dedicated admin node)
# carries a Role tag starting with k8s-, so new node types are picked up too.
roles="k8s-*"
$INCLUDE_TOOLING && roles="$roles,tooling"

ids=$(aws ec2 describe-instances \
  --filters "Name=tag:Project,Values=$PROJECT" "Name=tag:Role,Values=$roles" \
            "Name=instance-state-name,Values=pending,running,stopping,stopped" \
  --query 'Reservations[].Instances[].InstanceId' --output text)

case "$ACTION" in
  start)
    aws rds start-db-instance --db-instance-identifier "$DB_ID" >/dev/null 2>&1 || echo "RDS already running/starting"
    [[ -n "$ids" ]] && aws ec2 start-instances --instance-ids $ids --output table
    ;;
  stop)
    $INCLUDE_TOOLING && echo "Note: the tooling host (Jenkins etc.) stops too - start it again from the AWS console/CLI."
    [[ -n "$ids" ]] && aws ec2 stop-instances --instance-ids $ids --output table
    aws rds stop-db-instance --db-instance-identifier "$DB_ID" >/dev/null 2>&1 || echo "RDS already stopped/stopping"
    ;;
  status)
    aws ec2 describe-instances --instance-ids $ids \
      --query 'Reservations[].Instances[].{Name:Tags[?Key==`Name`]|[0].Value,State:State.Name,Type:InstanceType,PrivateIP:PrivateIpAddress}' \
      --output table
    aws rds describe-db-instances --db-instance-identifier "$DB_ID" \
      --query 'DBInstances[].{DB:DBInstanceIdentifier,Status:DBInstanceStatus,Class:DBInstanceClass}' --output table
    ;;
  *)
    echo "Usage: $0 start|stop|status [--include-tooling]" >&2
    exit 2
    ;;
esac
