#!/usr/bin/env bash
# -----------------------------------------------------------------------------
# chaos-failover-demo.sh - automated failover demonstration.
#
#   1. shows where every SecureShop pod runs,
#   2. starts probing the live storefront once per second,
#   3. drains a worker node (kubectl drain),
#   4. waits until every Deployment is Available again and proves no
#      SecureShop pod is left on the drained node,
#   5. holds, uncordons the node, and prints a verdict with timings and the
#      storefront availability measured during the whole exercise.
#
# Runs from a laptop/tooling host (KUBECONFIG) or as the Jenkins job
# "secureshop/chaos-failover-demo". Always uncordons, even on Ctrl-C/failure.
#
# Usage:
#   scripts/chaos-failover-demo.sh [--node NAME] [--hold SECONDS]
#                                  [--probe-url URL] [--namespace NS] [--yes]
#   scripts/chaos-failover-demo.sh --uncordon-all
# -----------------------------------------------------------------------------
set -euo pipefail

NS="secureshop"
NODE=""
HOLD=30
PROBE_URL="${CLUSTER_INGRESS_URL:+${CLUSTER_INGRESS_URL%/}/api/health}"
ASSUME_YES=false
UNCORDON_ALL=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --node) NODE="${2:-}"; shift 2 ;;
    --hold) HOLD="${2:-30}"; shift 2 ;;
    --probe-url) PROBE_URL="${2:-}"; shift 2 ;;
    --namespace) NS="${2:?}"; shift 2 ;;
    --yes|-y) ASSUME_YES=true; shift ;;
    --uncordon-all) UNCORDON_ALL=true; shift ;;
    -h|--help) sed -n '2,24p' "$0"; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

if [[ -t 1 ]]; then
  B=$'\e[1m'; G=$'\e[32m'; R=$'\e[31m'; Y=$'\e[33m'; C=$'\e[36m'; N=$'\e[0m'
else
  B=""; G=""; R=""; Y=""; C=""; N=""
fi
step() { printf '\n%s[%s] %s%s\n' "$B$C" "$(date +%H:%M:%S)" "$*" "$N"; }
ok()   { printf '%s✔ %s%s\n' "$G" "$*" "$N"; }
warn() { printf '%s! %s%s\n' "$Y" "$*" "$N"; }
fail() { printf '%s✘ %s%s\n' "$R" "$*" "$N"; }

command -v kubectl >/dev/null || { fail "kubectl not found"; exit 1; }

workers() {
  kubectl get nodes -l 'node-role.kubernetes.io/worker' -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}'
}

if $UNCORDON_ALL; then
  for n in $(workers); do kubectl uncordon "$n" >/dev/null && echo "uncordoned $n"; done
  exit 0
fi

distribution() {
  kubectl -n "$NS" get pods --field-selector=status.phase=Running \
    -o custom-columns=NODE:.spec.nodeName --no-headers | sort | uniq -c \
    | awk '{printf "    %-32s %s pods\n", $2, $1}'
}

pod_table() {
  kubectl -n "$NS" get pods -o custom-columns='POD:.metadata.name,NODE:.spec.nodeName,STATUS:.status.phase' --sort-by=.spec.nodeName
}

# ---------------------------------------------------------------- 1. before
step "1/6  Cluster and pod placement BEFORE"
kubectl get nodes -o wide
echo
pod_table
echo
distribution

if [[ -z "$NODE" ]]; then
  NODE="$(kubectl -n "$NS" get pods --field-selector=status.phase=Running \
            -o custom-columns=NODE:.spec.nodeName --no-headers \
          | grep -Fx -f <(workers) | sort | uniq -c | sort -rn | awk 'NR==1{print $2}')"
  [[ -n "$NODE" ]] || NODE="$(workers | head -n1)"
fi
if ! workers | grep -Fxq "$NODE"; then
  fail "'$NODE' is not a worker node - refusing to drain it."
  exit 1
fi
ok "Target worker: $NODE"

if ! $ASSUME_YES && [[ -t 0 ]]; then
  read -r -p "Drain $NODE now? [y/N] " answer
  [[ "$answer" =~ ^[Yy]$ ]] || { echo "Aborted."; exit 0; }
fi

# ---------------------------------------------------------------- 2. probe
PROBE_LOG="$(mktemp)"
PROBE_PID=""
start_probe() {
  [[ -n "$PROBE_URL" ]] || { warn "No --probe-url given: skipping availability probe."; return; }
  command -v curl >/dev/null || { warn "curl missing: skipping probe."; return; }
  (
    while true; do
      code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$PROBE_URL" || echo 000)"
      echo "$(date +%s) $code" >> "$PROBE_LOG"
      sleep 1
    done
  ) &
  PROBE_PID=$!
}
stop_probe() { [[ -n "$PROBE_PID" ]] && kill "$PROBE_PID" 2>/dev/null || true; PROBE_PID=""; }

DRAINED=false
cleanup() {
  stop_probe
  if $DRAINED; then
    kubectl uncordon "$NODE" >/dev/null 2>&1 && echo "(cleanup) uncordoned $NODE"
  fi
  rm -f "$PROBE_LOG"
}
trap cleanup EXIT INT TERM

step "2/6  Probing $PROBE_URL every second"
start_probe
sleep 3

# ---------------------------------------------------------------- 3. drain
step "3/6  Draining $NODE (evicts pods; PodDisruptionBudgets keep >=1 replica serving)"
T0=$(date +%s)
DRAINED=true
kubectl drain "$NODE" --ignore-daemonsets --delete-emptydir-data --timeout=240s
T_DRAINED=$(date +%s)
ok "Node drained in $((T_DRAINED - T0))s"

# ---------------------------------------------------------------- 4. verify
step "4/6  Waiting for every Deployment to be Available again"
kubectl -n "$NS" wait --for=condition=Available deployment --all --timeout=300s
T_RECOVERED=$(date +%s)
ok "All deployments Available $((T_RECOVERED - T0))s after the drain started"

left_behind="$(kubectl -n "$NS" get pods --field-selector="spec.nodeName=$NODE" --no-headers 2>/dev/null | wc -l)"
echo
pod_table
echo
distribution
RESCHEDULED=true
if [[ "$left_behind" -eq 0 ]]; then
  ok "No SecureShop pods left on $NODE - all rescheduled onto the remaining worker(s)."
else
  fail "$left_behind SecureShop pod(s) still on $NODE"
  RESCHEDULED=false
fi

# ---------------------------------------------------------------- 5. hold + uncordon
step "5/6  Holding for ${HOLD}s with $NODE out of service"
sleep "$HOLD"
kubectl uncordon "$NODE"
DRAINED=false
ok "$NODE uncordoned and schedulable again (new pods will spread back on the next rollout/scale event)."
sleep 3
stop_probe

# ---------------------------------------------------------------- 6. verdict
step "6/6  Verdict"
if [[ -s "$PROBE_LOG" ]]; then
  total=$(wc -l < "$PROBE_LOG")
  good=$(awk '$2 ~ /^2/' "$PROBE_LOG" | wc -l)
  bad=$((total - good))
  pct=$(awk -v g="$good" -v t="$total" 'BEGIN { printf "%.1f", (t ? 100*g/t : 0) }')
  echo "    Storefront probes : $total"
  echo "    Successful (2xx)  : $good"
  echo "    Failed            : $bad"
  echo "    Availability      : ${pct}%"
fi
echo "    Drain duration    : $((T_DRAINED - T0))s"
echo "    Time to recovery  : $((T_RECOVERED - T0))s"

if $RESCHEDULED; then
  ok "FAILOVER DEMO PASSED"
  exit 0
fi
fail "FAILOVER DEMO FAILED"
exit 1
