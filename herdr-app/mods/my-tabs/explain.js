// my-tabs: Explain in codex / agy / pi / omp (the pane menu, mods/my-menu). The text selected in a
// pane that shows Claude Code goes to a new Codex, agy, Pi or omp, shown in a peek, whose first
// message names the session to read and quotes the text. Pure; main.js (explain) starts it.

// `Read gpu1/t5 session, named api-fix. explain "…"`: the agent finds the session by its address
// (the hc-find skill). name: null for a session without one.
export const promptFor = (address, name, text) => `Read ${address} session${name ? `, named ${name}` : ""}. explain "${text}"`;

// hc's names for terminals: at most 32 of a-z 0-9 - _ . , cut here where a word ends.
const HC_MAX = 32;
function hcName(name, max) {
  const s = name.toLowerCase().replace(/[^a-z0-9_.]+/g, "-").replace(/-+$/, "");
  return s.length <= max ? s : s.slice(0, max + 1).replace(/-[^-]*$/, "");
}

// The new session's name, "explain-<the session's>", and hc's for its terminal, which the Agents list
// shows and no live terminal may have already; the next one for the same session ends in "-2".
export function namesFor(source, taken) {
  for (let n = 1; ; n++) {
    const end = n > 1 ? `-${n}` : "";
    const hc = hcName(`explain-${source}`, HC_MAX - end.length) + end;
    if (!taken.has(hc)) return { session: `explain-${source}${end}`, hc };
  }
}

// Each agent with its first message. Codex runs its session itself (--no-daemon: the agent-note hook
// then knows its terminal) and skips its check for a newer Codex, a menu that would hold the message
// back (as my-pane's Fork). agy takes a first message only after -i, and reads the session without
// asking in its auto mode (as hc-workers starts it). Pi and omp take it as it is, and ask before no
// tool (their agent-note extension names the session).
export const AGENTS = {
  codex: (prompt) => ["codex", "--no-daemon", "-c", "check_for_update_on_startup=false", prompt],
  agy: (prompt) => ["agy", "--mode", "auto", "-i", prompt],
  pi: (prompt) => ["pi", prompt],
  omp: (prompt) => ["omp", prompt],
};

// A program through the machine's login shell, as Herdr starts an agent. The terminal ends with it,
// unless it failed: then the shell stays, and the peek shows why.
export const loginArgv = (argv) =>
  ["sh", "-c", `exec "\${SHELL:-/bin/sh}" -lic '"$@" || exec "$0" -li' "\${SHELL:-/bin/sh}" "$@"`, "sh", ...argv];

// The host a pane's Claude runs on when the pane only shows it, a cluster's compute node reached
// through ssh or idev (the agent-note hook's labels), and its folder there; else null. An agent for it
// starts there too: on a login node agents hang or get killed. As my-pane fork.js noted.
const HOST = /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/;
export function nodeOf(labels) {
  const host = String(labels?.["note.host"] ?? "");
  return HOST.test(host) ? { host, cwd: labels["note.cwd"] || null } : null;
}

// argv on that host, from its login node: my-pane fork.js remoteArgv.
const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
export function nodeArgv({ host, cwd }, argv) {
  const start = `${cwd ? `cd ${sq(cwd)} && ` : ""}exec ${argv.map(sq).join(" ")}`;
  const ssh = `exec ssh -t -o StrictHostKeyChecking=accept-new "$1" "HC_TERMINAL_ID=$HC_TERMINAL_ID HC_VIA=$(hostname -s) bash -lic $2"`;
  return ["/bin/sh", "-c", ssh, "sh", host, sq(start)];
}
