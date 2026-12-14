#!/usr/bin/env bash
# Automated rollback to the revision that was live before this build's deploy.
# Only acts if this build actually created a new revision, so re-running a
# build with an unchanged image never rolls back to something older.
# Usage: rollback.sh <service>
set -euo pipefail

SERVICE="${1:?service required}"
NS="${SECURESHOP_NAMESPACE:-secureshop}"

before="$(cat ".deploy/$SERVICE.revision-before" 2>/dev/null || true)"
current="$(kubectl -n "$NS" get deploy "$SERVICE" \
  -o jsonpath='{.metadata.annotations.deployment\.kubernetes\.io/revision}' 2>/dev/null || true)"

if [[ -z "$before" ]]; then
  echo "No previous revision of $SERVICE existed (first deploy) - nothing to roll back to."
  exit 0
fi
if [[ "$before" == "$current" ]]; then
  echo "$SERVICE is still at revision $current - nothing to roll back."
  exit 0
fi

echo "Rolling $SERVICE back: revision $current -> $before"
kubectl -n "$NS" rollout undo "deploy/$SERVICE" --to-revision="$before"
kubectl -n "$NS" rollout status "deploy/$SERVICE" --timeout=300s
kubectl -n "$NS" annotate deploy "$SERVICE" \
  kubernetes.io/change-cause="auto-rollback by ${JOB_NAME:-manual} #${BUILD_NUMBER:-0}" --overwrite >/dev/null
echo "Rollback complete."
