// my-tabs: ⌘W closes the focused pane, the tab with its last pane, and the space with its
// last tab; ⌘⇧W (or ⌘⇧T) brings back what was closed, like a browser's reopen.
//
// `my-tabs.close` (⌘W) closes the focused pane when its tab has other panes, else the whole
// tab; the active tab's × always closes the tab. Neither ends terminals: they are parked
// (terminal.park: no pane, still running) and the pane or tab is remembered.
// `my-tabs.reopen` takes the most recently closed one and gives its terminals the
// herdr.space / herdr.tab labels again (the same ids). A pane goes back where it was in its
// tab's splits, with the room it had: ⌘W notes the tab's layout before the pane goes, and
// reopen writes the pane back into it (layoutdoc.js restoreLayout) before Herdr sees the
// labels; only when that can't be done does Herdr pick the place. A split tab comes back with
// its splits, any tab with its position and name, a space that went with its last tab with its
// id, name and position; then the closed pane, or the pane that had focus, gets focus. Again
// reopens the one closed before it.
//
// Parked terminals end after a grace period: 10 min with an agent, 1 min otherwise (so a
// server's port frees soon). Reopened after that, it gets new terminals in the same
// folders on the same machine:
// - An agent whose session was found comes back with `claude --resume <id>`, `codex resume
//   <id>`, `agy --conversation <id>`, `pi --session <id>` or `omp --resume <id>`, inside the same
//   shell when it ran in one. Claude Code's session id is in ~/.claude/sessions/<pid>.json while
//   it runs, or in the config folder of the account it runs as (/auth, `cswap run`): it comes back
//   as that account, through `cswap run <slot> --share-history -- --resume <id>`. Codex keeps its
//   rollout-…-<id>.jsonl open, agy its conversation's
//   ~/.gemini/antigravity-cli/presence/<id>.lock. All are read on the agent's machine just after
//   ⌘W. Pi's and omp's session is the one the agent-note extension labelled (note.session), else
//   the one its command line opened.
// - A shell comes back as a shell.
// - A pane hcs attached a shell on another machine to (projects.js attachedOf) comes back as one:
//   a terminal here that opens a terminal there again through hcs-open (projects.js hcsOpen), in the same
//   folder, with the agent's session resumed when one was found there (read on that machine at
//   ⌘W), then this computer's shell, as after hcs.
// - Anything else (a server, a script, ssh) is not started again: it gets a shell there,
//   and a toast names the command.
// A mod pane (a viewer) closes at once and doesn't come back; so do terminals closed with
// the right-click menu's Close or a pane's ×.
//
// An agent can also take its pane away itself: when it is the terminal's own program (a manager
// or worker hc started, a fork), Ctrl+C or /exit ends the terminal and Herdr removes the pane, the
// tab with its last one. main.js notices the pane go, and hc's record of the terminal says it ended
// by itself; that is a record here too (exitRecord), ended from the start, so ⌘⇧W resumes the
// agent's session in its folder and tab, in the pane's place there as last read (look). Killed
// ones (a close that ends at once) stay closed.
// Whichever way an agent comes back, a session already running again elsewhere isn't started
// twice: its pane gets focus instead.
//
// A worker (workers.js: its hc parent still runs) is parked the same way but never ended
// here: it goes back under its parent, still running, and ⌘⇧W shows it again. A close the
// dialog's "End all" made (`end`) ends everything running under its terminals
// when they end.
import { descendants, endEach } from "./workers.js";
import { attachedOf, hcsOpen, BG } from "./projects.js";
import { tabLayout, restoreLayout, renameTerminal } from "./layoutdoc.js";

const AGENT_GRACE = 10 * 60 * 1000;
const OTHER_GRACE = 60 * 1000;
const KEEP = 20; // closed tabs remembered
const MAX_AGE = 24 * 3600 * 1000;
const DOC = "herdr-app"; // the core document with a machine's spaces, tabs and splits (layoutdoc.js)
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const SHELLS = new Set(["zsh", "bash", "sh", "fish", "dash", "ksh", "tcsh", "csh", "nu", "xonsh", "elvish"]);
// How a terminal ended by itself (hc's reason): its program exited, or died of a signal.
// "killed" is someone's close.
const ENDED = new Set(["exited", "signaled"]);
// The labels of the session an hcs pane shows that come back with it there: its pin and its Bg
// group, which the phone reads there (my-agents puts them on both).
const THERE = ["herdr.pinned", BG];
// Login nodes, where agents never start (they run on compute nodes): the mods' LOGIN_NODES.
const NO_AGENTS = ["vista", "vista2", "vista3"];

// On the terminal's machine, with its root pid as $1: the root's command line now (after any
// exec), then each claude / codex / agy / pi / omp process under it: kind, depth (0: the root
// itself), pid, session file, rollout file or the conversations agy holds open ("-": none), for a
// claude the path of its session file, command line. A claude's session file is in ~/.claude or an
// account's own config folder, <slot>-<email> (as my-pane fork.js FIND says); the one written last,
// as a crashed process leaves its own, under a number that can come again. Pi names its process
// "pi" (Node's process title); omp is a binary. Agents behind ssh or tmux aren't under it, so they
// aren't found.
export const CAPTURE = String.raw`root=$1 x=$XDG_DATA_HOME
[ -n "$x" ] || x="$HOME/.local/share"
T=$(printf '\t')
ps -A -ww -o pid=,ppid=,args= 2>/dev/null | awk -v root="$root" '
function base(s,  n, p) { n = split(s, p, "/"); s = p[n]; sub(/^-/, "", s); return s }
{ pid = $1; par[pid] = $2; $1 = ""; $2 = ""; sub(/^ +/, ""); cmd[pid] = $0 }
END {
  if (!(root in cmd)) exit
  print "ROOT\t" cmd[root]
  for (p in cmd) {
    q = p; d = 0
    while (q != root && (q in par) && d < 8) { q = par[q]; d++ }
    if (q != root) continue
    n = split(cmd[p], w, " ")
    b0 = base(w[1]); b1 = n > 1 ? base(w[2]) : ""
    k = ""
    if (b0 == "claude" || (b0 == "node" && (w[2] ~ /claude-code\// || b1 == "claude"))) k = "CLAUDE"
    else if ((b0 == "codex" || (b0 == "node" && b1 == "codex")) && cmd[p] !~ /app-server/) k = "CODEX"
    else if (b0 == "agy") k = "AGY"
    else if (b0 == "pi" || (b0 == "node" && (w[2] ~ /pi-coding-agent\// || b1 == "pi"))) k = "PI"
    else if (b0 == "omp" || (b0 == "bun" && b1 == "omp")) k = "OMP"
    if (k != "") print k "\t" d "\t" p "\t" cmd[p]
  }
}' | while IFS="$T" read -r k d p a; do
  case $k in
    ROOT) printf 'ROOT\t%s\n' "$d" ;;
    CLAUDE)
      f=$(ls -t "$HOME/.claude/sessions/$p.json" "$HOME"/.claude-swap-backup/sessions/*/sessions/"$p.json" "$x"/claude-swap/sessions/*/sessions/"$p.json" 2>/dev/null | head -n 1)
      s=-; [ -f "$f" ] && s=$(tr -d '\n\t' < "$f")
      printf 'CLAUDE\t%s\t%s\t%s\t%s\t%s\n' "$d" "$p" "$s" "$f" "$a" ;;
    CODEX)
      r=$( { ls -l "/proc/$p/fd" 2>/dev/null; lsof -p "$p" -Fn 2>/dev/null; } | grep -o 'rollout-[^ ]*\.jsonl' | head -n 1)
      [ -n "$r" ] || r=-
      printf 'CODEX\t%s\t%s\t%s\t%s\n' "$d" "$p" "$r" "$a" ;;
    AGY)
      c=$( { ls -l "/proc/$p/fd" 2>/dev/null; lsof -p "$p" -Fn 2>/dev/null; } | grep -o 'presence/[0-9a-f-]*\.lock' | sort -u | head -n 5 | tr '\n' ' ')
      [ -n "$c" ] || c=-
      printf 'AGY\t%s\t%s\t%s\t%s\n' "$d" "$p" "$c" "$a" ;;
    PI|OMP) printf '%s\t%s\t%s\t-\t%s\n' "$k" "$d" "$p" "$a" ;;
  esac
done`;

const local = (id) => String(id ?? "").slice(String(id ?? "").lastIndexOf("/") + 1);
const machineOf = (address) => {
  const a = String(address ?? "");
  return a.includes("/") ? a.slice(0, a.lastIndexOf("/")) : null;
};
const words = (s) => String(s ?? "").trim().split(/\s+/).filter(Boolean);
const base = (s) => String(s ?? "").split("/").pop().replace(/^-/, "");
const q = (s) => (/^[\w@%+=:,./-]+$/.test(String(s)) ? String(s) : `'${String(s).replace(/'/g, `'\\''`)}'`);
const clean = (s) => String(s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
const title = (rec) => (rec.kind !== "pane" && rec.tab.named && rec.tab.name) || rec.panes.map((p) => clean(p.title)).find(Boolean)
  || (rec.kind === "pane" ? "pane" : `tab ${rec.tab.index}`);

// CAPTURE's output: { root, agent: { kind, depth, args, session, cwd, account } | null }. account
// (a claude's): cswap's slot of the account it runs as, left out for the machine's own login. The
// agent is the shallowest one (a Claude whose tool runs codex is a Claude); Codex's session can come
// from its native child, which holds the rollout file. agy may hold more than one conversation
// open: the one its hook named (hint: the terminal's note.session) if it is one of them, else
// the first; with none open, the one its command line resumed. Pi and omp: the one their extension
// named (hint), else the one their command line opened.
export function parseCapture(out, hint = null) {
  let root = null;
  const found = [];
  for (const line of String(out ?? "").split("\n")) {
    const f = line.split("\t");
    if (f[0] === "ROOT") root = f.slice(1).join(" ").trim() || null;
    if (!["CLAUDE", "CODEX", "AGY", "PI", "OMP"].includes(f[0])) continue;
    const depth = Number(f[1]), pid = Number(f[2]), detail = f[3] ?? "-", args = f.slice(4).join(" ").trim();
    if (f[0] === "CLAUDE") {
      let s = null;
      try { s = JSON.parse(detail); } catch {}
      const ok = s?.pid === pid && UUID.test(s?.sessionId ?? "");
      const account = ok ? /\/sessions\/(\d+)-[^/]*\/sessions\/[^/]*$/.exec(f[4] ?? "")?.[1] ?? null : null;
      found.push({ kind: "claude", depth, args: f.slice(5).join(" ").trim(), session: ok ? s.sessionId : null, cwd: ok ? s.cwd ?? null : null, ...(account && { account }) });
    } else if (f[0] === "AGY") {
      const open = detail.match(new RegExp(UUID.source, "g")) ?? [];
      const named = args.match(new RegExp(`${RESUMED.agy}(${UUID.source})`))?.[1] ?? null;
      found.push({ kind: "agy", depth, args, session: (open.includes(hint) ? hint : open[0]) ?? named, cwd: null });
    } else if (f[0] === "PI" || f[0] === "OMP") {
      const kind = f[0].toLowerCase();
      // An id, or a session file (<time>_<id>.jsonl): omp's own resume record names the file.
      const named = args.match(new RegExp(`${RESUMED[kind]}(?:\\S*?_)?(${UUID.source})`))?.[1] ?? null;
      found.push({ kind, depth, args, session: (UUID.test(hint ?? "") ? hint.match(UUID)[0] : null) ?? named, cwd: null });
    } else {
      const named = args.match(new RegExp(`\\bresume\\s+(${UUID.source})`));
      found.push({ kind: "codex", depth, args, session: detail.match(UUID)?.[0] ?? named?.[1] ?? null, cwd: null });
    }
  }
  if (!found.length) return { root, agent: null };
  found.sort((a, b) => a.depth - b.depth || (a.kind === "claude" ? -1 : 1));
  const top = found[0];
  const session = top.session ?? (top.kind === "codex" ? found.find((a) => a.kind === "codex" && a.session)?.session ?? null : null);
  return { root, agent: { ...top, session } };
}

// The shell a root command line is, when it is one with no script or -c command.
export function shellOf(root) {
  const w = words(root);
  if (!w.length || !SHELLS.has(base(w[0])) || w.slice(1).some((x) => !x.startsWith("-"))) return null;
  return w[0].replace(/^-/, "");
}

// Flags worth keeping when an agent starts again with its session. ps loses quoting, so a
// value with anything but plain characters is dropped with its flag. agy also takes a model by
// its name, with spaces ("Gemini 4 Carbon (High)"), which ps runs together: only an id is kept.
const FLAGS = {
  claude: { pair: ["--permission-mode", "--model"], single: ["--dangerously-skip-permissions"] },
  codex: { pair: ["-m", "--model", "-s", "--sandbox", "-a", "--ask-for-approval"], single: ["--no-daemon", "--full-auto", "--dangerously-bypass-approvals-and-sandbox"] },
  agy: { pair: ["--model", "--mode", "--effort"], single: ["--dangerously-skip-permissions", "--sandbox"], only: { "--model": /^[a-z0-9][a-z0-9.-]*$/ } },
  // Pi's session keeps its model, thinking level and name; its tools are the command line's.
  pi: { pair: ["-t", "--tools"], single: [] },
  omp: { pair: ["--approval-mode", "--tools"], single: ["--auto-approve"] },
};
function keptFlags(kind, args) {
  const { pair, single, only = {} } = FLAGS[kind];
  const plain = (v) => /^[\w@%+=:,./-]+$/.test(v ?? "");
  const fits = (flag, v) => plain(v) && (!only[flag] || only[flag].test(v));
  const w = words(args), out = [];
  for (let i = 1; i < w.length; i++) {
    const [flag, v] = w[i].split(/=(.*)/s);
    if (single.includes(w[i])) out.push(w[i]);
    else if (pair.includes(w[i]) && i + 1 < w.length) { if (fits(w[i], w[i + 1])) out.push(w[i], w[i + 1]); i++; }
    else if (v !== undefined && pair.includes(flag) && plain(w[i]) && fits(flag, v)) out.push(w[i]);
  }
  return out;
}

// How each agent's command line names the session it resumes.
const RESUMED = {
  claude: "--resume\\s+", codex: "\\bresume\\s+", agy: "(?<!\\S)(?:--conversation|--resume|-r)(?:=|\\s+)",
  pi: "(?<!\\S)--session(?:=|\\s+)", omp: "(?<!\\S)(?:--resume|-r|--session|--restore)(?:=|\\s+)",
};

export function resumeArgv(agent) {
  const flags = keptFlags(agent.kind, agent.args);
  const claude = agent.account ? ["cswap", "run", agent.account, "--share-history", "--"] : ["claude"];
  return agent.kind === "claude" ? [...claude, "--resume", agent.session, ...flags]
    : agent.kind === "agy" ? ["agy", "--conversation", agent.session, ...flags]
    : agent.kind === "pi" ? ["pi", "--session", agent.session, ...flags]
    : agent.kind === "omp" ? ["omp", "--resume", agent.session, ...flags]
    : ["codex", "resume", ...flags, agent.session];
}
export const resumeLine = (agent) => resumeArgv(agent).map(q).join(" ");

// How to start a terminal that has ended again: { argv, cwd, note }. `note` says what
// didn't come back; the terminal's own labels and name come back only without one.
export function plan(pane, info) {
  const agent = info?.agent ?? null;
  const root = info?.root ?? (Array.isArray(info?.argv) ? info.argv.join(" ") : "");
  const shell = shellOf(root);
  const cwd = pane.cwd ?? info?.cwd ?? null;
  const login = (line) => ["sh", "-c", 'exec "${SHELL:-/bin/sh}" -lic "$0"', line];
  if (agent?.session) {
    const line = resumeLine(agent), at = agent.cwd ?? cwd;
    if (shell) return { argv: [shell, "-lic", `${line}; exec ${q(shell)} -l`], cwd: at, note: null };
    return { argv: login(agent.depth === 0 ? `exec ${line}` : `${line}; exec "$SHELL" -l`), cwd: at, note: null };
  }
  const lost = pane.agent ? `${clean(pane.title) || "Its agent"}: no session found to resume (it may have run over ssh); start it again by hand.` : null;
  if (shell) return { argv: [shell, "-l"], cwd, note: lost };
  if (!root) return { argv: ["sh", "-c", 'exec "${SHELL:-/bin/sh}" -l'], cwd, note: lost }; // nothing was learned about it
  return { argv: ["sh", "-c", 'exec "${SHELL:-/bin/sh}" -l'], cwd, note: `Not started again: ${root}` };
}

// How to start again a pane hcs attached a shell on another machine to (settle: info.hcs, what
// ran there): a terminal here, in the pane's folder, whose login shell opens one there again
// through hcs-open, in the folder it ran in, with the agent's session resumed when one was found,
// and stays after it, as after hcs. home: this computer's home (where hcs-open is).
export function planHcs(pane, hcs, home) {
  const agent = hcs?.agent?.session ? hcs.agent : null;
  const lost = !agent && pane.agent ? `${clean(pane.title) || "Its agent"}: no session found to resume on ${hcs.machine}; start it again by hand.` : null;
  // Its labels there only when it really comes back (as start() does here).
  const opts = lost ? [] : Object.entries(hcs.labels ?? {}).filter(([k, v]) => THERE.includes(k) && v).flatMap(([k, v]) => ["--label", `${k}=${v}`]);
  const open = hcsOpen(home, hcs.machine, agent?.cwd ?? hcs.cwd ?? null, agent ? resumeArgv(agent) : [], opts);
  return { argv: ["sh", "-c", 'exec "${SHELL:-/bin/sh}" -lic "$0"', `${open.map(q).join(" ")}; exec "$SHELL" -l`], cwd: pane.cwd ?? null, note: lost };
}

/** The agent a terminal ran as its own program ("claude", "codex", "agy", "pi" or "omp"), also through a
 *  shell's command line (`zsh -lic 'claude …'`, this file's `sh -c … 'exec claude …'`); else
 *  null: a shell, ssh, idev, where the agent ran inside something that outlives it, or elsewhere.
 *  `cswap run …` becomes the claude it starts. */
export function ownAgent(argv) {
  if (!Array.isArray(argv) || !argv.length) return null;
  const agent = ([w, next]) => {
    const name = base(w) === "cswap" && next === "run" ? "claude" : base(w);
    return ["claude", "codex", "agy", "pi", "omp"].includes(name) ? name : null;
  };
  if (agent(argv)) return agent(argv);
  if (!SHELLS.has(base(argv[0]))) return null;
  for (const a of argv.slice(1)) {
    if (String(a).startsWith("-")) continue;
    const w = words(a);
    const found = agent(w[0] === "exec" ? w.slice(1) : w);
    if (found) return found;
  }
  return null;
}

/** A live terminal (not `except`) whose agent runs this session again, by its hook's label
 *  note.session; a label left behind by an agent that exited back to its shell doesn't count. */
export function runningAs(terminals, session, except = null) {
  if (!session) return null;
  return (terminals ?? []).find((t) => t.state === "live" && t.address !== except
    && t.labels?.["note.session"] === session && Boolean(t.program?.agent || t.report)) ?? null;
}

/** What the bar knows of an agent's pane while it shows (main.js keeps one per agent pane, to
 *  have it once the pane has gone): pane p of tab t in space s. */
export function paneSnap(p, s, t) {
  return {
    terminal: p.terminal, title: p.title ?? "", cwd: p.cwd ?? null, app: p.app ?? null,
    machine: s.machine ?? null,
    space: { id: s.id, name: s.name, named: s.named, index: s.index },
    tab: { id: t.id, name: t.name, named: t.named, index: t.index },
  };
}

/** The record for an agent whose pane went because it ended by itself (Ctrl+C, /exit, a crash),
 *  from its pane as last seen (paneSnap) and hc's record of the terminal since (`hc get --json`:
 *  state, reason, argv, labels): ⌘⇧W resumes the session the agent-note hook labelled
 *  (note.session) in its folder (note.cwd). null when it shouldn't come back that way: still
 *  running (parked, moved), killed, not the terminal's own program, its conversation on another
 *  host (note.host: a compute node behind ssh), no session known, or a login node.
 *  gone: its tab went with it. snap.layout: its tab's splits while it was in them (lastLayout). */
export function exitRecord(snap, d, now = Date.now(), gone = false) {
  if (!snap?.terminal || !d || d.state === "live" || !ENDED.has(d.reason)) return null;
  if (NO_AGENTS.includes(snap.machine ?? "")) return null;
  const argv = Array.isArray(d.argv) ? d.argv.map(String) : [];
  const kind = ownAgent(argv);
  if (!kind) return null;
  const labels = d.labels && typeof d.labels === "object" ? d.labels : {};
  if (labels["note.host"]) return null;
  // Without the hook's label, the session it was started to resume (not a fork: that is a new one).
  const line = argv.join(" ");
  const resumed = /--fork-session\b/.test(line) ? null : (line.match(new RegExp(`${RESUMED[kind]}(${UUID.source})`)) ?? [])[1] ?? null;
  const session = String(labels["note.session"] ?? "").match(UUID)?.[0] ?? resumed;
  if (!session) return null;
  const account = line.match(/(?:^|[\s/])cswap run (\d+)\s/)?.[1] ?? null; // the one it was started as
  const cwd = labels["note.cwd"] || d.cwd || snap.cwd || null;
  const t = snap.terminal;
  return {
    kind: gone ? "tab" : "pane", at: now, until: now, agent: true, end: false, expired: true, exited: true,
    machine: snap.machine ?? null, space: snap.space, tab: snap.tab, layout: gone ? null : snap.layout ?? null,
    panes: [{ terminal: t, cwd, title: snap.title ?? "", agent: true, focused: true, back: false }],
    info: { [t]: { argv, name: d.name ?? null, labels, cwd, root: null, agent: { kind, depth: 0, args: line, session, cwd, ...(account && { account }) } } },
  };
}

export class Reopener {
  // h: the herdr functions it uses, and core (a call to herdr-core: main.js coreCall); store:
  // get/set strings (the mod copy's localStorage).
  constructor(h, store) {
    this.h = h;
    this.store = store;
    this.docs = new Map(); // machine -> its layout document as last read
    this.looked = new Map(); // machine -> what look() saw of its split tabs
    this.closed = [];
    try {
      const v = JSON.parse(store.get("closed") ?? "[]");
      if (Array.isArray(v)) this.closed = v;
    } catch {}
  }

  save() {
    try { this.store.set("closed", JSON.stringify(this.closed)); } catch {}
  }

  spaceOf(tab) {
    return this.h.spaces().find((s) => s.tabs.some((t) => t.id === tab)) ?? null;
  }

  ready(machine) {
    const m = this.h.machines().find((x) => (x.name ?? null) === machine);
    return machine === null ? !m || m.layout === "ready" : m?.layout === "ready";
  }

  // A machine's layout document, { value, version }; null when it can't be read.
  async read(machine) {
    let got = null;
    try { got = (await this.h.core("doc.get", { name: DOC, ...(machine ? { on: machine } : {}) }))?.result ?? null; } catch {}
    if (got) this.docs.set(machine ?? null, got.value);
    return got;
  }

  // A tab's layout (layoutdoc.js tabLayout) in its machine's document as last read.
  lastLayout(machine, id) {
    return tabLayout(this.docs.get(machine ?? null), local(id));
  }

  // Every render: has the documents with split tabs that hold an agent read again when such a tab
  // changes, so that the place of an agent's pane is known when it goes by itself. Herdr says
  // nothing of a dragged divider, so a move of focus in such a tab counts as a change too.
  look(cx) {
    const f = this.h.focused(), all = this.h.panes(), was = this.looked;
    this.looked = new Map();
    for (const s of this.h.spaces()) for (const t of s.tabs ?? []) {
      const mine = all.filter((p) => p.tab === t.id);
      if (mine.length < 2 || !mine.some((p) => p.terminal && (p.app || p.program?.agent))) continue;
      const now = [t.id, s.named && s.name, t.named && t.name, f?.tab === t.id && f.pane, ...mine.map((p) => p.pane)];
      this.looked.set(s.machine ?? null, `${this.looked.get(s.machine ?? null) ?? ""}${JSON.stringify(now)}`);
    }
    for (const [machine, now] of this.looked) if (now !== was.get(machine)) cx.spawn(async (cx) => {
      await cx.sleep(300); // several changes in a row: read once, after the last
      if (this.looked.get(machine) === now) await this.read(machine);
    });
  }

  // ⌘W: the focused pane when its tab has other panes, else the whole tab (the space goes
  // with its last tab). `id` names a tab (the tab's ×) or a pane instead.
  // back: the workers among its terminals (main.js); end: "End all"; to: the
  // name of the one that started the workers, for the toast. In a split tab, a promise: done once
  // the panes have gone, so the next ⌘W, or a ⌘⇧W at once, finds them gone.
  close(cx, id, { back = new Set(), end = false, to = null } = {}) {
    const all = this.h.panes();
    let pane = all.find((p) => p.pane === id) ?? null, tabId = pane?.tab ?? id;
    if (!id) {
      const f = this.h.focused();
      tabId = f?.tab ?? null;
      const mine = all.filter((p) => p.tab === tabId);
      if (mine.length > 1) pane = mine.find((p) => p.pane === f?.pane) ?? null;
    }
    const space = this.spaceOf(tabId);
    const tab = space?.tabs.find((t) => t.id === tabId);
    if (!tab) {
      this.h.run("tab.close", tabId ? { id: tabId } : {});
      return;
    }
    if (pane && !pane.terminal) {
      this.h.run("pane.close", { pane: pane.pane }); // a mod pane: nothing to park
      return;
    }
    const inTab = all.filter((p) => p.tab === tab.id);
    const terms = pane ? [pane] : inTab.filter((p) => p.terminal);
    if (!terms.length) {
      this.h.run("tab.close", { id: tab.id });
      return;
    }
    const isAgent = (p) => Boolean(p.program?.agent || p.app);
    const ending = terms.filter((p) => !back.has(p.terminal));
    const agent = ending.some(isAgent);
    const now = Date.now();
    const rec = {
      kind: pane ? "pane" : "tab",
      at: now, until: now + (agent ? AGENT_GRACE : OTHER_GRACE), agent, end: Boolean(end),
      machine: space.machine ?? null,
      space: { id: space.id, name: space.name, named: space.named, index: space.index },
      tab: { id: tab.id, name: tab.name, named: tab.named, index: tab.index },
      panes: terms.map((p) => ({ terminal: p.terminal, cwd: p.cwd ?? null, title: p.title ?? "", agent: isAgent(p), focused: Boolean(p.focused), back: back.has(p.terminal) })),
      info: {},
    };
    const n = end ? descendants(this.h.terminals(), ending.map((p) => p.terminal)).length : 0;
    const park = (cx) => {
      for (const p of terms) this.h.run("terminal.park", { terminal: p.terminal });
      this.closed.push(rec);
      this.prune();
      this.save();
      if (!ending.length) this.h.notify({ title: to ? `Sent “${title(rec)}” back to ${to}` : `“${title(rec)}” keeps running`, body: "⌘⇧W or ⌘⇧T shows it again.", timeout: 4000 });
      else if (n) this.h.notify({ title: `Closed “${title(rec)}”`, body: `⌘⇧W or ⌘⇧T reopens it. It and its ${n === 1 ? "worker" : `${n} workers`} end in ${agent ? "10 minutes" : "a minute"}.`, timeout: 5000 });
      else if (agent) this.h.notify({ title: `Closed “${title(rec)}”`, body: "⌘⇧W or ⌘⇧T reopens it. Its agent keeps running for 10 minutes.", timeout: 4000 });
      cx.spawn(async (cx) => this.settle(cx, rec, !pane && inTab.length > terms.length));
    };
    if (inTab.length < 2) return park(cx);
    return new Promise((done) => cx.spawn(async (cx) => {
      try {
        // Where they are, read before they go. A machine slow to answer doesn't hold ⌘W up: after
        // half a second, its last document read will do.
        await Promise.race([this.read(rec.machine), cx.sleep(500)]);
        rec.layout = this.lastLayout(rec.machine, tab.id);
        park(cx);
        const going = () => this.h.panes().some((p) => p.terminal && terms.some((x) => x.terminal === p.terminal));
        for (let i = 0; i < 40 && going(); i++) await cx.sleep(25);
      } finally {
        done();
      }
    }));
  }

  // An agent that ended by itself (exitRecord, from main.js): ⌘⇧W resumes it.
  exited(rec) {
    this.closed.push(rec);
    this.prune();
    this.save();
    this.h.notify({ title: `“${title(rec)}” exited`, body: "⌘⇧W or ⌘⇧T resumes it.", timeout: 4000 });
  }

  // After ⌘W: drop terminals whose pane didn't go (parking failed), close what is left of
  // the tab (mod panes), then note how each terminal could start again once it has ended.
  async settle(cx, rec, mods) {
    const addrs = new Set(rec.panes.map((p) => p.terminal));
    const shown = () => new Set(this.h.panes().map((p) => p.terminal).filter((t) => addrs.has(t)));
    for (let i = 0; i < 50 && shown().size; i++) await cx.sleep(200);
    const stuck = shown();
    if (stuck.size) {
      rec.panes = rec.panes.filter((p) => !stuck.has(p.terminal));
      if (!rec.panes.length) this.closed = this.closed.filter((r) => r !== rec);
      this.save();
      if (!rec.panes.length) return;
    }
    // Not when ⌘⇧T already brought them back into it.
    if (mods && this.closed.includes(rec) && this.spaceOf(rec.tab.id)) this.h.run("tab.close", { id: rec.tab.id, confirmed: true });
    for (const p of rec.panes) {
      try {
        const d = JSON.parse((await this.h.hc(["get", p.terminal, "--json"])).stdout || "{}");
        const info = { argv: d.argv ?? null, name: d.name ?? null, labels: d.labels ?? {}, cwd: d.cwd ?? null, root: null, agent: null };
        if (d.pid) {
          const r = await this.h.exec("sh", ["-c", CAPTURE, "sh", String(d.pid)], { on: rec.machine, timeout: 20000 });
          Object.assign(info, parseCapture(r.stdout, d.labels?.["note.session"] ?? null));
        }
        // A pane hcs attached a shell on another machine to: what runs there, read there. Only for
        // a terminal on this computer, where hcs-open is.
        const shows = rec.machine ? null : attachedOf(p.terminal, this.h.terminals());
        if (shows?.machine) {
          const e = JSON.parse((await this.h.hc(["get", shows.address, "--json"])).stdout || "{}");
          const hcs = { machine: shows.machine, cwd: shows.cwd ?? null, labels: e.labels ?? {}, root: null, agent: null };
          if (e.pid) {
            const r = await this.h.exec("sh", ["-c", CAPTURE, "sh", String(e.pid)], { on: shows.machine, timeout: 20000 });
            Object.assign(hcs, parseCapture(r.stdout, e.labels?.["note.session"] ?? null));
          }
          info.hcs = hcs;
        }
        rec.info[p.terminal] = info;
      } catch (err) {
        console.log("my-tabs reopen: capture", p.terminal, String(err?.message ?? err));
      }
    }
    this.save();
  }

  // ⌘⇧W: bring back the most recently closed pane or tab.
  async reopen(cx) {
    this.prune();
    const rec = this.closed.pop();
    this.save();
    if (!rec) {
      this.h.notify({ title: "Nothing to reopen", timeout: 2500 });
      return;
    }
    if (!this.ready(rec.machine)) {
      this.closed.push(rec);
      this.save();
      this.h.notify({ title: `${rec.machine} isn't connected`, body: "⌘⇧W again once it is.", level: "warning", timeout: 5000 });
      return;
    }
    const had = {
      space: this.h.spaces().some((s) => s.id === rec.space.id),
      tab: Boolean(this.spaceOf(rec.tab.id)),
    };
    const live = new Map(this.h.terminals().map((t) => [t.address, t]));
    const shown = new Set(this.h.panes().map((p) => p.terminal).filter(Boolean));
    // A pane hcs attached that must start again needs its other machine too.
    const off = rec.panes.filter((p) => !shown.has(p.terminal) && live.get(p.terminal)?.state !== "live")
      .map((p) => rec.info?.[p.terminal]?.hcs?.machine).find((m) => m && !this.ready(m));
    if (off) {
      this.closed.push(rec);
      this.save();
      this.h.notify({ title: `${off} isn't connected`, body: "⌘⇧W again once it is.", level: "warning", timeout: 5000 });
      return;
    }
    const notes = [];
    const back = {}; // closed terminal -> the one that shows it again
    const twins = []; // agents whose session already runs again in another terminal
    for (const p of rec.panes) {
      if (shown.has(p.terminal)) continue; // already shown again some other way
      if (live.get(p.terminal)?.state === "live" && (await this.runs(p.terminal))) { back[p.terminal] = p.terminal; continue; }
      const info = rec.info?.[p.terminal] ?? null;
      const twin = runningAs(this.h.terminals(), (info?.hcs ?? info)?.agent?.session, p.terminal);
      if (twin) { twins.push(twin); continue; }
      const how = info?.hcs ? planHcs(p, info.hcs, this.h.home()) : plan(p, info);
      const address = await this.start(rec, info, how);
      if (address) {
        back[p.terminal] = address;
        // Panes closed before this one find it beside them by the terminal it has now.
        for (const r of this.closed) if (r.machine === rec.machine) renameTerminal(r.layout, local(p.terminal), local(address));
        if (how.note) notes.push(how.note);
      }
    }
    this.save();
    if (twins.length) notes.push(`Already running: ${twins.map((t) => t.name || t.address).join(", ")}. Not started twice.`);
    if (!Object.keys(back).length) {
      if (twins.length) {
        this.h.run("agent.focus", { terminal: twins[0].address });
        this.h.notify({ title: `“${title(rec)}” is already running`, body: "Its session runs again in another terminal: that one is shown.", timeout: 5000 });
        return;
      }
      this.h.notify({ title: `Couldn't reopen “${title(rec)}”`, level: "warning", timeout: 5000 });
      return;
    }
    await this.show(cx, rec, back);
    await this.arrange(cx, rec, had, back);
    if (notes.length) this.h.notify({ title: `Reopened “${title(rec)}”`, body: notes.join("\n"), level: "warning", timeout: 12000 });
  }

  // Whether a terminal still runs, as its core says now (terminals() can be a moment behind).
  async runs(terminal) {
    try { return JSON.parse((await this.h.hc(["get", terminal, "--json"])).stdout || "{}").state === "live"; } catch { return false; }
  }

  // Shows terminals in the closed tab again. First each goes back to its place in the tab's
  // splits, in one write to the machine's layout (layoutdoc.js restoreLayout): the screen goes
  // straight to the result. Then its labels, which name the tab and space it's in, and hc's keep,
  // which Herdr gives every pane. By the labels Herdr shows a terminal its layout doesn't have,
  // beside the tab's last pane or in a new tab: so do these when they have no place noted, or it
  // couldn't be written. Labelled before Herdr has read the write (up to 5 s), they would get such
  // a place first, and a notice that the layout changed elsewhere.
  async show(cx, rec, back) {
    const closed = new Map(Object.entries(back).map(([was, now]) => [local(was), local(now)]));
    for (let i = 0; rec.layout && i < 3; i++) {
      const got = await this.read(rec.machine);
      const value = got && restoreLayout(got.value, rec.layout, closed);
      if (!value) break;
      const set = await this.h.core("doc.set", { name: DOC, value, version: got.version, ...(rec.machine ? { on: rec.machine } : {}) }).catch(() => null);
      if (set?.error?.data?.kind === "conflict") continue; // someone else wrote meanwhile: again, from what's there now
      const shown = () => { const now = this.h.panes().map((p) => p.terminal); return Object.values(back).every((t) => now.includes(t)); };
      for (let j = 0; set?.result && j < 200 && !shown(); j++) await cx.sleep(25);
      break;
    }
    const space = local((this.spaceOf(rec.tab.id) ?? rec.space).id); // the tab may be in another one by now
    await Promise.all(Object.values(back).map(async (t) => {
      try {
        await this.h.hc(["label", t, `herdr.space=${space}`, `herdr.tab=${local(rec.tab.id)}`]);
        await this.h.hc(["keep", t]);
      } catch (err) {
        console.log("my-tabs reopen: show", t, String(err?.message ?? err));
      }
    }));
  }

  // A new terminal for one that has ended; show() puts it in the closed tab. Its address, or null
  // when it couldn't start.
  async start(rec, info, how) {
    const m = rec.machine;
    const own = !how.note; // its labels and name only when it really comes back
    const taken = info?.name && this.h.terminals().some((t) => t.state === "live" && t.name === info.name && machineOf(t.address) === m);
    // Its own labels, and its pin in the Agents list; not where Herdr showed it (show sets that).
    const labels = own ? Object.entries(info?.labels ?? {}).filter(([k]) => (!k.startsWith("herdr.") || k === "herdr.pinned") && k !== "where") : [];
    const args = ["run", "--bg", "--no-parent", ...(m ? ["--on", m] : []),
      ...labels.flatMap(([k, v]) => ["--label", `${k}=${v}`]),
      ...(own && info?.name && !taken ? ["--name", info.name] : [])];
    let r = await this.h.hc([...args, ...(how.cwd ? ["--cwd", how.cwd] : []), "--", ...how.argv]);
    if (r.code !== 0 && how.cwd) r = await this.h.hc([...args, "--", ...how.argv]); // its folder is gone
    let address = null;
    if (r.code === 0) try { address = JSON.parse(r.stdout).address ?? null; } catch {}
    if (!address) console.log("my-tabs reopen: start", r.stderr || r.stdout);
    return address;
  }

  // Once it shows again: the space's name and place if the space had gone, the tab's if the
  // tab had, then select the tab and focus the closed pane (for a tab, the one with focus).
  async arrange(cx, rec, had, back) {
    const id = rec.tab.id;
    for (let i = 0; i < 60 && !this.spaceOf(id); i++) await cx.sleep(150);
    const s = this.spaceOf(id);
    if (!s) return;
    if (!had.space) {
      if (rec.space.named && !s.named) this.h.run("space.rename", { id: s.id, name: rec.space.name });
      if (s.index !== rec.space.index) this.h.run("space.move", { id: s.id, index: Math.min(rec.space.index, this.h.spaces().length) });
    }
    const t = s.tabs.find((x) => x.id === id);
    if (!had.tab && t) {
      if (rec.tab.named && !t.named) this.h.run("tab.rename", { id, name: rec.tab.name });
      if (t.index !== rec.tab.index) this.h.run("tab.move", { id, index: Math.min(rec.tab.index, s.tabs.length) });
    }
    this.h.run("space.select", { id: s.id });
    this.h.run("tab.select", { id });
    const f = rec.kind === "pane" ? rec.panes[0] : rec.panes.find((p) => p.focused);
    const target = f && back[f.terminal];
    if (!target) return;
    for (let i = 0; i < 20 && !this.h.panes().some((p) => p.terminal === target); i++) await cx.sleep(150);
    // A zoomed pane there would hand its zoom to the one that gets focus: the splits show instead.
    const zoomed = this.h.panes().find((p) => p.tab === id && p.zoomed);
    if (zoomed) this.h.run("pane.zoom", { pane: zoomed.pane });
    if (this.h.panes().some((p) => p.terminal === target)) this.h.run("pane.focus", { terminal: target });
  }

  // End a closed tab's terminals that are still parked. False when its machine's terminals
  // can't be seen yet (not connected, still loading): try again later.
  expire(rec) {
    const list = this.h.terminals().filter((t) => machineOf(t.address) === rec.machine);
    if (!this.ready(rec.machine) || !list.length) return false;
    const shown = new Set(this.h.panes().map((p) => p.terminal).filter(Boolean));
    const ends = [];
    for (const p of rec.panes) {
      if (p.back) continue; // a worker: it runs on under its parent
      const t = list.find((x) => x.address === p.terminal);
      if (t?.state === "live" && !shown.has(p.terminal) && !t.labels?.["herdr.space"]) ends.push(p.terminal);
    }
    // "End all": what runs under them ends first, while their parent links hold.
    // Through hc: Herdr's terminal.kill also ends the terminal's children, even those started
    // with --outlive-parent (a manager's workers, meant to outlive it); hc's kill keeps them.
    const under = rec.end ? descendants(this.h.terminals(), ends) : [];
    (async () => {
      if (under.length) await endEach(under, this.h.hc, this.h.notify);
      for (const a of ends) this.h.hc(["kill", a]).catch(() => {});
    })().catch(() => {});
    rec.expired = true;
    return true;
  }

  // Every 15 s: end parked terminals whose grace has passed. One that has the keyboard (a
  // peek over the tab, where the person can still talk to it) gets another grace period.
  sweep() {
    const now = Date.now();
    const f = this.h.focused();
    let changed = false;
    for (const rec of this.closed) {
      if (rec.expired || now < rec.until) continue;
      if (f && rec.panes.some((p) => !p.back && (p.terminal === f.terminal || p.terminal === f.shown))) {
        rec.until = now + (rec.agent ? AGENT_GRACE : OTHER_GRACE);
        changed = true;
        continue;
      }
      if (this.expire(rec)) changed = true;
    }
    if (this.prune() || changed) this.save();
  }

  // Keep the last KEEP closed panes and tabs from the last day; a dropped one's parked
  // terminals end.
  prune() {
    const now = Date.now();
    const keep = this.closed.filter((r) => now - r.at < MAX_AGE).slice(-KEEP);
    if (keep.length === this.closed.length) return false;
    for (const r of this.closed) if (!keep.includes(r) && !r.expired) this.expire(r);
    this.closed = keep;
    return true;
  }
}
