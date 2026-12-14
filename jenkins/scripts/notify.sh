#!/usr/bin/env bash
# Slack notification with result + dashboard links. Silent no-op when Slack
# is not configured (credential value "none") or when the build skipped
# everything because the service did not change.
# Usage: notify.sh <SUCCESS|FAILURE|UNSTABLE|ABORTED>
set -euo pipefail

RESULT="${1:-UNKNOWN}"
if [[ "${SVC_CHANGED:-true}" != "true" ]]; then
  exit 0
fi

case "$RESULT" in
  SUCCESS) icon=":white_check_mark:" ;;
  FAILURE) icon=":x:" ;;
  *)       icon=":warning:" ;;
esac

rollback_note=""
[[ "${ROLLED_BACK:-}" == "true" ]] && rollback_note=" - automatically rolled back"

links="<${BUILD_URL:-}|Build log>"
links+=" | <${TOOLING_URL:-}/grafana/d/secureshop-services|Grafana>"
[[ -n "${SERVICE:-}" ]] && links+=" | <${TOOLING_URL:-}/sonarqube/dashboard?id=secureshop-${SERVICE}|SonarQube>"
links+=" | <${CLUSTER_INGRESS_URL:-}|Storefront>"

text="${icon} *${JOB_NAME:-job}* #${BUILD_NUMBER:-?} *${RESULT}*${rollback_note} (${GIT_SHA:-${GIT_COMMIT:-}})"$'\n'"${links}"
echo "$text"

if [[ -z "${SLACK_WEBHOOK_URL:-}" || "${SLACK_WEBHOOK_URL}" == "none" ]]; then
  echo "(Slack not configured - notification logged only)"
  exit 0
fi

payload="$(jq -n --arg text "$text" '{text: $text}')"
curl -fsS --max-time 10 -X POST -H 'Content-Type: application/json' \
  --data "$payload" "$SLACK_WEBHOOK_URL" >/dev/null \
  || echo "Slack notification failed (ignored)"
