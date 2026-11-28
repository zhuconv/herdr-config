"""Adds herdr-edit-guard (~/.local/bin/agy-edit-guard) to Antigravity's ~/.gemini/config/hooks.json.

Enforces Claude Code's str_replace safety semantics on PreToolUse:
1. `edit_file` Target must match uniquely once (blocks silent replace-all);
2. `write_file` may not overwrite an existing non-empty file;
3. `run_command` scripts/redirections that write files trigger `force_ask` for user confirmation.

install.sh runs it here, and on another machine through `hc exec --on <m> -i -- python3 -`.
Does nothing where agy has never run (no ~/.gemini/antigravity-cli), and nothing twice. Before
changing hooks.json it leaves a copy next to it (hooks.json.bak-<time>).
"""
from __future__ import annotations

import json
import os
import shutil
import time

home = os.path.expanduser("~/.gemini")
cli = os.path.join(home, "antigravity-cli")
if not os.path.isdir(cli):
    raise SystemExit(0)

MATCHER = "edit_file|write_file|replace_file_content|multi_replace_file_content|write_to_file|run_command"
SPEC = {
    "PreToolUse": [
        {
            "matcher": MATCHER,
            "hooks": [
                {
                    "type": "command",
                    "command": "~/.local/bin/agy-edit-guard",
                    "timeout": 10,
                }
            ],
        }
    ]
}

hooks_path = os.path.join(home, "config", "hooks.json")
try:
    with open(hooks_path, encoding="utf-8") as f:
        raw = f.read().strip()
        hooks = json.loads(raw) if raw else {}
except FileNotFoundError:
    hooks = {}

if hooks.get("herdr-edit-guard") != SPEC:
    if os.path.exists(hooks_path):
        shutil.copy2(hooks_path, f"{hooks_path}.bak-{time.strftime('%Y%m%d-%H%M%S')}")
    os.makedirs(os.path.dirname(hooks_path), exist_ok=True)
    hooks["herdr-edit-guard"] = SPEC
    tmp = hooks_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(hooks, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.chmod(tmp, 0o644)
    os.replace(tmp, hooks_path)
    print(f"agy: edit-guard PreToolUse hook configured in {hooks_path}.")
