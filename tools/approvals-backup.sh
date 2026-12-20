#!/usr/bin/env bash
# Back up every snapshot's approvals.jsonl/.head before testing approvals against the real bundle.
# Usage: bash tools/approvals-backup.sh [bundle]   (default ../examples/example_1). Never overwrites an existing backup.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
bundle="$(cd "${1:-$root/../examples/example_1}" && pwd)"
for snap in "$bundle"/snapshots/v*/; do
  tag="$(basename "$snap")"; dest="$root/.approvals-backup/$tag"
  if [ -e "$dest" ]; then echo "keep existing backup $dest"; continue; fi
  mkdir -p "$dest"
  for f in approvals.jsonl approvals.head; do [ -e "$snap/$f" ] && cp -p "$snap/$f" "$dest/$f"; done
  echo "backed up $tag -> $dest"
done
