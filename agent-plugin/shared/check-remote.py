"""install.sh --remote's last step: a machine against this Mac.

  python3 check-remote.py state [path ...]
      prints, as JSON, each skill in ~/.agents/skills (a hash of its files, links followed; whether
      ~/.claude/skills has it; its source in ~/.agents/.skill-lock.json) and the sha256 of each path
      given (from the home folder)
  python3 check-remote.py compare <here.json> <there.json> <sent> <yes|no>
      prints one line on how the machine there differs from this Mac. <sent> is what install.sh
      sent, a "path there|file here" line each; yes: VS Code's DebugMCP extension is there, so
      debug-live should be too. It exits 1 when a file differs, or a skill is missing or unseen by
      Claude Code. A skill whose files differ is only reported: its source may have changed between
      the two installs.
"""
import hashlib
import json
import os
import sys

HOME = os.path.expanduser("~")
DEBUG_MCP = "microsoft/DebugMCP"
SKIP = {".DS_Store", "__pycache__", ".git"}


def tree_hash(top):
    h = hashlib.sha256()
    for root, dirs, files in os.walk(top, followlinks=True):
        dirs[:] = sorted(d for d in dirs if d not in SKIP)
        for f in sorted(files):
            if f in SKIP or f.startswith("._"):
                continue
            p = os.path.join(root, f)
            h.update(os.path.relpath(p, top).encode() + b"\0")
            try:
                with open(p, "rb") as fh:
                    h.update(fh.read())
            except OSError as e:
                h.update(repr(e).encode())
    return h.hexdigest()


def file_hash(path):
    try:
        with open(os.path.join(HOME, path), "rb") as f:
            return hashlib.sha256(f.read()).hexdigest()
    except OSError:
        return None


def state(paths):
    top = os.path.join(HOME, ".agents/skills")
    try:
        with open(os.path.join(HOME, ".agents/.skill-lock.json")) as f:
            lock = json.load(f).get("skills", {})
    except (OSError, ValueError):
        lock = {}
    skills = {}
    for name in sorted(os.listdir(top)) if os.path.isdir(top) else []:
        if name.startswith(".") or not os.path.isdir(os.path.join(top, name)):
            continue
        skills[name] = {
            "hash": tree_hash(os.path.join(top, name)),
            "claude": os.path.lexists(os.path.join(HOME, ".claude/skills", name)),
            "source": lock.get(name, {}).get("source"),
        }
    return {"skills": skills, "files": {p: file_hash(p) for p in paths}}


def compare(here_path, there_path, sent_path, debug_mcp):
    with open(here_path) as f:
        here = json.load(f)
    with open(there_path) as f:
        there = json.load(f)
    files, bad = 0, []
    with open(sent_path) as f:
        for line in f:
            if "|" not in line:
                continue
            path, local = line.rstrip("\n").split("|", 1)
            files += 1
            with open(local, "rb") as fh:
                if hashlib.sha256(fh.read()).hexdigest() != there["files"].get(path):
                    bad.append(path)
    hs, ts = here["skills"], there["skills"]
    want = [n for n, s in hs.items() if debug_mcp or s["source"] != DEBUG_MCP]
    missing = [n for n in want if n not in ts]
    unseen = [n for n in want if n in ts and hs[n]["claude"] and not ts[n]["claude"]]
    differ = [n for n in want if n in ts and ts[n]["hash"] != hs[n]["hash"]]
    extra = [n for n in ts if n not in hs]
    notes = []
    if bad:
        notes.append("files that differ from this Mac's: " + ", ".join(bad))
    if missing:
        notes.append("skills missing: " + ", ".join(missing))
    if unseen:
        notes.append("skills Claude Code doesn't see (no ~/.claude/skills entry): " + ", ".join(unseen))
    if differ:
        notes.append("skills whose files differ from this Mac's: " + ", ".join(differ))
    if extra:
        notes.append("skills only there: " + ", ".join(extra))
    same = len(want) - len(missing) - len(differ)
    print(f"check: {files - len(bad)} of {files} files sent and {same} of {len(want)} skills as on this Mac"
          + ("; " + "; ".join(notes) if notes else "."))
    return 1 if bad or missing or unseen else 0


if __name__ == "__main__":
    if sys.argv[1:2] == ["state"]:
        print(json.dumps(state(sys.argv[2:])))
    elif sys.argv[1:2] == ["compare"] and len(sys.argv) == 6:
        sys.exit(compare(*sys.argv[2:5], sys.argv[5] == "yes"))
    else:
        sys.exit(__doc__)
