#!/usr/bin/env bash
# IaC misconfiguration scan of the whole repository: Terraform, Kubernetes
# manifests and Dockerfiles. Fails on HIGH/CRITICAL findings. Deliberate,
# documented exceptions are marked inline with `#trivy:ignore:<ID>` next to
# the resource and a one-line justification.
set -euo pipefail

mkdir -p reports

trivy config --ignorefile .trivyignore.yaml --format json --output reports/trivy-config.json \
  --skip-dirs node_modules --skip-dirs .terraform .

echo "=== Trivy IaC gate: HIGH,CRITICAL ==="
trivy config --ignorefile .trivyignore.yaml --severity HIGH,CRITICAL --exit-code 1 \
  --skip-dirs node_modules --skip-dirs .terraform \
  --format table --output reports/trivy-config-gate.txt . \
  || { cat reports/trivy-config-gate.txt; echo "IaC misconfigurations found - failing build."; exit 1; }

cat reports/trivy-config-gate.txt
echo "IaC scan passed."
