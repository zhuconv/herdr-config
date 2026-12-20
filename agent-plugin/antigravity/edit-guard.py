#!/usr/bin/env python3
"""PreToolUse guard for Antigravity (agy): gives it Claude Code's str_replace safety.

Installed in ~/.gemini/config/hooks.json as `herdr-edit-guard` (~/.local/bin/agy-edit-guard):
1. `edit_file` (and IDE `replace_file_content` / `multi_replace_file_content`): `Target` must
   match uniquely (once) in the file; multiple matches are denied instead of silently replacing
   every occurrence.
2. `write_file` (and IDE `write_to_file`): overwriting an existing non-empty file outside scratch
   space is denied (use `edit_file` instead; `Append=true` and populating a 0-byte placeholder
   file stay allowed).

Scratch space is exempt for `write_file`: files inside the temp folders (/tmp, /var/tmp, $TMPDIR),
agy's own brain folder (a conversation's artifacts and scratch/), or ~/.cache/workers (the
hc-workers reports) may be overwritten freely.

`run_command` is intentionally not gated here: shell commands are left to agy's own sandbox,
permissions, and Auto mode.

Antigravity's PreToolUse hooks are fail-closed on script errors, so any unexpected internal
exception falls back to `{"decision": "allow"}`.
"""
from __future__ import annotations

import json
import os
import re
import sys


def _resolve_path(raw: str | None, cwd: str | None) -> str | None:
    if not raw or not isinstance(raw, str):
        return None
    expanded = os.path.expanduser(raw.strip())
    if not os.path.isabs(expanded):
        base = cwd if cwd and os.path.isabs(cwd) else os.getcwd()
        expanded = os.path.join(base, expanded)
    return expanded


# ---------------------------------------------------------------- scratch space


def scratch_roots() -> list[tuple[str, int]]:
    """(folder, depth): a path counts as scratch when it lies at least `depth` levels inside the
    folder. agy's brain needs 2 (brain/<conversation>/<file>), so nothing overwrites a whole
    conversation's folder or the brain root itself."""
    home = os.path.expanduser("~")
    roots = [
        ("/tmp", 1),
        ("/var/tmp", 1),
        (os.environ.get("TMPDIR") or "", 1),
        (os.path.join(home, ".gemini", "antigravity-cli", "brain"), 2),
        (os.path.join(home, ".cache", "workers"), 1),
    ]
    out: list[tuple[str, int]] = []
    for root, depth in roots:
        if root:
            real = os.path.realpath(root)
            if real != "/" and (real, depth) not in out:
                out.append((real, depth))
    return out


_GLOB = re.compile(r"[*?\[]")


def in_scratch(path: str | None) -> bool:
    if not path or not os.path.isabs(path):
        return False
    real = os.path.realpath(path)
    for root, depth in scratch_roots():
        rel = os.path.relpath(real, root)
        if rel == "." or rel == ".." or rel.startswith("../"):
            continue
        parts = rel.split("/")
        if any(_GLOB.search(p) for p in parts[:-1]):
            continue
        last = parts[-1]
        if _GLOB.search(last) and len(re.sub(r"[*?\[\].!]", "", last)) < 2:
            continue
        if len(parts) >= depth:
            return True
    return False


# ---------------------------------------------------------------- edit_file / write_file


def check_edit_file(args: dict, cwd: str | None) -> dict:
    path = _resolve_path(args.get("Path") or args.get("TargetFile"), cwd)
    if not path or not os.path.isfile(path):
        return {"decision": "allow"}

    try:
        with open(path, encoding="utf-8") as f:
            content = f.read()
    except (OSError, UnicodeDecodeError):
        return {"decision": "allow"}

    # CLI `edit_file` uses `Target` or `Edits`; IDE `replace_file_content` /
    # `multi_replace_file_content` uses `TargetContent` or `ReplacementChunks`.
    targets: list[tuple[str, bool]] = []
    if "Target" in args and isinstance(args.get("Target"), str):
        targets.append((args["Target"], False))
    for edit in args.get("Edits") or []:
        if isinstance(edit, dict) and isinstance(edit.get("Target"), str):
            targets.append((edit["Target"], False))
    if "TargetContent" in args and isinstance(args.get("TargetContent"), str):
        targets.append((args["TargetContent"], bool(args.get("AllowMultiple"))))
    for chunk in args.get("ReplacementChunks") or []:
        if isinstance(chunk, dict) and isinstance(chunk.get("TargetContent"), str):
            targets.append((chunk["TargetContent"], bool(chunk.get("AllowMultiple"))))

    for target, allow_multiple in targets:
        if target == "":
            return {
                "decision": "deny",
                "reason": f"Empty Target in edit of {path}. Supply the exact lines to replace.",
            }
        count = content.count(target)
        if count == 0:
            return {
                "decision": "deny",
                "reason": (
                    f"Target was not found in {path}. Read the file again and match its exact "
                    "text and whitespace."
                ),
            }
        if count > 1 and not allow_multiple:
            return {
                "decision": "deny",
                "reason": (
                    f"Target matched {count} times in {path} (agy's edit_file would silently "
                    "replace all of them). Include more surrounding lines so Target matches "
                    "uniquely once."
                ),
            }
    return {"decision": "allow"}


def check_write_file(args: dict, cwd: str | None) -> dict:
    if args.get("Append") is True:
        return {"decision": "allow"}
    path = _resolve_path(args.get("Path") or args.get("TargetFile"), cwd)
    if not path or not os.path.exists(path) or in_scratch(path):
        return {"decision": "allow"}
    try:
        if os.path.isfile(path) and os.path.getsize(path) == 0:
            return {"decision": "allow"}
    except OSError:
        pass
    return {
        "decision": "deny",
        "reason": (
            f"Refusing full-file overwrite of existing file {path}. Read the file and use "
            "edit_file with a unique Target instead."
        ),
    }


def evaluate(event: dict) -> dict:
    call = event.get("toolCall") or {}
    name = str(call.get("name") or "")
    args = call.get("args") if isinstance(call.get("args"), dict) else {}
    cwd = event.get("cwd") if isinstance(event.get("cwd"), str) else None

    if name in ("edit_file", "replace_file_content", "multi_replace_file_content"):
        return check_edit_file(args, cwd)
    if name in ("write_file", "write_to_file"):
        return check_write_file(args, cwd)
    return {"decision": "allow"}


def main() -> None:
    try:
        raw = sys.stdin.read()
        event = json.loads(raw) if raw.strip() else {}
        verdict = evaluate(event) if isinstance(event, dict) else {"decision": "allow"}
    except Exception:
        verdict = {"decision": "allow"}
    sys.stdout.write(json.dumps(verdict, ensure_ascii=False) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
