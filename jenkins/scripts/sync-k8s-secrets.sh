#!/usr/bin/env bash
# Pulls the platform secret from AWS Secrets Manager (Jenkins assumes the
# least-privilege runtime role) and (re)creates the Kubernetes Secret the
# services reference. Values only ever exist in a 0600 temp file that is
# deleted on exit - never on a command line, never in the build log.
set -euo pipefail

NS="${SECURESHOP_NAMESPACE:-secureshop}"
umask 077
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

aws secretsmanager get-secret-value \
  --secret-id "${SECURESHOP_SECRET_ID:?}" \
  --query SecretString --output text > "$TMP/platform.json"

jq -r '
  def db($schema): "postgresql://\(.db_username):\(.db_password)@\(.db_host):\(.db_port)/\(.db_name)?schema=\($schema)&sslmode=require";
  "JWT_SECRET=\(.jwt_secret)",
  "INTERNAL_TOKEN=\(.internal_token)",
  "REDIS_PASSWORD=\(.redis_password)",
  "DATABASE_URL_AUTH=\(db("auth"))",
  "DATABASE_URL_CATALOG=\(db("catalog"))",
  "DATABASE_URL_ORDERS=\(db("orders"))"
' "$TMP/platform.json" > "$TMP/app.env"

kubectl -n "$NS" create secret generic secureshop-app \
  --from-env-file="$TMP/app.env" \
  --dry-run=client -o yaml \
  | kubectl -n "$NS" apply -f - >/dev/null

echo "secret/secureshop-app synced from Secrets Manager (${SECURESHOP_SECRET_ID})"
