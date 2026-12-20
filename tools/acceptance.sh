#!/usr/bin/env bash
# Runs the build brief §6 acceptance checks and prints a PASS/FAIL table.
# Usage: bash tools/acceptance.sh [bundle]   (default ../examples/example_1). Does NOT write approvals to the real bundle
# (the e2e approval runs on a temp copy); see README "Approval round-trip on the real bundle".
set -uo pipefail
cd "$(dirname "$0")/.."
bundle="${1:-../examples/example_1}"
log=.cache/acceptance; mkdir -p "$log"
declare -a rows
run() { # name, command...
  local name="$1"; shift
  if "$@" >"$log/$name.log" 2>&1; then rows+=("PASS  $name"); else rows+=("FAIL  $name  (see $log/$name.log)"); fi
}
run 1-prep-and-build-imodels npm run twin:build -- --bundle "$bundle"
run 2-python-prep-tests      npm run test:py
run 3-unit-and-imodel-tests  npx vitest run
run 4-honesty-grep           bash tools/check-honesty.sh
run 5-app-build              npm run build
if unshare -rn true 2>/dev/null; then
  run 6-e2e-no-network unshare -rn sh -c 'ip link set lo up && node --test --test-concurrency=1 tests/e2e/*.e2e.mjs'
else
  run 6-e2e-offline-guard node --test --test-concurrency=1 tests/e2e/*.e2e.mjs
fi
run 7-approval-chains sh -c "python3 tools/verify_approvals.py '$bundle/snapshots/v001' && python3 tools/verify_approvals.py '$bundle/snapshots/v002'"
printf '\nAcceptance (%s)\n' "$(date -u +%FT%TZ)"
printf '%s\n' "${rows[@]}"
! printf '%s\n' "${rows[@]}" | grep -q '^FAIL'
