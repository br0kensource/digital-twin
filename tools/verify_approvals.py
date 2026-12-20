#!/usr/bin/env python3
"""Recompute the approval hash chain of one snapshot folder.

Usage: python3 tools/verify_approvals.py <bundle>/snapshots/<v>
Exit 0 and print "OK <n> entries head=<hex>" when every line is canonical
(json.dumps(sort_keys=True, separators=(",", ":")) + "\\n"), each prev_entry_sha256 equals the
SHA-256 of the previous line and approvals.head matches the last line; exit 1 otherwise.
"""
import hashlib
import json
import sys
from pathlib import Path


def main(d):
    d = Path(d)
    data = (d / "approvals.jsonl").read_bytes() if (d / "approvals.jsonl").exists() else b""
    head = (d / "approvals.head").read_text().strip() if (d / "approvals.head").exists() else ""
    lines = [l for l in data.splitlines(keepends=True) if l.strip()]
    prev = ""
    for i, raw in enumerate(lines):
        entry = json.loads(raw)
        canon = (json.dumps(entry, sort_keys=True, separators=(",", ":")) + "\n").encode()
        if raw != canon:
            print(f"FAIL line {i + 1} is not canonical"); return 1
        if entry.get("prev_entry_sha256") != prev:
            print(f"FAIL line {i + 1} prev_entry_sha256 mismatch"); return 1
        prev = hashlib.sha256(raw).hexdigest()
    if (head or lines) and head != prev:
        print(f"FAIL head {head or '<blank>'} != last line {prev or '<none>'}"); return 1
    print(f"OK {len(lines)} entries head={prev or '<blank>'}")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__); sys.exit(2)
    sys.exit(main(sys.argv[1]))
