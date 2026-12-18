#!/usr/bin/env bash
# Deploys one service: renders its manifests (image tag + environment
# placeholders), applies them with the namespace-scoped deployer account and
# waits for the rollout. A rollout that never becomes healthy is rolled back
# immediately. Records the previous revision so the E2E stage can roll back too.
# Usage: deploy-service.sh <service> <image>
set -euo pipefail

SERVICE="${1:?service required}"
IMAGE="${2:?image required}"
NS="${SECURESHOP_NAMESPACE:-secureshop}"
MANIFESTS="services/$SERVICE/k8s"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# Product-image bucket: provided by JCasC, or derived from the account id in the
# SNS topic ARN (Terraform names it <project>-media-<account id>).
if [ -z "${MEDIA_BUCKET:-}" ] && [ -n "${SNS_TOPIC_ARN:-}" ]; then
  MEDIA_BUCKET="secureshop-media-$(cut -d: -f5 <<<"$SNS_TOPIC_ARN")"
fi

mkdir -p .deploy
kubectl -n "$NS" get deploy "$SERVICE" \
  -o jsonpath='{.metadata.annotations.deployment\.kubernetes\.io/revision}' \
  > ".deploy/$SERVICE.revision-before" 2>/dev/null || : > ".deploy/$SERVICE.revision-before"
echo "Revision before deploy: $(cat ".deploy/$SERVICE.revision-before" || true)"

for f in "$MANIFESTS"/*.yaml; do
  sed \
    -e "s#__IMAGE__#${IMAGE}#g" \
    -e "s#__SNS_TOPIC_ARN__#${SNS_TOPIC_ARN:-}#g" \
    -e "s#__AWS_REGION__#${AWS_REGION:-us-east-1}#g" \
    -e "s#__TOOLING_URL__#${TOOLING_URL:-}#g" \
    -e "s#__CLUSTER_URL__#${CLUSTER_INGRESS_URL:-}#g" \
    -e "s#__ADMIN_URL__#${ADMIN_URL:-}#g" \
    -e "s#__MEDIA_BUCKET__#${MEDIA_BUCKET:-}#g" \
    -e "s#__GIT_SHA__#${GIT_SHA:-unknown}#g" \
    "$f"
  echo "---"
done | kubectl -n "$NS" apply -f -

kubectl -n "$NS" annotate deploy "$SERVICE" \
  kubernetes.io/change-cause="${JOB_NAME:-manual} #${BUILD_NUMBER:-0} ${GIT_SHA:-}" --overwrite >/dev/null

if ! kubectl -n "$NS" rollout status "deploy/$SERVICE" --timeout=300s; then
  echo "Rollout did not become healthy - rolling back."
  "$SCRIPT_DIR/rollback.sh" "$SERVICE"
  exit 1
fi

echo "Pods for $SERVICE:"
kubectl -n "$NS" get pods -l "app=$SERVICE" -o wide
