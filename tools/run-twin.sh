#!/usr/bin/env bash
# Reset, build and run the twin on any survey data folder in the synth-facility format.
#
# Usage: bash tools/run-twin.sh <data folder> [--name NAME] [--snapshot vNNN] [--aggregate] [--rebuild-app] [--no-run]
#   <data folder>    path to the data, relative to where you run this (or absolute), e.g. ../examples/example_2
#   --name NAME      facility name shown in the app (default: the data folder's name; "B12" for examples/example_1)
#   --snapshot vNNN  snapshot to open first (default: the latest)
#   --aggregate      open in the Aggregate view (all surveys up to the snapshot combined)
#   --rebuild-app    rebuild the Electron app even if it looks up to date
#   --no-run         reset and build only, don't start the app
#
# Each run deletes and rebuilds b12-twin/out/<folder name>/ (prep + .bim files), so nothing from an
# earlier build is left behind. The data folder is never modified by the build. Approvals made in the
# app are appended to <data folder>/snapshots/<v>/approvals.jsonl; this script does not reset those
# (use tools/approvals-backup.sh / approvals-reset.sh for that).
set -euo pipefail

usage() { awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; exit "${1:-0}"; }

data="" name="" snapshot="" view="" rebuild=0 run=1
while (($#)); do
  case "$1" in
    -h|--help) usage 0 ;;
    --name) [[ $# -ge 2 ]] || usage 2; name="$2"; shift 2 ;;
    --snapshot) [[ $# -ge 2 && "$2" =~ ^v[0-9]+$ ]] || { echo "--snapshot needs a tag like v002" >&2; exit 2; }; snapshot="$2"; shift 2 ;;
    --aggregate) view=aggregate; shift ;;
    --rebuild-app) rebuild=1; shift ;;
    --no-run) run=0; shift ;;
    -*) echo "unknown option: $1" >&2; usage 2 ;;
    *) [[ -z "$data" ]] || { echo "only one data folder, got '$data' and '$1'" >&2; exit 2; }; data="$1"; shift ;;
  esac
done
[[ -n "$data" ]] || usage 2

# Resolve the data folder against the caller's directory before moving into the app folder.
[[ -d "$data" ]] || { echo "data folder not found: $data" >&2; exit 1; }
data="$(cd "$data" && pwd)"
for f in dataset.json snapshots; do
  [[ -e "$data/$f" ]] || { echo "$data does not look like a survey bundle ($f missing)" >&2; exit 1; }
done

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
[[ -d node_modules ]] || { echo "node_modules missing: run 'npm install' in $root first (see README)" >&2; exit 1; }
python3 -c "import numpy" 2>/dev/null || { echo "python3 with numpy is required" >&2; exit 1; }

slug="$(printf '%s' "$(basename "$data")" | tr -c 'A-Za-z0-9._-' '_')"
[[ -n "$slug" && "$slug" != "." && "$slug" != ".." ]] || { echo "can't derive an output name from $data" >&2; exit 1; }
out="$root/out/$slug"

echo "== reset: $out"
rm -rf -- "$out"

echo "== build twin from $data"
args=(--bundle "$data" --out "$out")
[[ -n "$name" ]] && args+=(--name "$name")
node tools/twin-build.mjs "${args[@]}"

stale=0
if [[ ! -f lib/backend/main.js || ! -f dist/index.html ]]; then
  stale=1
elif [[ -n "$(find src index.html vite.config.mts tsconfig.json tsconfig.backend.json package.json -newer dist/index.html -print -quit)" ]] \
  || [[ -n "$(find src -newer lib/backend/main.js -print -quit)" ]]; then
  stale=1
fi
if ((rebuild || stale)); then
  echo "== build app"
  npm run build
else
  echo "== app build is up to date"
fi

if ((run)); then
  echo "== run: $(ls "$out/imodels"/B12_v[0-9]*[0-9].bim | wc -l) snapshot(s)${snapshot:+, opening $snapshot}${view:+ ($view view)}"
  export B12_BUNDLE_DIR="$data" B12_IMODELS_DIR="$out/imodels"
  [[ -n "$snapshot" ]] && export B12_SNAPSHOT="$snapshot"
  [[ -n "$view" ]] && export B12_VIEW="$view"
  exec npm run electron
fi
echo "== built into $out (not started: --no-run)"
