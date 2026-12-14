#!/usr/bin/env bash
# Trivy image scan.
#   - full JSON report (all severities) archived as a build artifact
#   - gate: fail on any HIGH/CRITICAL vulnerability that has a fix available
# Accepted risks go in <service>/.trivyignore with a justification comment.
# Usage: trivy-image.sh <image> <service-dir>
set -euo pipefail

IMAGE="${1:?image required}"
SVC_DIR="$(cd "${2:?service dir required}" && pwd)"
cd "$SVC_DIR"
mkdir -p reports

trivy image --scanners vuln --format json --output reports/trivy-image.json "$IMAGE"

echo "=== Trivy gate: HIGH,CRITICAL (fixable) ==="
trivy image --scanners vuln \
  --severity HIGH,CRITICAL --ignore-unfixed \
  --exit-code 1 \
  --format table --output reports/trivy-gate.txt \
  "$IMAGE" || { cat reports/trivy-gate.txt; echo "Trivy found fixable HIGH/CRITICAL vulnerabilities - failing build."; exit 1; }

cat reports/trivy-gate.txt
echo "Trivy gate passed."
