"""Adds the agent-note hooks to ~/.claude/settings.json, each once:
- agent-note on UserPromptSubmit, Stop, SessionStart and PreCompact, async: Claude doesn't wait
  for it.
- `agent-note claude-name` on UserPromptSubmit, which Claude waits for, since its answer is a
  new session's name: a second or two at a session's first prompts, a few milliseconds after.
- `agent-note ask` on PermissionRequest, which Claude waits for: for AskUserQuestion it waits for
  answers from the phone (up to 12 hours) while Claude's menu stays on the screen, and Claude
  takes whichever answer comes first. Plain agent-note ran there async until 2026-12-04; that
  entry is taken out.

install.sh runs it here, and on another machine through `hc exec --on <m> -i python3 -`.
Before changing the file it leaves a copy next to it (settings.json.bak-<time>).
"""
import json
import os
import shutil
import time

path = os.path.expanduser("~/.claude/settings.json")
os.makedirs(os.path.dirname(path), exist_ok=True)
try:
    with open(path) as f:
        settings = json.load(f)
except FileNotFoundError:
    settings = {}

NOTE = '"$HOME/.local/bin/agent-note"'
WANTED = [(event, "", {"type": "command", "command": NOTE, "timeout": 15, "async": True})
          for event in ("UserPromptSubmit", "Stop", "SessionStart", "PreCompact")]
WANTED.append(("UserPromptSubmit", "claude-name", {"type": "command", "command": NOTE + " claude-name", "timeout": 15}))
WANTED.append(("PermissionRequest", "ask", {"type": "command", "command": NOTE + " ask", "timeout": 43200}))
UNWANTED = [("PermissionRequest", "")]  # replaced by `agent-note ask`


def mode(command):
    """What a hook's command runs agent-note as ("" for plain agent-note), or None when it doesn't
    run agent-note."""
    if "agent-note" not in command:
        return None
    words = command.split("agent-note", 1)[1].replace('"', " ").replace("'", " ").split()
    return words[0] if words else ""


hooks = settings.setdefault("hooks", {})
changed = []
for event, gone in UNWANTED:
    groups = hooks.get(event) or []
    for g in groups:
        keep = [h for h in g.get("hooks", []) if mode(h.get("command") or "") != gone]
        if len(keep) != len(g.get("hooks", [])):
            g["hooks"] = keep
            changed.append(f"{event} (plain) out")
    if groups:
        hooks[event] = [g for g in groups if g.get("hooks")]
for event, want, hook in WANTED:
    groups = hooks.setdefault(event, [])
    if not any(mode(h.get("command") or "") == want for g in groups for h in g.get("hooks", [])):
        groups.append({"hooks": [dict(hook)]})
        changed.append(f"{event} ({want})" if want else event)

if changed:
    if os.path.exists(path):
        shutil.copy2(path, f"{path}.bak-{time.strftime('%Y%m%d-%H%M%S')}")
    with open(path + ".tmp", "w") as f:
        json.dump(settings, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(path + ".tmp", path)
    print("Claude Code: agent-note hooks in ~/.claude/settings.json: " + ", ".join(changed))
