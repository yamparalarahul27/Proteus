#!/usr/bin/env bash
set -euo pipefail
umask 077

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

test_dir=$(mktemp -d)
name="ltl-dep-001-$(basename -- "$test_dir" | tr '[:upper:]' '[:lower:]')"
image="$name:local"
postgres="$name-postgres"
backend="$name-backend"

cleanup() {
  docker rm -fv "$backend" "$postgres" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
  docker image rm "$image" >/dev/null 2>&1 || true
  rm -rf -- "$test_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

fail() {
  printf 'FAIL DEP-001 %s\n' "$1" >&2
  exit 1
}

wait_for() {
  local attempt
  for ((attempt = 0; attempt < 90; attempt++)); do
    if "$@" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

backend_is_healthy() {
  [[ $(docker inspect --format '{{.State.Health.Status}}' "$backend") == healthy ]]
}

docker build --tag "$image" .

postgres_password=$(openssl rand -hex 32)
admin_token=$(openssl rand -hex 32)
printf 'POSTGRES_USER=ltl\nPOSTGRES_DB=ltl\nPOSTGRES_PASSWORD=%s\n' \
  "$postgres_password" > "$test_dir/postgres.env"
cat > "$test_dir/backend.env" <<EOF
DATABASE_URL=postgres://ltl:${postgres_password}@postgres:5432/ltl
ADMIN_TOKEN=${admin_token}
AUTO_MODE_ENABLED=false
COINGECKO_API_KEY=dep-001-placeholder
COINGECKO_BASE_URL=http://127.0.0.1:1/api/v3
JUPITER_BASE_URL=http://127.0.0.1:1/swap/v2
SOLANA_RPC_URL=http://127.0.0.1:1
EOF

docker network create --internal "$name" >/dev/null
docker run -d --name "$postgres" --network "$name" --network-alias postgres \
  --env-file "$test_dir/postgres.env" postgres:16 >/dev/null
wait_for docker exec "$postgres" pg_isready -h 127.0.0.1 -U ltl -d ltl \
  || fail 'Postgres did not become ready'

docker run -d --name "$backend" --network "$name" --env-file "$test_dir/backend.env" "$image" >/dev/null
wait_for docker exec "$backend" node -e '
  fetch("http://127.0.0.1:8080/api/health", { signal: AbortSignal.timeout(2000) })
    .then(({status}) => { if (status !== 200) process.exitCode = 1; })
    .catch(() => { process.exitCode = 1; });
' || fail '/api/health did not return HTTP 200'

for migration in migrations/*.sql; do
  [[ -f "$migration" ]] || fail 'no migration files found'
  printf '%s\n' "${migration##*/}"
done | LC_ALL=C sort > "$test_dir/expected"

docker exec "$postgres" psql -X -U ltl -d ltl -v ON_ERROR_STOP=1 -At \
  -c 'SELECT name FROM schema_migrations' | LC_ALL=C sort > "$test_dir/applied"
diff -u "$test_dir/expected" "$test_dir/applied" \
  || fail 'schema_migrations does not match migrations/*.sql'

wait_for backend_is_healthy || fail 'Docker did not report the backend image as healthy'

printf 'PASS DEP-001 /api/health returned HTTP 200, every SQL migration is recorded, and Docker reported healthy\n'
