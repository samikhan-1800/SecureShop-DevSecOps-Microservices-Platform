#!/usr/bin/env bash
# DB migration dry-run against a THROWAWAY Postgres container:
#   1. apply every migration from scratch (proves they run cleanly), then
#   2. diff the migrated database against schema.prisma (proves no one changed
#      the schema without generating a migration).
# Nothing touches RDS here. Usage: migration-check.sh <service-dir> <schema>
set -euo pipefail

SVC_DIR="$(cd "${1:?service dir required}" && pwd)"
SCHEMA="${2:?schema required}"
NAME="migcheck-$(basename "$SVC_DIR")-${BUILD_NUMBER:-0}-$$"

cleanup() {
  docker rm -f "$NAME-db" >/dev/null 2>&1 || true
  docker network rm "$NAME-net" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$NAME-net" >/dev/null
docker run -d --name "$NAME-db" --network "$NAME-net" \
  -e POSTGRES_PASSWORD=ci -e POSTGRES_DB=ci "${POSTGRES_IMAGE:?}" >/dev/null

echo "Waiting for throwaway Postgres..."
for _ in $(seq 1 45); do
  # -h 127.0.0.1: only succeeds once the real server (not the init one) listens on TCP
  if docker exec "$NAME-db" pg_isready -h 127.0.0.1 -U postgres -d ci >/dev/null 2>&1; then
    break
  fi
  sleep 2
done
docker exec "$NAME-db" createdb -h 127.0.0.1 -U postgres shadow

docker run --rm --network "$NAME-net" \
  --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e DATABASE_URL="postgresql://postgres:ci@$NAME-db:5432/ci?schema=$SCHEMA" \
  -e SHADOW_URL="postgresql://postgres:ci@$NAME-db:5432/shadow?schema=$SCHEMA" \
  -v "$SVC_DIR:$SVC_DIR" -w "$SVC_DIR" \
  "${NODE_IMAGE:?}" sh -ec '
    echo "--> prisma migrate deploy (fresh database)"
    npx prisma migrate deploy
    echo "--> drift check: migrations vs schema.prisma"
    npx prisma migrate diff \
      --from-migrations prisma/migrations \
      --to-schema-datamodel prisma/schema.prisma \
      --shadow-database-url "$SHADOW_URL" \
      --exit-code
    echo "Migrations are complete and consistent with schema.prisma."
  '
