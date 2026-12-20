#!/usr/bin/env bash
# Restore approvals.jsonl/.head from .approvals-backup/ (undo approvals made in the app).
# Usage: bash tools/approvals-reset.sh [bundle]   (default ../examples/example_1)
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
bundle="$(cd "${1:-$root/../examples/example_1}" && pwd)"
[ -d "$root/.approvals-backup" ] || { echo "no backup in $root/.approvals-backup — run tools/approvals-backup.sh first" >&2; exit 1; }
for b in "$root"/.approvals-backup/v*/; do
  tag="$(basename "$b")"
  for f in approvals.jsonl approvals.head; do [ -e "$b/$f" ] && cp -p "$b/$f" "$bundle/snapshots/$tag/$f"; done
  echo "restored $tag"
done
