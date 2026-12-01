"""This Mac's skills on a machine where zhuconv/viberesearch's bootstrap can't run, for
install.sh --remote: one without Node 24 and npm, or with too few threads for the bootstrap's git
clones (a TACC login node allows each user 100). The machine gets what the bootstrap installs (the
skills in this Mac's ~/.agents/.skill-lock.json; debug-live only beside VS Code's DebugMCP
extension, as the bootstrap does) and zenius's skill, laid out as `npx skills` does: one copy in
~/.agents/skills, a link in ~/.claude/skills where this Mac has one, their entries in the lock file;
and diagram-design's profiles.

  python3 copy-skills.py plan <yes|no>   here: the plan, as JSON (yes: the extension is there)
  python3 - apply < copy-skills.py       there, once install.sh has sent the skills' folders and the
                                         plan (~/.cache/herdr-skills-plan.json): the lock entries and
                                         the links; a skill this Mac's lock no longer lists, from a
                                         source it lists, goes (the bootstrap retired it)
"""
import json
import os
import shutil
import sys

HOME = os.path.expanduser("~")
SKILLS = os.path.join(HOME, ".agents/skills")
CLAUDE = os.path.join(HOME, ".claude/skills")
LOCK = os.path.join(HOME, ".agents/.skill-lock.json")
PLAN = os.path.join(HOME, ".cache/herdr-skills-plan.json")
DEBUG_MCP = "microsoft/DebugMCP"  # its debug-live drives VS Code's DebugMCP extension


def plan(debug_mcp):
    with open(LOCK) as f:
        lock = json.load(f)
    every = lock.get("skills", {})
    entries = {name: e for name, e in every.items()
               if os.path.isdir(os.path.join(SKILLS, name)) and (debug_mcp or e.get("source") != DEBUG_MCP)}
    names = sorted(entries)
    if os.path.isdir(os.path.join(SKILLS, "zenius")):
        names.append("zenius")
    return {
        "skills": names,
        "claude": [name for name in names if os.path.lexists(os.path.join(CLAUDE, name))],
        "lock": entries,
        "sources": sorted({e.get("source") for e in every.values()} - {None}),
        "version": lock.get("version", 3),
    }


def apply():
    with open(PLAN) as f:
        p = json.load(f)
    os.remove(PLAN)
    try:
        with open(LOCK) as f:
            lock = json.load(f)
    except FileNotFoundError:
        lock = {"version": p["version"], "skills": {}}
    entries = lock.setdefault("skills", {})
    gone = sorted(name for name, e in entries.items() if e.get("source") in p["sources"] and name not in p["lock"])
    for name in gone:
        shutil.rmtree(os.path.join(SKILLS, name), ignore_errors=True)
        if os.path.islink(os.path.join(CLAUDE, name)):
            os.remove(os.path.join(CLAUDE, name))
        del entries[name]
    entries.update(p["lock"])
    with open(LOCK + ".tmp", "w") as f:
        json.dump(lock, f, indent=2)
    os.replace(LOCK + ".tmp", LOCK)
    os.makedirs(CLAUDE, exist_ok=True)
    kept = []
    for name in p["claude"]:
        d = os.path.join(CLAUDE, name)
        if os.path.islink(d):
            os.remove(d)
        elif os.path.exists(d):
            kept.append(name)
            continue
        os.symlink(f"../../.agents/skills/{name}", d)
    said = f"skills: {len(p['skills'])} copied from this Mac, {len(p['claude'])} of them linked for Claude Code"
    if gone:
        said += f"; gone, as from this Mac: {', '.join(gone)}"
    if kept:
        said += f"; ~/.claude/skills has a folder of its own for {', '.join(kept)}, kept"
    print(said + ".")


if __name__ == "__main__":
    if sys.argv[1:2] == ["plan"]:
        print(json.dumps(plan(sys.argv[2:3] == ["yes"])))
    elif sys.argv[1:2] == ["apply"]:
        apply()
    else:
        sys.exit(__doc__)
