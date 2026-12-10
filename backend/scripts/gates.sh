#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

run_step() {
  local name=$1 status
  shift

  if "$@"; then
    printf 'PASS %s\n' "$name"
  else
    status=$?
    printf 'FAIL %s (exit %s)\n' "$name" "$status" >&2
    return "$status"
  fi
}

run_step lint npm run lint
run_step typecheck npm run typecheck
run_step test:unit npm run test:unit
run_step test:integration npm run test:integration
run_step build npm run build
run_step check-no-skips node scripts/check-no-skips.mjs

if [[ ${DOCKER_IMAGE_TEST:-0} == 1 ]]; then
  run_step DEP-001 bash scripts/test-image.sh
fi
