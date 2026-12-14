#!/usr/bin/env bash
# Shared in-cluster resources every service depends on: Redis (cart store)
# and the Ingress routing rules. Applied by the platform pipeline.
set -euo pipefail

NS="${SECURESHOP_NAMESPACE:-secureshop}"

for f in k8s/platform/*.yaml; do
  cat "$f"
  echo "---"
done | kubectl -n "$NS" apply -f -

kubectl -n "$NS" rollout status deploy/redis --timeout=180s
kubectl -n "$NS" get deploy,svc,ingress -o wide
