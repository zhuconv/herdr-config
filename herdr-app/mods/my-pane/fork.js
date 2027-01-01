// my-pane: Fork, a copy of the conversation a pane shows, started beside it: Claude Code's, Codex's
// or Antigravity's (agy), each by the agent's own way to branch off a conversation that runs
// elsewhere, so the two never share one:
// - Claude: `claude --resume <session> --fork-session -n "<name> (fork)"`.
// - Codex: `codex fork <thread>`, which copies the thread's name too; `/rename <name> (fork)` is
//   typed into the copy once its box shows.
// - agy: `agy acp` (`session/fork`) copies the conversation before the new pane opens and writes
//   `<name> (fork)` to `annotations/<copy>.pbtxt`, so `agy --conversation <copy>` starts on the
//   copy under its own name from the beginning (and a failed fork opens no pane at all).
// - Pi: `pi --fork <session>`, a new session in the conversation's folder; `/name <name> (fork)` is
//   typed into the copy once its box shows.
// - omp: `omp --fork <session>`; `/rename <name> (fork)` is typed into the copy (omp cards the name
//   with a model call, so it shows a few seconds later).
// The copy keeps the flags that set how the session runs: model, permissions, sandbox, a session's
// own settings (my-tabs reopen.js keeps the same when an agent starts again). And a Claude's copy
// its account: a session moved to another one (/auth) is copied there, through `cswap run`.
// Claude's session comes from Claude Code's own records (FIND), Codex's, agy's, Pi's and omp's from the labels
// the hook (agent-plugin/shared/agent-note) puts on the pane, checked against their records, and
// for Codex from the thread name its title shows (SAVED). A conversation the pane only shows,
// running on another host (a cluster compute node, reached through ssh or idev), is copied on
// that host: see noted and remoteArgv.
// Pure but FIND and SAVED, scripts for exec (node test: .dev/test/fork.test.mjs).

// The agent a pane shows, by what the agent reports (OSC 7501 `app`, which reaches the pane through
// ssh too), else by the pane's program: "claude", "codex", "agy", "pi", "omp" or null.
export function agentOf(p) {
  const app = String(p?.app ?? "").toLowerCase();
  if (app.includes("claude")) return "claude";
  if (app.includes("codex")) return "codex";
  if (app.includes("antigravity")) return "agy";
  if (app === "pi" || app === "omp") return app;
  const key = p?.program?.key;
  return key === "claude" ? "claude" : key === "codex" ? "codex" : key === "antigravity" ? "agy"
    : key === "pi" || key === "omp" ? key : null;
}

// Which session a pane's foreground program (`hc get`: foreground.argv) shows: { attach: <x> }
// for `claude attach <x>` (a background session: its id, the start of it, or its name),
// { attach: null } for Claude itself; null for anything else.
export function claudeIn(argv) {
  if (!Array.isArray(argv) || !argv.length || String(argv[0]).split("/").pop() !== "claude") return null;
  const n = argv.length;
  if (argv[1] === "attach") return n >= 3 && argv[n - 1] ? { attach: String(argv[n - 1]) } : null;
  return { attach: null };
}

// Claude Code's own records, printed one per line on the pane's machine, each after its config
// folder and a tab. $1: the foreground process; $2: what `claude attach` was given, or ""; $3: a
// session id, or "". Claude itself: its entry in <config folder>/sessions/<pid>.json (every running
// session's, kept by Claude: the session it shows now, its folder and name). A background session:
// its job's state.json, found by the start of its id (each job folder is named by the id's first 8
// characters), or all of them for a name. A session id: each entry in sessions/ that holds it (a
// cluster's nodes share the home, so the login node sees the entry of a Claude on a compute node,
// and old ones from earlier nodes). JSON keeps newlines inside strings escaped, so dropping the
// file's own makes it one line.
// The config folders: ~/.claude, then each account's own, <slot>-<email>, which `cswap run` gives a
// session it runs as that account (/auth, since Claude Code ~2.1.347); on Linux they are under
// $XDG_DATA_HOME. As my-tabs reopen.js and agent-deck-overview resume.js look, and the phone's hub.
export const FIND = String.raw`pid=$1 at=$2 s=$3 x=$XDG_DATA_HOME
[ -n "$x" ] || x="$HOME/.local/share"
for c in "$HOME/.claude" "$HOME"/.claude-swap-backup/sessions/* "$x"/claude-swap/sessions/*; do
  if [ -n "$s" ]; then
    set -- "$c"/sessions/*.json
  elif [ -z "$at" ]; then
    set -- "$c/sessions/$pid.json"
  else
    case $at in
      *[!0-9a-fA-F-]*) set -- "$c"/jobs/*/state.json ;;
      *) set -- "$c"/jobs/"$(printf '%.8s' "$at")"*/state.json ;;
    esac
  fi
  for f in "$@"; do
    [ -f "$f" ] && { [ -z "$s" ] || grep -qF -- "$s" "$f"; } && { printf '%s\t' "$c"; tr -d '\n' < "$f"; echo; }
  done
done
exit 0`;

const isId = (s) => /^[0-9a-f-]{4,}$/i.test(s);

// FIND's output → { session, cwd, name, account } (null: none). For `claude attach <x>` (or a session
// id): the record whose session id starts with x, or that is named x. The latest one when several
// fit: a process that crashed leaves its entry, under a number another account's session can get.
// account: cswap's slot of the account the session runs as; left out for the machine's own login.
export function pick(out, attach) {
  const recs = [];
  for (const line of String(out ?? "").split("\n")) {
    const i = line.indexOf("\t");
    let r = null;
    try { r = JSON.parse(line.slice(i + 1)); } catch {}
    if (r && typeof r === "object" && typeof r.sessionId === "string" && r.sessionId)
      recs.push({ ...r, account: /\/sessions\/(\d+)-[^/]*$/.exec(line.slice(0, Math.max(i, 0)))?.[1] ?? null });
  }
  const fits = attach ? recs.filter((r) => (isId(attach) ? r.sessionId.startsWith(attach) : r.name === attach)) : recs;
  const when = (r) => (typeof r.updatedAt === "number" ? r.updatedAt : Date.parse(r.updatedAt) || Number(r.updatedAt) || 0);
  const r = fits.reduce((a, b) => (a && when(a) >= when(b) ? a : b), null);
  if (!r) return null;
  return { session: r.sessionId, cwd: typeof r.cwd === "string" && r.cwd ? r.cwd : null, name: String(r.name ?? "").trim() || null, ...(r.account && { account: r.account }) };
}

// The copy's name, as Claude Code names its own forks: "<name> (fork)", then "(fork 2)", ...
export function forkName(name) {
  const s = String(name ?? "").replace(/\s+/g, " ").trim();
  if (!s) return null;
  const m = /^(.*) \(fork(?: (\d{1,15}))?\)$/.exec(s);
  return m ? `${m[1]} (fork ${Number(m[2] ?? 1) + 1})` : `${s} (fork)`;
}

// The flags a copy keeps, by agent: a value-taking flag (pair) keeps its value, given after it or
// after "=". Codex's --no-daemon isn't among them: every copy of a Codex gets it (forkArgv).
const FLAGS = {
  claude: { pair: ["--model", "--permission-mode", "--settings"], single: ["--dangerously-skip-permissions"] },
  codex: { pair: ["-m", "--model", "-s", "--sandbox", "-a", "--ask-for-approval", "-p", "--profile", "-c", "--config"], single: ["--full-auto", "--dangerously-bypass-approvals-and-sandbox"] },
  agy: { pair: ["--model", "--mode", "--effort", "--settings"], single: ["--dangerously-skip-permissions", "--sandbox"] },
  pi: { pair: ["-t", "--tools"], single: [] },
  omp: { pair: ["--approval-mode", "--tools"], single: ["--auto-approve"] },
};

// The flags in an agent's own command line (`hc get`: foreground.argv, exact, unlike ps) that its
// copy keeps; none when the command line isn't that agent's (ssh, a shell). The agent's program
// comes first, or second after an interpreter (`node …/codex`).
export function keptFlags(kind, argv) {
  const f = FLAGS[kind];
  if (!f || !Array.isArray(argv)) return [];
  const at = argv.findIndex((a, i) => i < 2 && String(a).split("/").pop() === kind);
  if (at < 0) return [];
  const out = [];
  for (let i = at + 1; i < argv.length; i++) {
    const a = String(argv[i]);
    const [flag, value] = a.split(/=(.*)/s);
    if (f.single.includes(a)) out.push(a);
    else if (f.pair.includes(a)) { if (i + 1 < argv.length) out.push(a, String(argv[++i])); }
    else if (value !== undefined && f.pair.includes(flag)) out.push(a);
  }
  return out;
}

// The command that starts the copy: { kind, session, name, flags, account } → argv. Claude's copy is
// named as it starts (unnamed, it would take the session's own name), and runs as the account its
// session runs as: as another one, it stops at "This session belongs to another account" first.
// agy's session is already the forked copy's id, its title written to annotations/<copy>.pbtxt
// before the pane opens (AGY_FORK). Codex's, Pi's and omp's are named once they run (forkSteps).
// Codex's runs its session itself (--no-daemon), so the hook labels its pane and the copy can be
// forked in turn. It also skips Codex's check for a newer Codex: while one is out, Codex starts
// with a menu (update now, skip) instead of its box, so the copy would never be named.
export function forkArgv(found) {
  const flags = found.flags ?? [];
  if (found.kind === "codex") return ["codex", "fork", "--no-daemon", "-c", "check_for_update_on_startup=false", ...flags, found.session];
  if (found.kind === "agy") return ["agy", "--conversation", found.session, ...flags];
  if (found.kind === "pi" || found.kind === "omp") return [found.kind, "--fork", found.session, ...flags];
  const name = forkName(found.name);
  const claude = found.account ? ["cswap", "run", found.account, "--share-history", "--"] : ["claude"];
  return [...claude, "--resume", found.session, "--fork-session", ...(name ? ["-n", name] : []), ...flags];
}

// What is typed into the copy once it runs, in order, each once its box shows empty: the copy's
// name for Codex, Pi (/name) and omp (none without a name to give; Claude's and agy's copies are
// named before they start). `took` says how a line shows it took.
export function forkSteps(kind, name) {
  const fork = forkName(name);
  return fork && kind !== "claude" && kind !== "agy"
    ? [{ line: `${kind === "pi" ? "/name" : "/rename"} ${fork}`, took: "named", name: fork }]
    : [];
}

/** A border of an agent's box; Claude's top one may carry the session's name: "──── api-fix ─". */
const RULE = /^\s*─{4,}.*─\s*$/;
/** What agy 1.6 runs in the background has a strip of its own under the box, and a rule under that:
 *  "  ● [03:59:48] cron (every 20 minutes) running". */
const STRIP = /^\s*●\s+\[\d\d:\d\d:\d\d\]/;
/** Lists agy 1.6 draws under its box (rewind, models), which take the keys while the box stays. */
const UNDER_LIST = /^\s*Rewind Conversation\b|^Keyboard: .*\bNavigate\b/;

/** What Claude's or agy's input box holds on this screen, without its ❯ or > (as my-tabs
 *  rename.js reads it): the lines between the last two rules (but for agy's strip), the first
 *  starting with ❯ or >. null when no box shows (a menu, a dialog, a list under it). */
export function boxOf(screen) {
  const lines = String(screen ?? "").split("\n");
  const rules = [];
  for (let i = lines.length - 1; i >= 0 && rules.length < 3; i--) if (RULE.test(lines[i])) rules.push(i);
  if (rules.length < 2 || lines.slice(rules[0] + 1).some((l) => UNDER_LIST.test(l))) return null;
  if (rules.length > 2 && STRIP.test(lines[rules[1] + 1] ?? "")) rules.shift();
  const inner = lines.slice(rules[1] + 1, rules[0]);
  if (!/^\s*[❯>]/.test(inner[0] ?? "")) return null;
  return inner.join("\n").replace(/^\s*[❯>]\s?/, "");
}

/** What an empty Codex box shows (agent-note's CODEX_HINTS). */
const CODEX_HINTS = ["Ask Codex to do anything", "Ask a follow-up question"];

/** Pi's box and omp's (its band shape): as my-tabs rename.js piBoxOf and ompBoxOf read them. */
export function piBoxOf(screen) {
  const lines = String(screen ?? "").split("\n");
  const rules = [];
  for (let i = lines.length - 1; i >= 0 && rules.length < 2; i--) if (/^\s*─{4,}\s*$/.test(lines[i])) rules.push(i);
  return rules.length < 2 ? null : lines.slice(rules[1] + 1, rules[0]).join("\n");
}
export function ompBoxOf(screen) {
  const lines = String(screen ?? "").split("\n").filter((l) => l.trim()).slice(-3);
  const row = lines.reverse().find((l) => l.trimStart().startsWith("╰─"));
  if (row === undefined) return null;
  const rest = row.trimStart().slice(2);
  return /^\s{2,}(?:\S+\s+){0,3}to (?:change thinking effort|see \d+ running agents?)\s*$/.test(rest) ? "" : rest.trim();
}

/** Whether the agent's box shows on this screen and holds nothing, so a line typed now is the
 *  only thing sent. An empty box may show a hint: agy's mode ("Auto mode: … (shift+tab to
 *  cycle)"), Claude's example (`Try "…"`), Codex's CODEX_HINTS; one a narrow pane cuts short is
 *  left out of the screen first (typed.js). Codex's box is its last › line among the screen's
 *  last lines (a dialog or menu hides it, and marks its rows with › too). */
export function boxReady(kind, screen) {
  if (kind === "pi") return piBoxOf(screen)?.trim() === "";
  if (kind === "omp" && ompBoxOf(screen) !== null) return ompBoxOf(screen) === "";
  if (kind === "codex") {
    const lines = String(screen ?? "").split("\n").filter((l) => l.trim()).slice(-8);
    const box = lines.reverse().find((l) => l.trimStart().startsWith("›"));
    return box !== undefined && ["", ...CODEX_HINTS].includes(box.trim().slice(1).trim());
  }
  const box = boxOf(screen);
  if (box === null) return false;
  const s = box.trim();
  return s === "" || /^Try "[^"\n]*"$/.test(s) || /^[\w-]+ mode: [^\n]*\(shift\+tab to cycle\)$/.test(s);
}

/** How many times agy's answer to /fork shows on this screen (a narrow pane breaks it over two rows). */
export function forks(screen) {
  return (String(screen ?? "").match(/^\s*(?:⎿\s*)?Forked\s+conversation\b/gm) ?? []).length;
}

/** Whether agy's answer to a /rename on this screen gave this name. */
export function renamedTo(screen, name) {
  return String(screen ?? "").split("\n").some((l) => l.replace(/^\s*(?:⎿\s*)?/, "").trimEnd() === `Conversation renamed to: ${name}`);
}

const ID = /^[0-9a-f][0-9a-f-]{7,}$/i;
const HOST = /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/;
const AGY_RESUME = /^(?:--conversation|--resume|-r)$/;

// The conversation an agy command line resumes (`agy --conversation <id>`, `--resume`, `-r`), for a
// resumed pane whose title command hasn't noted it yet; null for any other command line.
export function agyIn(argv) {
  if (!Array.isArray(argv) || !argv.length) return null;
  const at = argv.findIndex((a, i) => i < 2 && String(a).split("/").pop() === "agy");
  if (at < 0) return null;
  for (let i = at + 1; i < argv.length; i++) {
    const a = String(argv[i]);
    if (a === "-i" || a === "--prompt-interactive" || a.startsWith("--prompt-interactive=")) break;
    const [flag, val] = a.split(/=(.*)/s);
    const id = val !== undefined && AGY_RESUME.test(flag) ? val : AGY_RESUME.test(a) ? String(argv[++i] ?? "") : "";
    if (ID.test(id)) return id;
  }
  return null;
}

// Forks an agy conversation headlessly before any new pane opens, through `agy acp` (JSON-RPC
// `initialize`, then `session/fork`), and writes the copy's title to annotations/<copy>.pbtxt,
// where agy and its title hook read it from the start.
// $1: source conversation id (or "-"); $2: fallback id from argv (or ""); $3: folder; $4: title;
// $5: compute-node host (or ""), reached over ssh so agy never runs on a cluster's login node.
// Prints "AGY_FORK\t<new id>" once conversations/<new id>.db is on disk; exits non-zero (with
// "NO_SAVED" when neither source id has a database yet) so a failed fork never opens a pane on the
// parent conversation.
export const AGY_FORK = String.raw`import re, subprocess, sys
BODY = r'''import atexit, json, os, re, shutil, signal, subprocess, sys

def fail(msg, code=1):
    sys.stderr.write(str(msg).strip() + "\n")
    sys.exit(code)

sid, alt, cwd, title = (sys.argv[1:5] + ["", "", "", ""])[:4]
isid = lambda t: re.fullmatch(r"[0-9A-Fa-f][0-9A-Fa-f-]{7,}", t or "") is not None
root = os.path.expanduser("~/.gemini/antigravity-cli")
sid = next((t for t in (sid, alt) if isid(t) and os.path.isfile(os.path.join(root, "conversations", t + ".db"))), "")
if not sid:
    fail("NO_SAVED", 2)

agy = shutil.which("agy") or next((p for p in (
    os.path.expanduser("~/.local/bin/agy"),
    os.path.expanduser("~/.npm-global/bin/agy"),
    "/opt/homebrew/bin/agy",
    "/usr/local/bin/agy",
) if os.access(p, os.X_OK)), None)
if not agy:
    fail("agy isn't installed here")

work = os.path.expanduser(cwd) if cwd else ""
if not work or not os.path.isdir(work):
    work = os.path.expanduser("~")

if hasattr(signal, "SIGALRM"):
    signal.signal(signal.SIGALRM, lambda *_: fail("agy acp timed out"))
    signal.alarm(45)

drop = ("HC_TERMINAL_ID", "HC_TERMINAL_SOCKET", "OSC7577_TOKEN",
        "ANTIGRAVITY_CONVERSATION_ID", "ANTIGRAVITY_LS_ADDRESS",
        "ANTIGRAVITY_CSRF_TOKEN", "ANTIGRAVITY_AGENT_ID")
env = dict((k, v) for k, v in os.environ.items() if k not in drop)
p = subprocess.Popen([agy, "acp"], cwd=work, env=env,
                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
atexit.register(lambda: p.poll() is None and p.kill())

def ask(rid, method, params):
    p.stdin.write((json.dumps({"jsonrpc": "2.0", "id": rid, "method": method, "params": params}) + "\n").encode("utf-8"))
    p.stdin.flush()
    while True:
        line = p.stdout.readline()
        if not line:
            err = (p.stderr.read() or b"").decode("utf-8", "replace").strip()
            fail(err.splitlines()[-1] if err else ("agy acp closed before " + method))
        try:
            msg = json.loads(line.decode("utf-8", "replace"))
        except ValueError:
            continue
        if isinstance(msg, dict) and msg.get("id") == rid:
            if "error" in msg:
                e = msg["error"]
                fail(e.get("message") if isinstance(e, dict) and e.get("message") else (e or (method + " failed")))
            return msg.get("result") if isinstance(msg.get("result"), dict) else {}

init = ask(1, "initialize", {"protocolVersion": 1, "clientCapabilities": {}})
caps = init.get("agentCapabilities") or init.get("agent_capabilities") or {}
sc = caps.get("sessionCapabilities") or caps.get("session_capabilities") or {}
if not isinstance(sc, dict) or "fork" not in sc:
    fail("agy here is too old for session/fork; run: agy update")

res = ask(2, "session/fork", {"sessionId": sid, "cwd": work})
copy = str(res.get("sessionId") or res.get("session_id") or "").strip()
try:
    p.stdin.close()
    p.wait(timeout=5)
except Exception:
    p.kill()

copy_db = os.path.join(root, "conversations", copy + ".db") if isid(copy) else ""
if not isid(copy) or copy == sid or not os.path.isfile(copy_db):
    fail("agy did not create a separate conversation database")

def pbtxt(s):
    out = ['"']
    for b in bytearray(s.encode("utf-8")):
        if b == 34: out.append('\\"')
        elif b == 92: out.append('\\\\')
        elif b == 10: out.append('\\n')
        elif b == 13: out.append('\\r')
        elif b == 9: out.append('\\t')
        elif 32 <= b <= 126: out.append(chr(b))
        else: out.append("\\%03o" % b)
    out.append('"')
    return "".join(out)

title = " ".join(title.split())
if title:
    ann_dir = os.path.join(root, "annotations")
    os.makedirs(ann_dir, exist_ok=True)
    ann = os.path.join(ann_dir, copy + ".pbtxt")
    field = "title:" + pbtxt(title)
    raw = ""
    if os.path.isfile(ann):
        try:
            with open(ann, encoding="utf-8", errors="replace") as fh:
                raw = fh.read()
        except OSError:
            raw = ""
    if re.search(r'\btitle\s*:\s*"(?:\\.|[^"\\])*"', raw):
        text = re.sub(r'\btitle\s*:\s*"(?:\\.|[^"\\])*"', lambda _: field, raw, count=1)
    else:
        text = field + ("  " + raw if raw.strip() else "\n")
    with open(ann + ".tmp", "w", encoding="utf-8") as fh:
        fh.write(text)
    os.replace(ann + ".tmp", ann)

sys.stdout.write("AGY_FORK\t" + copy + "\n")
'''
sid, alt, cwd, title, host = (sys.argv[1:6] + ["", "", "", "", ""])[:5]
if host:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]{0,252}", host):
        sys.stderr.write("invalid host\n")
        sys.exit(1)
    sq = lambda s: "'" + str(s).replace("'", "'\\''") + "'"
    cmd = "python3 - " + " ".join(sq(x) for x in (sid, alt, cwd, title))
    r = subprocess.run(["ssh", "-o", "StrictHostKeyChecking=accept-new", host, cmd], input=BODY.encode("utf-8"))
    sys.exit(r.returncode)
exec(BODY, {"__name__": "__main__"})
`;

// AGY_FORK's output → the new conversation's id, or null (ignoring any login banner before it).
export function agyForked(out) {
  for (const line of String(out ?? "").split("\n")) {
    if (line.startsWith("AGY_FORK\t")) {
      const id = line.slice(9).trim();
      if (ID.test(id)) return id;
    }
  }
  return null;
}

// The conversation the hook (agent-plugin/shared/agent-note) says the pane shows, from its labels
// note.session, note.cwd and note.host: { session, cwd, host }. host: null when it runs on the
// pane's own machine, else the host it runs on, a compute node the pane shows through ssh or idev.
// null when the labels name no conversation, or a host no ssh should be given.
export function noted(labels) {
  const l = labels && typeof labels === "object" ? labels : {};
  const session = String(l["note.session"] ?? ""), host = String(l["note.host"] ?? "");
  if (!ID.test(session) || (host && !HOST.test(host))) return null;
  return { session, cwd: String(l["note.cwd"] ?? "") || null, host: host || null };
}

// noted, only for a conversation on another host: Claude's way to a Claude that its pane only
// shows (its program is ssh, not claude).
export function elsewhere(labels) {
  const at = noted(labels);
  return at?.host ? at : null;
}

// The thread name in a Codex terminal's title, "<name> | <folder>", without the spinner or mark
// before it; "" before the thread has a name (the title is the folder alone).
export function codexTitleName(title) {
  const s = String(title ?? "");
  const i = s.lastIndexOf(" | ");
  return i < 0 ? "" : s.slice(0, i).replace(/^[^\p{L}\p{N}]+/u, "").trim();
}

// The conversation to copy, as the pane's machine records it, for python3 -c: argv kind ("codex",
// "agy", "pi" or "omp"), the id the pane's label names ("-" for none), and for Codex the thread name
// its title shows (codexTitleName). Prints "<id>\t<folder>" (the folder: Codex's, Pi's or omp's
// record of it, else empty), or nothing when there's none.
// The label alone can't be trusted: the hook labels the terminal, and a Codex that hands its
// session to Codex's shared background server (started without --no-daemon) never labels it, so
// the label of an agent that ran in the terminal before stays. Seen 2026-12-14: a Claude quit at
// once, then such a Codex, and `codex fork` got the Claude's id ("No saved session found").
// - agy: the label's conversation, if agy keeps it (conversations/<id>.db).
// - Pi and omp: the label's session, if it keeps its file (~/.pi/agent/sessions/<folder>/<time>_<id>.jsonl,
//   ~/.omp/agent/sessions/…: its "session" line holds the folder; omp writes a "title" line first).
// - Codex: the label's thread, if Codex keeps it (sessions/<y>/<m>/<d>/rollout-<time>-<id>.jsonl,
//   a resumed one adds _<n>) and the title doesn't name another thread; else the thread named in
//   the title (Codex's index, session_index.jsonl): one being written now first, then the latest,
//   since names repeat. A shortened name agrees with a name it begins. As the phone hub finds a
//   Codex's thread (mobile hub/remote.py codexfind).
export const SAVED = String.raw`import glob, json, os, re, sys
kind, tid, name = sys.argv[1:4]
isid = lambda t: re.fullmatch(r"[0-9A-Fa-f][0-9A-Fa-f-]{7,}", t or "") is not None
if kind == "agy":
    if isid(tid) and os.path.isfile(os.path.expanduser("~/.gemini/antigravity-cli/conversations/%s.db" % tid)):
        print(tid + "\t")
    sys.exit()
if kind in ("pi", "omp"):
    root = os.environ.get("PI_CODING_AGENT_DIR") if kind == "pi" else None
    root = os.path.join(root or os.path.expanduser("~/.%s/agent" % kind), "sessions")
    found = glob.glob(os.path.join(root, "*", "*_%s.jsonl" % tid)) if isid(tid) else []
    for f in sorted(found, key=os.path.getmtime, reverse=True)[:1]:
        cwd = ""
        try:
            with open(f, encoding="utf-8", errors="replace") as fh:
                for _, line in zip(range(4), fh):
                    d = json.loads(line)
                    if isinstance(d, dict) and d.get("type") == "session":
                        cwd = d.get("cwd") if isinstance(d.get("cwd"), str) else ""
                        break
        except (OSError, ValueError):
            pass
        print(tid + "\t" + cwd.replace("\t", " ").replace("\n", " "))
    sys.exit()
if kind != "codex":
    sys.exit()
home = os.environ.get("CODEX_HOME") or os.path.expanduser("~/.codex")

def files(t):
    if not isid(t):
        return []
    found = glob.glob(os.path.join(home, "sessions", "*", "*", "*", "rollout-*-%s*.jsonl" % t))
    return sorted(found, key=os.path.getmtime, reverse=True)

names = {}
try:
    with open(os.path.join(home, "session_index.jsonl"), encoding="utf-8", errors="replace") as fh:
        for line in fh:
            try:
                d = json.loads(line)
            except ValueError:
                continue
            if isinstance(d, dict) and d.get("id") and d.get("thread_name"):
                names[str(d["id"])] = (str(d["thread_name"]), str(d.get("updated_at") or ""))
except OSError:
    pass

def same(a, b):
    ca, cb = (re.sub(r"(\.\.\.|…)$", "", s).rstrip() for s in (a, b))
    return a == b or ca == cb or (ca != a and len(ca) >= 10 and cb.startswith(ca)) or (cb != b and len(cb) >= 10 and ca.startswith(cb))

def show(t, fs):
    cwd = ""
    try:
        with open(fs[0], encoding="utf-8", errors="replace") as fh:
            meta = json.loads(fh.readline()).get("payload")
        if isinstance(meta, dict) and isinstance(meta.get("cwd"), str):
            cwd = meta["cwd"]
    except (OSError, ValueError, AttributeError):
        pass
    print(t + "\t" + cwd.replace("\t", " ").replace("\n", " "))
    sys.exit()

own = names.get(tid, ("", ""))[0]
if files(tid) and not (name and own and not same(own, name)):
    show(tid, files(tid))
if name:
    try:
        live = set(os.path.splitext(n)[0] for n in os.listdir(os.path.join(home, "thread-writer-locks")))
    except OSError:
        live = set()
    for t in sorted((t for t in names if same(names[t][0], name)), key=lambda t: (t in live, names[t][1]), reverse=True):
        if files(t):
            show(t, files(t))
`;

const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// The command for a copy on another host, run in a new terminal on the pane's machine: ssh there
// (-t: the agent needs a terminal) and start the copy (argv) in a login shell, in the
// conversation's folder. The terminal's id and this machine's name go along (HC_TERMINAL_ID,
// HC_VIA), so the copy's hook labels its own pane, through ssh back here, and the copy can be
// forked in turn.
export function remoteArgv(host, argv, cwd) {
  const start = `${cwd ? `cd ${sq(cwd)} && ` : ""}exec ${argv.map(sq).join(" ")}`;
  const line = `exec ssh -t -o StrictHostKeyChecking=accept-new "$1" "HC_TERMINAL_ID=$HC_TERMINAL_ID HC_VIA=$(hostname -s) bash -lic $2"`;
  return ["/bin/sh", "-c", line, "sh", host, sq(start)];
}

// What a terminal shows: its own program, or, through `hc attach <address>` (hcs attaches a shell
// on another machine in the pane it was typed in), the attached terminal's. Then its address and
// the folder its program runs in (Claude's, say), else the folder the agent hook noted, else the
// terminal's. Without a foreground program to go by, a live hcs shell under the terminal (label
// hcs: its hc child) counts as attached. all: Herdr's terminals(). { address, cwd, attached,
// term }: term is the attached terminal's record (its program, labels), when attached.
export function shown(address, cwd, all) {
  const fg = all.find((t) => t.address === address)?.foreground?.argv;
  const to = fg ? hcAttached(fg)
    : all.filter((t) => t.parent === address && t.labels?.hcs && t.state === "live").map((t) => t.address).pop() ?? null;
  if (!to) return { address, cwd: cwd ?? null, attached: false };
  const it = all.find((t) => t.address === to);
  return { address: to, cwd: it?.foreground?.cwd || it?.labels?.["note.cwd"] || it?.cwd || null, attached: true, term: it ?? null };
}

// The address `hc attach` was given in a foreground argv; null for any other program.
export function hcAttached(argv) {
  if (!Array.isArray(argv) || !["hc", "herdr-core"].includes(String(argv[0] ?? "").split("/").pop())) return null;
  const i = argv.indexOf("attach");
  const rest = i < 0 ? [] : argv.slice(i + 1).map(String).filter((a) => a && !a.startsWith("-"));
  return rest.length ? rest[rest.length - 1] : null;
}

// A pane's argv that starts `argv` on `machine` in `cwd`, attached in it: hcs-open (herdr-config
// herdr-app/bin), as my-projects model.js hcsOpen. A fork of a conversation a pane hcs attached shows
// starts there.
export const hcsOpen = (home, machine, cwd, argv = []) =>
  [`${home}/.local/bin/hcs-open`, machine, ...(cwd ? ["--cwd", cwd] : []), ...(argv?.length ? ["--", ...argv] : [])];
