#!/usr/bin/env bash
# Applies pending Prisma migrations to RDS using the image that is about to be
# deployed (so code and schema always ship together). Runs BEFORE the new
# version goes live. Migrations must be backwards compatible (expand/contract)
# because a failed E2E stage rolls the code back but not the schema.
# Usage: run-migrations.sh <image> <schema>
set -euo pipefail

IMAGE="${1:?image required}"
SCHEMA="${2:?schema required}"
umask 077
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

aws secretsmanager get-secret-value \
  --secret-id "${SECURESHOP_SECRET_ID:?}" \
  --query SecretString --output text > "$TMP/platform.json"

DATABASE_URL="$(jq -r --arg s "$SCHEMA" \
  '"postgresql://\(.db_username):\(.db_password)@\(.db_host):\(.db_port)/\(.db_name)?schema=\($s)&sslmode=require"' \
  "$TMP/platform.json")"
export DATABASE_URL

echo "Applying migrations for schema '$SCHEMA' with $IMAGE"
# -e DATABASE_URL (no value) copies it from this environment: it never appears
# in the process list or the log.
docker run --rm -e DATABASE_URL "$IMAGE" node_modules/.bin/prisma migrate deploy
