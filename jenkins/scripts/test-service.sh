#!/usr/bin/env bash
# Lint + unit tests (with coverage and JUnit report) inside the pinned Node
# image, running as the Jenkins user so the workspace stays deletable.
# Usage: test-service.sh <service-dir>
set -euo pipefail

SVC_DIR="$(cd "${1:?service dir required}" && pwd)"
mkdir -p "$HOME/.npm-cache"

docker run --rm \
  --user "$(id -u):$(id -g)" \
  -e HOME=/tmp -e CI=true \
  -e npm_config_cache=/npm-cache \
  -v "$HOME/.npm-cache:/npm-cache" \
  -v "$SVC_DIR:$SVC_DIR" -w "$SVC_DIR" \
  "${NODE_IMAGE:?}" \
  sh -c 'npm ci --no-audit --no-fund && npm run lint && npm run test:ci'
