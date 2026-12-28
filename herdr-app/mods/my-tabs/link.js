// my-tabs: a herdr-resume://<machine>/<session id> link, which Copy link on an Overview card makes
// (agent-deck-overview resume.js; machine "local": this computer). Clicked anywhere on this Mac, it
// shows the Claude session it names where that runs, or opens it again in a new tab. macOS gives the
// link to "Herdr Links.app" (herdr-app/links, built by install.sh), which passes it here through
// ~/.local/bin/herdr-link as `my-tabs.link <link>`.
// The link names a session, never a folder or a command: where it runs, its folder and its account
// come from Claude's own records on its machine (WHERE), so a link reaches only what is there.
// The link's format is Martin Krcho's; herdr-agent-deck's resume-link handles it too, as the
// machine's login. Pure but WHERE, a script for exec (node test: tests/session-link.test.mjs).
import { resumeArgv, runningAs } from "./reopen.js";
import { attachedOf, agentsRunOn } from "./projects.js";

const LINK = /^herdr-resume:\/\/([a-z0-9][a-z0-9._-]{0,63})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

// { machine (null: this computer), session }, or null for anything that isn't such a link.
export function parseLink(link) {
  const m = LINK.exec(String(link ?? "").trim());
  return m ? { machine: m[1].toLowerCase() === "local" ? null : m[1], session: m[2].toLowerCase() } : null;
}

// Claude's records of a session, on its machine: python3 -c WHERE <session id> prints
// { found, cwd, account, pids }. Claude's config folders are ~/.claude and each account's own (as
// my-pane fork.js FIND says).
// - pids: the live processes on the session now, from their entries (sessions/<pid>.json).
// - cwd: the folder it was started in, from its transcript: the one the transcript's own folder is
//   named after. Gone since: the nearest folder above it that is there.
// - account: cswap's slot of the account it belongs to (the transcript's last session-owner line),
//   where that has a config folder of its own here; null for the machine's own login, and for one
//   that never ran here through cswap: Claude then asks what to do with it.
export const WHERE = String.raw`import glob, json, os, re, sys
sid, home = sys.argv[1], os.path.expanduser("~")
data = os.environ.get("XDG_DATA_HOME") or os.path.join(home, ".local", "share")
accounts = [d for r in (os.path.join(home, ".claude-swap-backup"), os.path.join(data, "claude-swap")) for d in sorted(glob.glob(os.path.join(r, "sessions", "*")))]
folders = [os.path.join(home, ".claude")] + accounts

def load(f):
    try:
        with open(f, encoding="utf-8", errors="replace") as fh:
            d = json.load(fh)
    except (OSError, ValueError):
        return {}
    return d if isinstance(d, dict) else {}

def alive(pid):
    try:
        os.kill(pid, 0)
    except PermissionError:
        return True
    except (OSError, TypeError, OverflowError):
        return False
    return True

def said(line, key):
    try:
        d = json.loads(line)
    except ValueError:
        return None
    return d.get(key) if isinstance(d, dict) else None

def folder(path):
    first = None
    with open(path, "rb") as fh:
        for n, line in zip(range(5000), fh):
            cwd = said(line, "cwd") if b'"cwd"' in line else None
            if not isinstance(cwd, str) or not cwd:
                continue
            first = first or cwd
            if re.sub(r"[^A-Za-z0-9]", "-", cwd) == os.path.basename(os.path.dirname(path)):
                return cwd
    return first

def owner(path):
    size = os.path.getsize(path)
    for back in (1 << 20, size):
        with open(path, "rb") as fh:
            fh.seek(max(0, size - back))
            lines = [x for x in fh if b'"session-owner"' in x]
        for x in reversed(lines):
            if said(x, "type") == "session-owner":
                return said(x, "accountUuid"), said(x, "organizationUuid")
    return None

def login(f):
    o = load(f).get("oauthAccount") or {}
    return o.get("accountUuid"), o.get("organizationUuid")

entries = [load(f) for d in folders for f in glob.glob(os.path.join(d, "sessions", "*.json"))]
got = {"found": False, "cwd": None, "account": None, "pids": [r["pid"] for r in entries if r.get("sessionId") == sid and alive(r.get("pid"))]}
files = [f for d in folders for f in glob.glob(os.path.join(d, "projects", "*", glob.escape(sid) + ".jsonl"))]
if files:
    path = max(files, key=os.path.getmtime)
    cwd, who = folder(path), owner(path)
    while cwd and not os.path.isdir(cwd):
        cwd = os.path.dirname(cwd)
    got.update(found=True, cwd=cwd)
    if who and who[0] and who != login(os.path.join(home, ".claude.json")):
        for d in accounts:
            slot = re.match(r"(\d+)-", os.path.basename(d))
            if slot and login(os.path.join(d, ".claude.json")) == who:
                got["account"] = slot.group(1)
print(json.dumps(got))
`;

const machineOf = (address) => (address.includes("/") ? address.slice(0, address.lastIndexOf("/")) : null);
const opened = new Map(); // session → when a link last opened it: a second click finds it still starting

/** Shows the session a link names, or opens it again. h: the herdr functions it uses, and peek
 *  (peek.js). Says what it did, for the log. */
export async function openLink(h, link, now = Date.now()) {
  const at = parseLink(link);
  const fail = (title, body) => { h.notify({ title, body, level: "warning", timeout: 8000 }); return title; };
  if (!at) return fail("Not a link to a session", String(link ?? "").slice(0, 120));
  const { machine, session } = at, short = `${session.slice(0, 8)}…`;
  const known = h.machines().find((m) => (m.name ?? null) === machine);
  if (machine && !known) return fail(`${machine} isn't one of Herdr's machines here`, `The link's session ${short} is on it.`);

  // Where it runs: the terminal its hook labelled, else the one whose program is that process.
  const show = (t) => {
    const terms = h.terminals();
    const pane = h.panes().find((p) => p.terminal === t.address || attachedOf(p.terminal, terms)?.address === t.address);
    if (pane) h.run("pane.focus", { pane: pane.pane });
    else h.peek(t.address); // runs with no pane: a worker, or a tab closed a moment ago
    return `shown: ${t.address}`;
  };
  const labelled = runningAs(h.terminals().filter((t) => machineOf(t.address) === machine), session);
  if (labelled) return show(labelled);
  if (machine && known.layout !== "ready") return fail(`${machine} isn't connected`, "Click the link again once it is.");
  if (now - (opened.get(session) ?? -Infinity) < 15000) return "still opening";

  let got = null;
  try {
    got = JSON.parse((await h.exec("python3", ["-c", WHERE, session], { on: machine, timeout: 20000 })).stdout);
  } catch (err) {
    return fail("Couldn't look for the link's session", String(err?.message ?? err).slice(0, 200));
  }
  if (got.pids.length) {
    const t = h.terminals().find((x) => x.state === "live" && machineOf(x.address) === machine && got.pids.includes(x.foreground?.pid));
    return t ? show(t) : fail(`Session ${short} is running outside Herdr`, "It isn't opened a second time.");
  }
  const where = machine ?? "this Mac";
  if (!got.found) return fail(`Session ${short} isn't on ${where}`, "Claude has no record of it there.");
  if (!agentsRunOn(machine)) return fail(`Claude doesn't run on ${machine}`, "It's a login node: open the session on a compute node.");
  opened.set(session, now);
  const argv = resumeArgv({ kind: "claude", args: "", session, account: got.account });
  const space = h.spaces().find((s) => (s.machine ?? null) === machine);
  const opts = { ...(got.cwd && { folder: got.cwd }), argv };
  if (space) h.run("tab.new", { space: space.id, ...opts });
  else h.run("space.new", { machine: machine ?? "", ...opts });
  return `opened on ${where}${got.account ? ` as account ${got.account}` : ""}`;
}
