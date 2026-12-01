"""The Antigravity CLI's settings on a server, for install.sh --remote (which runs this there):
shell commands through hc allowed, so a worker reports to its manager with `hc send` without
asking; the home folder trusted; files outside the workspace allowed; and the model this Mac uses
(argv[1], may be empty) while none is chosen there. The rest of
~/.gemini/antigravity-cli/settings.json stays as it is.

It does nothing where agy has never run (no ~/.gemini/antigravity-cli). Before changing the file it
leaves a copy next to it (settings.json.bak-<time>). A running agy shows the change once it starts
again.
"""
import json
import os
import shutil
import sys
import time

cli = os.path.expanduser("~/.gemini/antigravity-cli")
if not os.path.isdir(cli):
    raise SystemExit(0)
path = os.path.join(cli, "settings.json")
home = os.path.expanduser("~")
model = sys.argv[1] if len(sys.argv) > 1 else ""

try:
    with open(path) as f:
        settings = json.load(f)
except FileNotFoundError:
    settings = {}
before = json.dumps(settings, sort_keys=True)

allow = settings.setdefault("permissions", {}).setdefault("allow", [])
if "command(hc)" not in allow:
    allow.append("command(hc)")
trusted = settings.setdefault("trustedWorkspaces", [])
if home not in trusted:
    trusted.append(home)
settings["allowNonWorkspaceAccess"] = True
if model and not settings.get("model"):
    settings["model"] = model

if json.dumps(settings, sort_keys=True) != before:
    mode = os.stat(path).st_mode & 0o777 if os.path.exists(path) else 0o600
    if os.path.exists(path):
        shutil.copy2(path, f"{path}.bak-{time.strftime('%Y%m%d-%H%M%S')}")
    with open(path + ".tmp", "w") as f:
        json.dump(settings, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.chmod(path + ".tmp", mode)
    os.replace(path + ".tmp", path)
    print(f"agy: hc commands allowed, the home folder trusted, files outside the workspace allowed, "
          f"model {settings.get('model') or 'its default'} ({path}).")
