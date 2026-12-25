"""Allow and ask rules in the Antigravity CLI's (agy's) ~/.gemini/antigravity-cli/settings.json, so
the routine calls our skills make don't stop for approval. install.sh runs it here, and on another
machine through `hc exec --on <m> -i -- python3 -`.

- Allowed: `hc` (hc-workers, hc-find), `hcme` and `cat`. `hc` and `hcme` also as
  `~/.local/bin/…` and with the full path where they live there: a rule matches the command's
  first word literally, so `command(hc)` misses `/home/<user>/.local/bin/hc send …`, which agy's
  auto mode then sends to its reviewer, and that reviewer asks before a message to another
  session. Yours: the `artifact-site` and `artifact-md` commands and every artifact-site MCP tool.
  The helper scripts of hc-find and diagram-design that this machine has, as `python3 ~/…` and
  with the full path, since agents type either. `git` and `gh`.
- Allowed by a rule of its own (`hc_cat`): `hc … "$(cat <file>)"`, how a worker sends its report.
  A `$(…)` anywhere in a command turns the rules above off for the whole line, whatever runs in
  it (antigravity.google/docs/permissions), so `command(hc)` misses it and the reviewer asks. A
  `regex:` rule is matched against the whole line instead. This one takes hc, plain words and one
  `cat` of one path; a second command, a pipe or anything else inside the `$(…)` still asks.
- Asking each time: whatever deletes a work on Yours or opens or closes access to one
  (`artifact-site visibility|share|revoke-share`, the matching MCP tools), and signing in or out.
  For git and gh, what can't be taken back: a force push, `git reset --hard`, `git clean`,
  deleting a repository or a release, changing a repository's settings, merging a pull request.
  A rule matches the command's first words, so `git push origin main --force` isn't caught.
  In agy an ask rule beats an allow rule.

Rules are only added; your own stay. Nothing happens where agy has never run (no
~/.gemini/antigravity-cli). Before changing the file it leaves a copy next to it
(settings.json.bak-<time>). An agy that is already running keeps the rules it started with.

To check a rule, try it with `agy -p "Run exactly: …" --mode accept-edits --settings <file>`, where
only a rule lets a command run. In auto mode the reviewer lets harmless ones through too, so a
command that ran there says nothing about its rule.
"""
import json
import os
import re
import shutil
import time

HOME = os.path.expanduser("~")
CLI = os.path.join(HOME, ".gemini", "antigravity-cli")

ALLOW = [
    "command(hc)",
    "command(hcme)",
    "command(cat)",
    "command(artifact-site)",
    "command(artifact-md)",
    "mcp(artifact-site/*)",
    "command(git)",
    "command(gh)",
]
ASK = [
    "command(artifact-site visibility)",
    "command(artifact-site share)",
    "command(artifact-site revoke-share)",
    "command(artifact-site login)",
    "command(artifact-site logout)",
    "mcp(artifact-site/artifact_site_delete)",
    "mcp(artifact-site/artifact_site_set_visibility)",
    "mcp(artifact-site/artifact_site_share)",
    "mcp(artifact-site/artifact_site_revoke_share)",
    "mcp(artifact-site/artifact_site_collections_access)",
    "mcp(artifact-site/artifact_site_collections_delete)",
    "mcp(artifact-site/artifact_site_records_delete)",
    "command(git push --force)",
    "command(git push -f)",
    "command(git reset --hard)",
    "command(git clean)",
    "command(gh repo delete)",
    "command(gh repo edit)",
    "command(gh release delete)",
    "command(gh pr merge)",
]
# Commands in ~/.local/bin that agents also type by path; allowed that way too where they exist.
BIN = ["hc", "hcme"]
# Skill helper scripts (under ~/.agents/skills) that run without asking where they exist.
SCRIPTS = [
    "hc-find/find.py",
    "diagram-design/scripts/self_check.py",
    "diagram-design/scripts/verify_geometry.py",
    "diagram-design/scripts/export_png.py",
    "diagram-design/scripts/export_svg.py",
    "diagram-design/scripts/export_pdf.py",
    "diagram-design/scripts/drawio_extract.py",
    "diagram-design/scripts/excalidraw_extract.py",
    "diagram-design/scripts/mermaid_extract.py",
    "diagram-design/scripts/plantuml_extract.py",
]
# A word holding nothing the shell would act on.
WORD = r"[\w./~+@%=,:-]+"


def hc_cat() -> str:
    full = re.escape(os.path.join(HOME, ".local", "bin")) + "/"
    return (
        rf"command(regex:(~/\.local/bin/|{full})?hc( {WORD})* "
        rf'"\$\(cat ("{WORD}"|{WORD})\)"( {WORD})*( 2>&1)?)'
    )


def wanted() -> tuple[list[str], list[str]]:
    allow = [*ALLOW, hc_cat()]
    for name in BIN:
        full = os.path.join(HOME, ".local", "bin", name)
        if os.path.exists(full):
            allow.append(f"command(~/.local/bin/{name})")
            allow.append(f"command({full})")
    for rel in SCRIPTS:
        full = os.path.join(HOME, ".agents", "skills", rel)
        if os.path.isfile(full):
            allow.append(f"command(python3 ~/.agents/skills/{rel})")
            allow.append(f"command(python3 {full})")
    return allow, list(ASK)


def main() -> None:
    if not os.path.isdir(CLI):
        return
    path = os.path.join(CLI, "settings.json")
    try:
        with open(path, encoding="utf-8-sig") as f:
            raw = f.read().strip()
            settings = json.loads(raw) if raw else {}
    except FileNotFoundError:
        settings = {}
    perms = settings.setdefault("permissions", {})
    added = []
    allow, ask = wanted()
    for key, rules in (("allow", allow), ("ask", ask)):
        have = perms.setdefault(key, [])
        for rule in rules:
            if rule not in have:
                have.append(rule)
                added.append(rule)
    if not added:
        return
    mode = os.stat(path).st_mode & 0o777 if os.path.exists(path) else 0o600
    if os.path.exists(path):
        shutil.copy2(path, f"{path}.bak-{time.strftime('%Y%m%d-%H%M%S')}")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(settings, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.chmod(path + ".tmp", mode)
    os.replace(path + ".tmp", path)
    print(f"agy: {len(added)} allow/ask rules added for hc, Yours, skill scripts, git and gh ({path}).")


if __name__ == "__main__":
    main()
