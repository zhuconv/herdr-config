// my-pane: Fork, a copy of the conversation a pane shows, started beside it: Claude Code's, Codex's
// or Antigravity's (agy), each by the agent's own way to branch off a conversation that runs
// elsewhere, so the two never share one:
// - Claude: `claude --resume <session> --fork-session -n "<name> (fork)"`.
// - Codex: `codex fork <thread>`, which copies the thread's name too; `/rename <name> (fork)` is
//   typed into the copy once its box shows.
// - agy: `agy --conversation <id>` opens the conversation itself, then `/fork` typed into it moves
//   it to a copy, as agy advises ("Conversation already open … Use /fork to continue here
//   separately"), and `/rename <name> (fork)` names the copy. Nothing is renamed before agy says
//   "Forked conversation.": until then the copy still shows the conversation itself.
// The copy keeps the flags that set how the session runs: model, permissions, sandbox, a session's
// own settings (my-tabs reopen.js keeps the same when an agent starts again).
// Claude's session comes from Claude Code's own records (FIND), Codex's and agy's from the labels
// the hook (agent-plugin/shared/agent-note) puts on the pane. A conversation the pane only shows,
// running on another host (a cluster compute node, reached through ssh or idev), is copied on
// that host: see noted and remoteArgv.
// Pure but FIND, a shell script for exec (node test: .dev/test/fork.test.mjs).

// The agent a pane shows, by what the agent reports (OSC 7501 `app`, which reaches the pane through
// ssh too), else by the pane's program: "claude", "codex", "agy" or null.
export function agentOf(p) {
  const app = String(p?.app ?? "").toLowerCase();
  if (app.includes("claude")) return "claude";
  if (app.includes("codex")) return "codex";
  if (app.includes("antigravity")) return "agy";
  const key = p?.program?.key;
  return key === "claude" ? "claude" : key === "codex" ? "codex" : key === "antigravity" ? "agy" : null;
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

// Claude Code's own records, printed one per line on the pane's machine. $1: the foreground
// process; $2: what `claude attach` was given, or ""; $3: a session id, or "". Claude itself: its
// entry in ~/.claude/sessions/<pid>.json (every running session's, kept by Claude: the session it
// shows now, its folder and name). A background session: its job's state.json, found by the start
// of its id (each job folder is named by the id's first 8 characters), or all of them for a name.
// A session id: each entry in ~/.claude/sessions/ that holds it (a cluster's nodes share the home,
// so the login node sees the entry of a Claude on a compute node, and old ones from earlier nodes).
// JSON keeps newlines inside strings escaped, so dropping the file's own makes it one line.
export const FIND = String.raw`c="$HOME/.claude" s=$3
if [ -n "$s" ]; then
  set -- "$c"/sessions/*.json
elif [ -z "$2" ]; then
  set -- "$c/sessions/$1.json"
else
  case $2 in
    *[!0-9a-fA-F-]*) set -- "$c"/jobs/*/state.json ;;
    *) set -- "$c"/jobs/"$(printf '%.8s' "$2")"*/state.json ;;
  esac
fi
for f in "$@"; do
  [ -f "$f" ] && { [ -z "$s" ] || grep -qF -- "$s" "$f"; } && { tr -d '\n' < "$f"; echo; }
done
exit 0`;

const isId = (s) => /^[0-9a-f-]{4,}$/i.test(s);

// FIND's output → { session, cwd, name } (null: none). For `claude attach <x>` (or a session id):
// the record whose session id starts with x, or that is named x; the latest one when several fit.
export function pick(out, attach) {
  const recs = [];
  for (const line of String(out ?? "").split("\n")) {
    let r = null;
    try { r = JSON.parse(line); } catch {}
    if (r && typeof r === "object" && typeof r.sessionId === "string" && r.sessionId) recs.push(r);
  }
  const fits = attach ? recs.filter((r) => (isId(attach) ? r.sessionId.startsWith(attach) : r.name === attach)) : recs.slice(0, 1);
  const when = (r) => (typeof r.updatedAt === "number" ? r.updatedAt : Date.parse(r.updatedAt) || Number(r.updatedAt) || 0);
  const r = fits.reduce((a, b) => (a && when(a) >= when(b) ? a : b), null);
  if (!r) return null;
  return { session: r.sessionId, cwd: typeof r.cwd === "string" && r.cwd ? r.cwd : null, name: String(r.name ?? "").trim() || null };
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

// The command that starts the copy: { kind, session, name, flags } → argv. Claude's copy is named
// as it starts (unnamed, it would take the session's own name); Codex's and agy's once they run
// (forkSteps). Codex's runs its session itself (--no-daemon), so the hook labels its pane and the
// copy can be forked in turn.
export function forkArgv(found) {
  const flags = found.flags ?? [];
  if (found.kind === "codex") return ["codex", "fork", "--no-daemon", ...flags, found.session];
  if (found.kind === "agy") return ["agy", "--conversation", found.session, ...flags];
  const name = forkName(found.name);
  return ["claude", "--resume", found.session, "--fork-session", ...(name ? ["-n", name] : []), ...flags];
}

// What is typed into the copy once it runs, in order, each once its box shows empty: agy's /fork,
// then the copy's name for Codex and agy (none without a name to give). `took` says how a line
// shows it took: "forked" (agy answers "Forked conversation."), "named" (the copy's title, or
// agy's answer, shows the name).
export function forkSteps(kind, name) {
  const fork = forkName(name);
  const rename = fork && kind !== "claude" ? [{ line: `/rename ${fork}`, took: "named", name: fork }] : [];
  return kind === "agy" ? [{ line: "/fork", took: "forked" }, ...rename] : rename;
}

/** A border of an agent's box; Claude's top one may carry the session's name: "──── api-fix ─". */
const RULE = /^\s*─{4,}.*─\s*$/;

/** What Claude's or agy's input box holds on this screen, without its ❯ or > (as my-tabs
 *  rename.js reads it): the lines between the last two rules, the first starting with ❯ or >.
 *  null when no box shows (a menu, a dialog). */
export function boxOf(screen) {
  const lines = String(screen ?? "").split("\n");
  const rules = [];
  for (let i = lines.length - 1; i >= 0 && rules.length < 2; i--) if (RULE.test(lines[i])) rules.push(i);
  if (rules.length < 2) return null;
  const inner = lines.slice(rules[1] + 1, rules[0]);
  if (!/^\s*[❯>]/.test(inner[0] ?? "")) return null;
  return inner.join("\n").replace(/^\s*[❯>]\s?/, "");
}

/** What an empty Codex box shows (agent-note's CODEX_HINTS). */
const CODEX_HINTS = ["Ask Codex to do anything", "Ask a follow-up question"];

/** Whether the agent's box shows on this screen and holds nothing, so a line typed now is the
 *  only thing sent. An empty box may show a hint: agy's mode ("Auto mode: … (shift+tab to
 *  cycle)"), Claude's example (`Try "…"`), Codex's CODEX_HINTS. Codex's box is its last › line
 *  among the screen's last lines (a dialog or menu hides it, and marks its rows with › too). */
export function boxReady(kind, screen) {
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

/** How many times agy's answer to /fork shows on this screen. */
export function forks(screen) {
  return String(screen ?? "").split("\n").filter((l) => /^\s*(?:⎿\s*)?Forked conversation\b/.test(l)).length;
}

/** Whether agy's answer to a /rename on this screen gave this name. */
export function renamedTo(screen, name) {
  return String(screen ?? "").split("\n").some((l) => l.replace(/^\s*(?:⎿\s*)?/, "").trimEnd() === `Conversation renamed to: ${name}`);
}

const ID = /^[0-9a-f][0-9a-f-]{7,}$/i;
const HOST = /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/;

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
