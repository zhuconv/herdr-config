"""Hooks agent-note into Pi (pi coding agent) and omp (oh-my-pi), through their extension:
~/.pi/agent/extensions/agent-note.js (or $PI_CODING_AGENT_DIR's) and
~/.omp/agent/extensions/agent-note.js, each a link to ~/.local/share/agent-note/agent-note.js
(herdr-config agent-plugin/pi/agent-note.js, which install.sh puts there first). Their sessions in
Herdr's terminals then fill the ⌃Tab cards, tell Fork and ⌘⇧T which session they run, and get a
short English name, as Claude's do.

And omp itself, where only its own installer's line in the shell's startup file puts it on PATH
(~/.bun/bin): a link to it in ~/.local/bin, so hc starts it too (Herdr's Fork, `hc run … -- omp`).
Not where another omp is on PATH.

install.sh runs it here, and on another machine through `hc exec --on <m> -i python3 -`. It does
nothing for an agent that has never run there (no agent folder), and nothing twice. A file of
another kind in a link's place is moved aside first (<name>.bak-<time>). A running Pi takes up the
extension at /reload or when it starts again; a running omp only when it starts again (its /reload
leaves extensions as they were).
"""
import os
import time

home = os.path.expanduser("~")
source = os.path.join(home, ".local/share/agent-note/agent-note.js")
if not os.path.isfile(source):
    raise SystemExit(f"agent-note for Pi and omp: {source} is missing (install.sh puts it there).")


def link(path, target):
    """path made a link to target; whether it changed."""
    if os.path.islink(path) and os.readlink(path) == target:
        return False
    if os.path.lexists(path):
        if os.path.islink(path):
            os.remove(path)
        else:
            os.replace(path, f"{path}.bak-{time.strftime('%Y%m%d-%H%M%S')}")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    os.symlink(target, path)
    return True


agents = (("Pi", os.environ.get("PI_CODING_AGENT_DIR") or os.path.join(home, ".pi/agent"), "at /reload"),
          ("omp", os.path.join(home, ".omp/agent"), "when it starts again"))
for name, folder, when in agents:
    if not os.path.isdir(folder):
        continue
    ext = os.path.join(folder, "extensions", "agent-note.js")
    if link(ext, source):
        print(f"{name}: agent-note runs in its sessions ({ext}); one already running takes it up {when}.")

bun = os.path.join(home, ".bun/bin/omp")
local = os.path.join(home, ".local/bin")
others = [d for d in os.environ.get("PATH", "").split(os.pathsep)
          if d and os.path.realpath(d) not in (os.path.realpath(os.path.dirname(bun)), os.path.realpath(local))
          and os.access(os.path.join(d, "omp"), os.X_OK)]
if os.access(bun, os.X_OK) and not others and not os.path.lexists(os.path.join(local, "omp")):
    link(os.path.join(local, "omp"), bun)
    print(f"omp: linked into {local}, so hc finds it.")
