#!/usr/bin/env bash
# SonarQube analysis with the pinned scanner image. Must run inside
# withSonarQubeEnv (provides SONAR_HOST_URL / SONAR_AUTH_TOKEN); the scanner's
# output is what waitForQualityGate uses to find the analysis task.
# The whole repository is mounted at its real path so the scanner sees .git
# (for "new code" detection) and the lcov paths written by Jest match.
# Usage: sonar-scan.sh <service-dir> <version>
set -euo pipefail

SVC_DIR="$(cd "${1:?service dir required}" && pwd)"
VERSION="${2:-dev}"
REPO_ROOT="$(git -C "$SVC_DIR" rev-parse --show-toplevel)"
mkdir -p "$HOME/.sonar-cache"

docker run --rm --network host \
  --user "$(id -u):$(id -g)" \
  -e HOME=/tmp \
  -e SONAR_HOST_URL="${SONAR_HOST_URL:?run inside withSonarQubeEnv}" \
  -e SONAR_TOKEN="${SONAR_AUTH_TOKEN:?run inside withSonarQubeEnv}" \
  -e SONAR_USER_HOME=/sonar-cache \
  -v "$HOME/.sonar-cache:/sonar-cache" \
  -v "$REPO_ROOT:$REPO_ROOT" -w "$SVC_DIR" \
  "${SONAR_SCANNER_IMAGE:?}" \
  -Dsonar.projectBaseDir="$SVC_DIR" \
  -Dsonar.working.directory="$SVC_DIR/.scannerwork" \
  -Dsonar.projectVersion="$VERSION"
