#!/usr/bin/env bash
# Playwright E2E suite (e2e/) against the LIVE ingress URL, using the official
# Playwright image whose version matches e2e/package.json.
# Usage: e2e.sh <base-url>
set -euo pipefail

BASE_URL="${1:?base url required}"
REPO_ROOT="$(git rev-parse --show-toplevel)"
E2E_DIR="$REPO_ROOT/e2e"
mkdir -p "$HOME/.npm-cache"

echo "Waiting for $BASE_URL/api/health ..."
for _ in $(seq 1 30); do
  if curl -fsS --max-time 5 "$BASE_URL/api/health" >/dev/null 2>&1; then break; fi
  sleep 4
done

docker run --rm --ipc=host \
  --user "$(id -u):$(id -g)" \
  -e HOME=/tmp -e CI=true -e BASE_URL="$BASE_URL" -e ADMIN_URL="${ADMIN_URL:-}" \
  -e npm_config_cache=/npm-cache \
  -v "$HOME/.npm-cache:/npm-cache" \
  -v "$E2E_DIR:$E2E_DIR" -w "$E2E_DIR" \
  "${PLAYWRIGHT_IMAGE:?}" \
  sh -c 'npm ci --no-audit --no-fund && npx playwright test'
