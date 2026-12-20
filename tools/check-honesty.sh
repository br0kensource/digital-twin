#!/usr/bin/env bash
# Brief rule 2 / acceptance check 7: generator ground truth must never be read by the app, builder or prep.
# Only tests may mention it. Exit 0 when nothing outside tests matches.
set -uo pipefail
cd "$(dirname "$0")/.."
hits=$(grep -rnE "dose_true|ground_truth" prep/prep_bundle.py tools src schemas --exclude=check-honesty.sh || true)
if [ -n "$hits" ]; then echo "FAIL: ground-truth references outside tests:"; echo "$hits"; exit 1; fi
echo "OK: no dose_true / ground_truth references in prep/prep_bundle.py, tools/, src/, schemas/"
