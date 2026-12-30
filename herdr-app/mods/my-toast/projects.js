// A copy of mods/my-projects/model.js, made by build.sh: a mod can't import outside its folder. Edit that file, not this one.
// my-projects: the part that needs nothing from Herdr, so node can test it.
//
// A project is a list of directories, each a machine and a path. A conversation (an
// agent's terminal) belongs to the project holding the directory it runs in, or the
// nearest parent of it on the same machine; else it is Unsorted. Inside a group,
// conversations sit in pills, one per directory they run in.
//
// The state: { projects: [{ name, dirs: [key] }], loose: [key] }. `loose`: directories
// kept in Unsorted although a parent of theirs is in a project.

// Herdr's own avatar hues, as the shipped Spaces list draws them.
export const COLORS = ["#22a99a", "#e3814f", "#5b8def", "#8b7cf6", "#3fae6a", "#d9649a"];
export const COLOR_NAMES = ["Teal", "Orange", "Blue", "Purple", "Green", "Pink"];
// The files in icons/ (Lucide, ISC).
export const GLYPHS = ["box", "flask", "leaf", "anchor", "zap", "compass", "flag", "gem", "mountain", "feather", "moon", "layers", "shield", "sun", "flame", "star", "cloud", "globe", "droplet", "crown"];

export function fnv(s, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

// A generated icon: the glyph and color the name's hash picks, moved on to the next
// ones the other projects (`used`) don't have, while some are free.
export function assignIcon(name, used = []) {
  const glyphs = new Set(used.map((u) => u.glyph)), colors = new Set(used.map((u) => u.color));
  let g = fnv(name, 0x68bc21eb) % GLYPHS.length;
  for (let k = 0; k < GLYPHS.length && glyphs.has(GLYPHS[g]); k++) g = (g + 1) % GLYPHS.length;
  let c = fnv(name) % COLORS.length;
  for (let k = 0; k < COLORS.length && colors.has(COLORS[c]); k++) c = (c + 1) % COLORS.length;
  return { glyph: GLYPHS[g], color: COLORS[c] };
}

// The icon store with every shown project in it: kept icons stay, a new name gets one
// once (so it never changes by itself). Null when nothing was added.
export function withIcons(store, names) {
  const out = { ...(store ?? {}) };
  let added = false;
  for (const n of names) {
    const s = out[n];
    if (s && GLYPHS.includes(s.glyph) && COLORS.includes(s.color)) continue;
    out[n] = assignIcon(n, names.filter((x) => x !== n && out[x]).map((x) => out[x]));
    added = true;
  }
  return added ? out : null;
}

const trim = (p) => {
  const s = String(p ?? "");
  return s.replace(/\/+$/, "") || (s.startsWith("/") ? "/" : "");
};

// A home folder: this computer's, /home/<user> or /Users/<user> on another, or a
// cluster's per-user roots (TACC: /home1/<group>/<user>, /work/…, /scratch/…).
const CLUSTER_HOME = /^\/(?:home|work|scratch)\d*\/\d+\/[^/]+$/;
export function isHome(path, home) {
  const p = trim(path);
  return !p || p === "/" || p === "~" || p === "/root" || (Boolean(home) && p === trim(home))
    || /^\/(?:home|Users)\/[^/]+$/.test(p) || CLUSTER_HOME.test(p);
}

export const baseName = (path) => trim(path).split("/").pop() || trim(path);

// A folder for people: home as ~, a long one as …/its last two parts.
export function shortPath(path, home) {
  let p = trim(path);
  if (!p) return "~";
  const h = trim(home);
  if (h && h !== "/" && (p === h || p.startsWith(h + "/"))) p = "~" + p.slice(h.length);
  else p = p.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, "~").replace(/^\/home\d+\/\d+\/[^/]+(?=\/|$)/, "~");
  const parts = p.split("/");
  if (p.length > 30 && parts.length > 3) p = "…/" + parts.slice(-2).join("/");
  return p;
}

// Case-blind, by hand: Herdr's JavaScript has no locale-aware localeCompare.
export const byName = (a, b) => {
  const x = String(a).toLowerCase(), y = String(b).toLowerCase();
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
};
// This computer (null) first, then the others by name.
export const cmpMachine = (a, b) => (a == b ? 0 : a == null ? -1 : b == null ? 1 : byName(a, b));

// A directory's key: its machine ("" for this computer) and its path.
export const dirKey = (machine, path) => `${machine ?? ""}|${trim(path)}`;
export function splitDir(key) {
  const i = String(key).indexOf("|");
  return { machine: key.slice(0, i) || null, path: key.slice(i + 1) };
}
const within = (path, root) => path === root || path.startsWith(root === "/" ? "/" : root + "/");

// Who a directory belongs to: whoever has it or its nearest parent on the same machine.
// A project's name, or null (Unsorted: a `loose` entry, or nobody).
export function ownerOf(key, projects, loose = []) {
  const { machine, path } = splitDir(key);
  let depth = -1, who = null;
  const consider = (k, name) => {
    const d = splitDir(k);
    if (d.machine === machine && within(path, d.path) && d.path.length > depth) { depth = d.path.length; who = name; }
  };
  for (const p of projects) for (const k of p.dirs ?? []) consider(k, p.name);
  for (const k of loose) consider(k, null);
  return who;
}

// An explicit Unsorted entry stays only while some project would take its directory.
export const tidy = (loose, projects) => loose.filter((k) => ownerOf(k, projects, []) !== null);

const without = (projects, key) => projects.map((p) => ({ ...p, dirs: (p.dirs ?? []).filter((d) => d !== key) }));

// A directory moved into a project, or back to Unsorted (to: null).
export function moveDir(state, key, to) {
  const projects = without(state.projects, key);
  const loose = (state.loose ?? []).filter((d) => d !== key);
  const target = to ? projects.find((p) => p.name === to) : null;
  if (target) target.dirs.push(key);
  else if (ownerOf(key, projects, loose) !== null) loose.push(key); // a parent would still take it
  return { projects, loose: tidy(loose, projects) };
}

// A directory made for a project (its New directory…): kept as one of the project's own, so
// its pill shows before anything runs there, even when a parent of it is in the project
// already. Taken from wherever else it was. No such project: nothing changes.
export function addDir(state, key, to) {
  const target = state.projects.find((p) => p.name === to);
  return !target || (target.dirs ?? []).includes(key) ? state : moveDir(state, key, to);
}

// Machines whose shells are on a login node where an agent must not run: Vista's (one machine
// per account), where Claude hangs or is killed (it runs inside idev, on a compute node).
// Starting work in a directory there opens a plain terminal instead.
export const LOGIN_NODES = ["vista", "vista2", "vista3"];

// This computer's name as hc calls it (hc server status: core.name); Herdr calls it null. The
// Projects panel finds it once and keeps it in shared state under this key, where the labels
// that name a machine read it; "local" until then, or when the core has no name.
export const LOCAL_KEY = "my-projects.local";
export const agentsRunOn = (machine) => !LOGIN_NODES.includes(machine ?? "");

// New directory…'s path suggestions. The typed path as the folder it's in (as typed, up to its
// last /; "" is home) and the start of a name in it; "~" alone is the inside of home.
export function splitTyped(raw) {
  const s = raw === "~" ? "~/" : String(raw ?? "");
  const i = s.lastIndexOf("/");
  return i < 0 ? { parent: "", prefix: s } : { parent: s.slice(0, i + 1), prefix: s.slice(i + 1) };
}
// The folder names starting with prefix, in any case but its own first, then by name; hidden
// ones only once the prefix starts with ".".
export function matchDirs(names, prefix, limit = 6) {
  const low = prefix.toLowerCase(), hidden = prefix.startsWith(".");
  return names.filter((n) => (hidden || !n.startsWith(".")) && n.toLowerCase().startsWith(low))
    .sort((a, b) => b.startsWith(prefix) - a.startsWith(prefix) || byName(a, b)).slice(0, limit);
}
// Tab: the name being typed becomes that folder, with a "/" for the next ("/mn" → "/mnt/").
export const completeWith = (raw, name) => `${splitTyped(raw).parent}${name}/`;

// A new project, empty or with this directory. An existing name gets the directory instead.
export function addProject(state, name, key = null) {
  if (state.projects.some((p) => p.name === name)) return key ? moveDir(state, key, name) : state;
  const projects = [...(key ? without(state.projects, key) : state.projects), { name, dirs: key ? [key] : [] }];
  return { projects, loose: tidy((state.loose ?? []).filter((d) => d !== key), projects) };
}

// A project deleted: all its directories go back to Unsorted.
export function deleteProject(state, name) {
  const projects = state.projects.filter((p) => p.name !== name);
  return { projects, loose: tidy(state.loose ?? [], projects) };
}

// A project renamed; its directories stay. An empty or taken name changes nothing.
export function renameProject(state, from, to) {
  const has = (n) => state.projects.some((p) => p.name === n);
  if (!to || to === from || !has(from) || has(to)) return state;
  return { ...state, projects: state.projects.map((p) => (p.name === from ? { ...p, name: to } : p)) };
}

// A name renamed in what's kept by name: a list (the dragged order) or a {name: value}
// store (the icons). A stale entry under the new name, left by a deleted project, gives way.
export function renameIn(kept, from, to) {
  if (Array.isArray(kept)) return kept.filter((n) => n !== to).map((n) => (n === from ? to : n));
  if (!kept || !(from in kept)) return kept;
  const { [from]: value, [to]: _stale, ...rest } = kept;
  return { ...rest, [to]: value };
}

// The projects in the order the person dragged them into; the rest after them, by name.
export function ordered(names, order) {
  const at = new Map((order ?? []).map((n, i) => [n, i]));
  const pos = (n) => (at.has(n) ? at.get(n) : Infinity);
  return [...names].sort((a, b) => pos(a) - pos(b) || byName(a, b)); // Infinity - Infinity is NaN: by name
}

// The order after dropping `from` on `to`: after it when it came from above, before it from below.
export function moveTo(names, from, to) {
  const i = names.indexOf(from), j = names.indexOf(to);
  if (i < 0 || j < 0 || i === j) return names;
  const list = names.filter((n) => n !== from);
  const k = list.indexOf(to);
  list.splice(i < j ? k + 1 : k, 0, from);
  return list;
}

// conversations: [{ machine, cwd, order, ... }]. A pill per directory a conversation runs
// in, plus each project's own directories that have none. Projects in the dragged order;
// Unsorted apart (null when empty).
// A group's pills in the order they were dragged into; the rest after them, by machine,
// then folder (a parent before its subfolders).
export function orderPills(pills, order = []) {
  const at = new Map(order.map((k, i) => [k, i]));
  const pos = (p) => (at.has(p.key) ? at.get(p.key) : Infinity);
  return [...pills].sort((a, b) => pos(a) - pos(b) || cmpMachine(a.machine, b.machine) || byName(a.path, b.path));
}

// A group's pill keys after `key` is put before or after the pill `at`.
export function place(keys, key, at, after) {
  const list = keys.filter((k) => k !== key);
  const i = list.indexOf(at);
  if (i < 0) return keys;
  list.splice(after ? i + 1 : i, 0, key);
  return list;
}

// The dragged pill order is one list for every group (a directory is in one group at a
// time); this gives one group's pills the order `keys`.
export function withGroup(order, keys) {
  const mine = new Set(keys);
  return [...order.filter((k) => !mine.has(k)), ...keys];
}

export function group(convs, state, { home, order = [], pills: pillOrder = [], local = "local" } = {}) {
  const maps = new Map(state.projects.map((p) => [p.name, new Map()]));
  const loose = new Map();
  const add = (map, key) => { if (!map.has(key)) map.set(key, []); return map.get(key); };
  for (const p of state.projects) for (const k of p.dirs ?? []) add(maps.get(p.name), k);
  for (const c of convs) {
    const key = dirKey(c.machine, c.cwd);
    const who = ownerOf(key, state.projects, state.loose ?? []);
    add(who !== null && maps.has(who) ? maps.get(who) : loose, key).push(c);
  }
  const pills = (map) => orderPills([...map.entries()].map(([key, list]) => {
    const { machine, path } = splitDir(key);
    return {
      key, machine, path, label: machine ?? local,
      detail: isHome(path, machine ? null : home) ? "~" : baseName(path),
      convs: [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    };
  }), pillOrder);
  const box = (map) => { const ps = pills(map); return { pills: ps, convs: ps.flatMap((p) => p.convs) }; };
  return {
    projects: ordered(state.projects.map((p) => p.name), order).map((name) => ({ name, ...box(maps.get(name)) })),
    unsorted: loose.size ? box(loose) : null,
  };
}

// The pill holding the focused conversation, as { group, pill }: group is a project's name,
// or unsortedKey for Unsorted's pills; null when no conversation has focus.
export function focusedPill(projects, unsorted, unsortedKey) {
  const groups = [...projects.map((p) => [p.name, p.pills]), ...(unsorted ? [[unsortedKey, unsorted.pills]] : [])];
  for (const [group, pills] of groups) {
    const pl = pills.find((x) => x.convs.some((c) => c.focused));
    if (pl) return { group, pill: pl.key };
  }
  return null;
}

// The tab bar (mods/my-tabs, which keeps a copy of this file) shows one project's tabs,
// grouped by directory as the pills group conversations.

// The agent programs: Herdr's own list (menu: the + menu keeps the last one it got, in shared
// "new-menu.agents"), and these.
export const agentKeys = (menu) => new Set(["claude", "codex", "antigravity", "gemini", "opencode", "pi", "omp",
  ...Object.values(menu ?? {}).flat().filter((p) => p?.agent && p.key).map((p) => p.key)]);

// A pane running an agent, including one that reports no status, such as `claude attach` to a
// background session (Herdr's agents() leaves those out). Not by p.app: it outlives the agent.
// reported: agents() by pane.
export const runsAgent = (p, reported, keys) =>
  Boolean(p.terminal && (reported.has(p.pane) || p.program?.agent || keys.has(p.program?.key)));

// The state of a session that reports none to Herdr (a background one, `claude attach`), from
// its terminal's labels: note.job, which the tab bar sets from Claude Code's own record of the
// session (mods/my-tabs/jobs.js: "working", "blocked", "done" until you look, "idle"); else
// note.state from the agent-note hook (agent-plugin/shared/agent-note: "working" from a prompt until the
// reply ends, else "idle"), as on another machine; null without either.
export const noteStatus = (labels) => {
  const job = labels?.["note.job"], s = labels?.["note.state"];
  if (job === "working" || job === "blocked" || job === "done" || job === "idle") return job;
  return s === "working" || s === "idle" ? s : null;
};

// The Agents list's Bg group (mods/my-agents): an agent put there rings only when it needs you.
// Its finishing makes no sound and no toast, ⌘G passes it by, and the phone's hub sends nothing
// (mobile/hub/push.js). A label on its terminal says so, which every Herdr client and the hubs read.
export const BG = "my-agents.bg";
export const inBg = (labels) => Boolean(labels?.[BG]);

// Herdr plays its done sound for every agent alike, so settings.json's sounds.done names a silent
// file instead (SILENT), and the toast Herdr opens for a finish plays Herdr's own sound (DONE_SOUND)
// unless the agent is in Bg (mods/my-toast). toastRings: that's how the sounds are set now; with
// another sounds.done (or none), Herdr plays it itself, for every agent.
export const SILENT = "mods/my-toast/silent.wav";
export const DONE_SOUND = "mods/my-toast/done.mp3";
export const toastRings = (s) => s?.sounds?.enabled !== false && s?.sounds?.done === SILENT;

// The Agents list (mods/my-agents) with background sessions too (`claude attach` to one), which
// Herdr's agents() leaves out: found by runsAgent, their state from noteStatus (idle without
// one). Each goes in at its place in space, tab, pane order (the grouped view puts neighbours
// together); the reported agents keep theirs. Their seq is 0: ⌘G (mods/my-tabs) gives them theirs.
export function withBackground(list, { panes = [], spaces = [], terminals = [], keys = agentKeys() } = {}) {
  const reported = new Map(list.map((a) => [a.pane, a]));
  const byAddr = addrMap(terminals);
  const extra = panes.map((p) => asShown(p, byAddr)).filter((p) => !reported.has(p.pane) && runsAgent(p, reported, keys));
  if (!extra.length) return list;
  const at = new Map(), order = new Map(panes.map((p, i) => [p.pane, i]));
  spaces.forEach((s, si) => (s.tabs ?? []).forEach((tab) => at.set(tab.id, { tab, space: s, si })));
  const labels = new Map(terminals.map((x) => [x.address, x.labels]));
  const key = (a) => [at.get(a.tab)?.si ?? 1e9, at.get(a.tab)?.tab.index ?? 0, order.get(a.pane) ?? 1e9];
  const cmp = (x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  const out = [...list];
  for (const p of extra) {
    const w = at.get(p.tab);
    const b = {
      address: p.terminal, pane: p.pane, space: w?.space.id ?? "", space_name: w?.space.name ?? "",
      tab: p.tab, tab_index: w?.tab.index ?? 0, tab_name: w?.tab.name ?? "",
      status: noteStatus(attachedOf(p.terminal, byAddr)?.term?.labels ?? labels.get(p.terminal)) ?? "idle",
      app: p.app ?? null, program: p.program, title: p.title ?? "", seq: 0,
      pinned: Boolean(labels.get(p.terminal)?.["herdr.pinned"]), focused: Boolean(p.focused),
    };
    const k = key(b), i = out.findIndex((a) => cmp(key(a), k) > 0);
    out.splice(i < 0 ? out.length : i, 0, b);
  }
  return out;
}

// A pane hcs attached a shell on another machine to: this computer's terminal runs `hc attach
// <address>` and shows that one, whose agent passes its status, app and title through. All that
// files by machine and folder goes by the attached terminal, as if the pane had been opened there
// (my-pane fork.js and my-typort open.js read it the same way; mods import nothing from each
// other). { address, machine, cwd, term }: the attached terminal's address, its machine (null:
// this computer), the folder its program runs in (Claude's, say; else the folder the agent hook
// noted, else its own), and its record; null for any other terminal. Without a foreground
// program to go by, a live hcs shell under the terminal (label hcs: its hc child) counts.
// terms: terminals(), or addrMap() of it.
export function attachedOf(address, terms) {
  const byAddr = addrMap(terms);
  if (!address || !byAddr.size) return null;
  const fg = byAddr.get(address)?.foreground?.argv;
  let to = fg ? hcAttached(fg) : null;
  if (!fg) for (const t of byAddr.values()) if (t.parent === address && t.labels?.hcs && t.state === "live") to = t.address;
  if (!to) return null;
  const term = byAddr.get(to) ?? null, i = to.lastIndexOf("/");
  return { address: to, machine: i > 0 ? to.slice(0, i) : null, cwd: term?.foreground?.cwd || term?.labels?.["note.cwd"] || term?.cwd || null, term };
}

// The address `hc attach` was given in a foreground argv; null for any other program.
export function hcAttached(argv) {
  if (!Array.isArray(argv) || !["hc", "herdr-core"].includes(String(argv[0] ?? "").split("/").pop())) return null;
  const i = argv.indexOf("attach");
  const rest = i < 0 ? [] : argv.slice(i + 1).map(String).filter((a) => a && !a.startsWith("-"));
  return rest.length ? rest[rest.length - 1] : null;
}

// terminals() by address (a Map passes through).
export const addrMap = (terms) => (terms instanceof Map ? terms : new Map((terms ?? []).map((t) => [t.address, t])));

// The other way: the argv of a pane or tab on this computer that opens `argv` (none: a shell) on
// `machine` in `cwd` and attaches it, as hcs does. hcs-open (herdr-config herdr-app/bin, in
// ~/.local/bin; home: this computer's) takes hc run's options (opts: labels, say) before the
// program. What opens "here" from an hcs pane uses it: my-tabs (⌘T, ⌘D, ⌘⇧D, ⌘⇧W), my-new-menu
// (the +), and my-pane's Fork with a copy in fork.js.
export const hcsOpen = (home, machine, cwd, argv = [], opts = []) =>
  [`${home}/.local/bin/hcs-open`, machine, ...(cwd ? ["--cwd", cwd] : []), ...opts, ...(argv?.length ? ["--", ...argv] : [])];

// An hcs pane's terminal here and the session it shows there are two terminals, each with its own
// turn count and herdr.seen; a terminal opened there would be one, seen everywhere once seen
// (Herdr's docs/labels.md: seen while herdr.seen ≥ turn). Seen on one side, or marked unread
// (herdr.seen = turn - 1), the other follows. Only a change of the label counts (someone looked,
// on this computer or the phone), not a difference: the two turns go up a moment apart, and a turn
// that just ended there is not seen here yet. was: each pair's labels when last read (empty at
// first), from the last call. { now, writes: [{ terminal, seen }] }.
export function seenMirror(terms, was = new Map()) {
  const byAddr = addrMap(terms);
  const label = (t) => t?.labels?.["herdr.seen"] ?? null;
  const seen = (t) => label(t) !== null && label(t) !== "" && Number(label(t)) >= (t.turn ?? 0);
  const now = new Map(), writes = [];
  for (const t of byAddr.values()) {
    if (t.state !== "live" || String(t.address).includes("/")) continue;
    const shows = attachedOf(t.address, byAddr);
    const there = shows?.machine ? shows.term : null;
    if (!there || there.state !== "live") continue;
    const key = `${t.address}>${there.address}`, cur = [label(t), label(there)], old = was.get(key);
    now.set(key, cur);
    if (!old || (cur[0] !== old[0]) === (cur[1] !== old[1])) continue; // first read, no change, or both
    const [from, to] = cur[0] !== old[0] ? [t, there] : [there, t];
    if (seen(from) === seen(to)) continue;
    const want = seen(from) ? (to.turn ?? 0) : (to.turn ?? 0) - 1;
    if (want >= 0) writes.push({ terminal: to.address, seen: want });
  }
  return { now, writes };
}

// A pane as what it shows (attachedOf): the attached terminal's program, for its name, its icon
// and whether an agent runs there.
export function asShown(p, terms) {
  const at = p?.terminal ? attachedOf(p.terminal, terms) : null;
  return at?.term?.program ? { ...p, program: at.term.program } : p;
}

// Who started a terminal, for every list that puts workers under their manager. hc names it as
// the parent (terminals()[].parent): the terminal the manager ran in when it started the worker.
// A manager resumed in another terminal (after a restart or a reboot) leaves that address
// behind, and hc can't change a parent. So hc-workers labels each worker with its manager's
// conversation (worker.manager_session), and once the parent is gone (or finished), the starter
// is the terminal running that conversation now (agent-note's label note.session; one whose
// agent still reports a status first). Returns t => the starter's address: the parent hc names,
// unless that terminal is gone and another runs the manager's conversation. One per
// terminals() snapshot, as a render passes one list around.
const PARENTS = new WeakMap();
export function parentOf(terminals) {
  const list = terminals ?? [];
  let up = PARENTS.get(list);
  if (up) return up;
  const here = new Set(), running = new Map();
  for (const t of list) {
    if (t.state === "finished") continue;
    here.add(t.address);
    const sid = t.labels?.["note.session"];
    if (sid && (!running.has(sid) || (t.status && !running.get(sid).status))) running.set(sid, t);
  }
  up = (t) => {
    if (!t) return null;
    if (t.parent && here.has(t.parent)) return t.parent;
    const m = running.get(t.labels?.["worker.manager_session"]);
    return m && m.address !== t.address ? m.address : t.parent ?? null;
  };
  if (terminals) PARENTS.set(list, up);
  return up;
}

// A worker kept as a tab files with its starter: an agent's hc child (parentOf()), shown in a
// tab of its own, goes in the left panel and the bar where the terminal that started it is (the
// nearest of its ancestors that has a pane), whatever folder or machine it runs in.
// Each such terminal → that ancestor's pane (panes()). A worker none of whose ancestors has a
// pane, or one in a pane beside its starter's, isn't here: it files by its own folder.
export function starters(terminals, panes) {
  const by = new Map((terminals ?? []).map((t) => [t.address, t]));
  const up = parentOf(terminals);
  const parent = { get: (a) => up(by.get(a)) };
  const paneOf = new Map();
  for (const p of panes ?? []) if (p.terminal && !paneOf.has(p.terminal)) paneOf.set(p.terminal, p);
  const out = new Map();
  for (const [address, p] of paneOf) {
    const seen = new Set([address]);
    for (let a = parent.get(address); a && !seen.has(a); a = parent.get(a)) {
      seen.add(a);
      const sp = paneOf.get(a);
      if (!sp) continue;
      if (sp.tab !== p.tab) out.set(address, sp);
      break;
    }
  }
  return out;
}

// The pane a pane files as: a kept worker's starter's (starters()), up to the first that is no
// kept worker itself; else its own.
export function filedPane(p, starter = new Map()) {
  const seen = new Set();
  while (p?.terminal && starter.has(p.terminal) && !seen.has(p.terminal)) {
    seen.add(p.terminal);
    p = starter.get(p.terminal);
  }
  return p;
}

// Every tab, with its machine, its directory (its first agent's folder, else its first
// terminal's, else its space's), its panes and the ones it lists, each named as the left panel
// names a conversation.
// labels: each terminal's (terminals()), for the state of agents that report none (noteStatus).
// starter: starters(); a kept worker's tab takes its starter's tab's directory, and says whose
// it is (`starter`: the starter's terminal), to sit right after it in the bar.
// terms: terminals(). A pane hcs attached a shell on another machine to (attachedOf) files by
// that machine and its program's folder, as if it had been opened there; the tab's own `machine`
// stays its space's (dropZone and the merge of layouts go by where the tab is).
export function tabsOf(spaces, panes, agents, keys = agentKeys(), labels = new Map(), starter = new Map(), terms = []) {
  const reported = new Map((agents ?? []).map((a) => [a.pane, a]));
  const byAddr = addrMap(terms);
  const tabs = (spaces ?? []).flatMap((s) => (s.tabs ?? []).map((tab) => {
    const mine = (panes ?? []).filter((p) => p.tab === tab.id).map((p) => {
      const at = p.terminal ? attachedOf(p.terminal, byAddr) : null;
      const a = reported.get(p.pane), program = at?.term?.program ?? a?.program ?? p.program;
      const agent = runsAgent(at ? { ...p, program } : p, reported, keys);
      return { pane: p.pane, terminal: p.terminal, cwd: (at ? at.cwd : p.cwd) ?? null, title: a?.title ?? p.title,
        status: a?.status ?? p.status ?? (agent ? noteStatus(at ? at.term?.labels : labels.get(p.terminal)) : null), program, agent,
        ...(at ? { attached: at.address, on: at.machine } : {}) };
    });
    // A tab is its agents. The terminals beside them (a shell, a quick command) come and go, so
    // they aren't listed and don't say its directory; a tab with no agent shows its first pane.
    const listed = mine.some((p) => p.agent) ? mine.filter((p) => p.agent) : mine.slice(0, 1);
    for (const p of mine) {
      // A tab that lists one pane goes by the tab's name when it has one; the others, by themselves.
      p.name = nameOf({ address: p.terminal ?? "", title: p.title, program: p.program }, listed.length === 1 && listed[0] === p ? tab : null);
    }
    const first = [...listed, ...mine].find((p) => p.terminal && p.cwd);
    const machine = s.machine ?? null;
    return {
      id: tab.id, space: s.id, spaceIndex: s.index ?? 0, index: tab.index ?? 0, machine, tab,
      key: dirKey(first?.attached ? first.on : machine, first?.cwd || s.folder || ""),
      panes: mine, // every pane, to move with the tab
      listed,
    };
  }));
  if (!starter.size) return tabs;
  // A kept worker's tab (by the terminal it lists first) files with its starter's tab, and that
  // one maybe with its own starter's.
  const own = new Map(tabs.map((t) => [t.id, t.key])), up = new Map();
  for (const t of tabs) {
    const sp = starter.get(t.listed[0]?.terminal);
    if (!sp || sp.tab === t.id || !own.has(sp.tab)) continue;
    up.set(t.id, sp.tab);
    t.starter = sp.terminal;
  }
  for (const t of tabs) {
    let id = t.id;
    const seen = new Set();
    while (up.has(id) && !seen.has(id)) { seen.add(id); id = up.get(id); }
    t.key = own.get(id);
  }
  return tabs;
}

export const tabProject = (t, state) => ownerOf(t.key, state.projects, state.loose ?? []);

// The project a pane's conversation is in, as the left panel files it (main.js conversations):
// its folder (the pane's live cwd, else its terminal's, else its space's) on its machine, owned
// by a project (ownerOf); null for Unsorted. The Agents list and the ⌃Tab cards show it.
// p: the pane (panes()), term: its terminal (terminals()), space: its space (spaces()).
// terms: terminals() (or addrMap() of it): a pane hcs attached a shell on another machine to files
// by that machine and its program's folder (attachedOf).
export function projectOf(p, term, space, state, terms = []) {
  const address = p?.terminal ?? "";
  const at = address ? attachedOf(address, terms) : null;
  const machine = at ? at.machine : space?.machine ?? (address.includes("/") ? address.split("/")[0] : null);
  const cwd = at ? at.cwd : p?.cwd || term?.cwd;
  return ownerOf(dirKey(machine, cwd || space?.folder || ""), state?.projects ?? [], state?.loose ?? []);
}

// One project's tabs (null: Unsorted), by directory: the groups in the left panel's pill
// order, each group's tabs in their dragged order, the rest by space, then position.
export function tabGroups(tabs, state, project, { home, pills = [], order = [] } = {}) {
  const at = new Map(order.map((id, i) => [id, i]));
  const pos = (t) => (at.has(t.id) ? at.get(t.id) : Infinity);
  const byKey = new Map();
  for (const t of tabs) {
    if (tabProject(t, state) !== project) continue;
    if (!byKey.has(t.key)) byKey.set(t.key, []);
    byKey.get(t.key).push(t);
  }
  return orderPills([...byKey.entries()].map(([key, list]) => {
    const { machine, path } = splitDir(key);
    return {
      key, dir: key, machine, path, label: machine ?? "local", detail: isHome(path, machine ? null : home) ? "~" : baseName(path),
      tabs: list.sort((a, b) => pos(a) - pos(b) || a.spaceIndex - b.spaceIndex || a.index - b.index),
    };
  }), pills).flatMap((g) => {
    // A tab with no agent (a shell, a quick command, a mod) is in no group: it stands alone
    // right after its directory's, as a group of its own (key: its own; dir: the directory's;
    // terminal: true), which the bar draws with no dot or line.
    const solo = g.tabs.filter((t) => !t.panes.some((p) => p.agent));
    if (!solo.length) return [g];
    const grouped = g.tabs.filter((t) => !solo.includes(t));
    return [...(grouped.length ? [{ ...g, tabs: grouped }] : []),
      ...solo.map((t) => ({ ...g, key: `${g.key}\u0000${t.id}`, terminal: true, tabs: [t] }))];
  });
}

// Where picking a project goes: its last-used pane if it's still one of its tabs', else the
// first pane of its first tab. null: it has no tabs.
export function landing(groups, last) {
  const tabs = groups.flatMap((g) => g.tabs);
  if (last && tabs.some((t) => t.panes.some((p) => p.pane === last))) return last;
  return (tabs.find((t) => t.panes.some((p) => p.agent)) ?? tabs[0])?.listed[0]?.pane ?? null;
}

// The shown tab went away (closed by any means, or its shell exited) and Herdr showed the next
// tab of its space, maybe another project's: the bar's neighbour instead, the next tab still
// there, else the one before, as a browser does. shown: { tab, list } as the bar last drew it;
// alive: the tab ids there now. Null while it's there, or when its project has none left.
export function replacement(shown, alive) {
  if (!shown || alive.has(shown.tab)) return null;
  const i = shown.list.indexOf(shown.tab);
  if (i < 0) return null;
  return [...shown.list.slice(i + 1), ...shown.list.slice(0, i).reverse()].find((id) => alive.has(id)) ?? null;
}

// ⌘1–⌘8 pick that tab of the bar and ⌘9 the last, as in a browser. Folding a group doesn't
// renumber the tabs after it: its own still count.
export function nthTab(groups, n) {
  const all = groups.flatMap((g) => g.tabs);
  return (n >= 9 ? all[all.length - 1] : all[n - 1]) ?? null;
}

// What a tab (or one pane of a split) dropped on another tab does: "merge" (its terminals join
// that tab as a split), "before" / "after" it (reordering, within a group, whatever machine each
// runs on: a kept worker sits in its starter's group), "deny" (merging another machine's: a tab
// holds one machine's terminals). x: where the pointer is across the target, 0–1.
export function dropZone(src, dst, x, sameGroup) {
  if (!src || !dst || src.id === dst.id) return null;
  if (sameGroup && x < 0.25) return "before";
  if (sameGroup && x > 0.75) return "after";
  if ((src.machine ?? null) !== (dst.machine ?? null)) return "deny";
  return "merge";
}

// The order directories take the six colors in: blue, orange, green, pink, purple, teal. The
// first four are the easiest to tell apart; blue/purple and teal/green only meet in a project
// with five or more directories.
export const DIR_COLORS = ["#5b8def", "#e3814f", "#3fae6a", "#d9649a", "#8b7cf6", "#22a99a"];

// A color for each directory, given when it first joins a project and kept after (reordering
// never recolors): the first of DIR_COLORS that the project's icon and its other directories
// don't use. A kept color that clashes (a directory moved in from another project) gives way,
// for the later directory in `keys`. projects: [{ keys, icon }] (icon: the project's color, or
// null). Null when nothing changed.
export function withDirColors(store, projects) {
  const next = { ...(store ?? {}) };
  let changed = false;
  for (const { keys, icon } of projects) {
    const used = new Set(icon ? [icon] : []), fresh = [];
    for (const k of keys) {
      if (next[k] && !used.has(next[k])) used.add(next[k]);
      else fresh.push(k);
    }
    for (const k of fresh) {
      const c = DIR_COLORS.find((x) => !used.has(x)) ?? DIR_COLORS[fnv(k) % DIR_COLORS.length];
      if (next[k] !== c) { next[k] = c; changed = true; }
      used.add(c);
    }
  }
  return changed ? next : null;
}

export const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// The most urgent status, as Herdr ranks them.
export function urgent(statuses) {
  let best = null;
  for (const s of statuses) if ((RANK[s] ?? 0) > (RANK[best] ?? 0)) best = s;
  return best;
}

export function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// oh-my-pi (omp) reports "π <state> <session name>": a spinner frame, ">" (your turn), "!"
// (needs you) or ":" for the state, "π: <name>" with the state turned off, and maybe its
// tui.titlePrefix marker before the π. Herdr's shown_title() drops a braille frame after π
// ("π ⡆ …" → "π …"), leaving no state token before the name or card. A name omp generated, or
// carded after a /rename, reads "<icon> <CODE>: <name>" (omp's utils/title-card.ts). Herdr shows
// the state itself, so only the name stays. my-pane and agent-deck-overview carry a copy.
export const OMP_HEAD = /^(?:\S+ )?π(?:: | [>:!\\|/\-\u2800-\u28ff\u25cb\u25cf\u25d0-\u25d3](?: |$)| |$)/u;
export const OMP_CARD = /^[^\x00-\x7f\s]{1,8} [A-Z0-9]{1,8}: (?=\S)/u;

// Pi reports "π - <session name> - <folder>", or "π - <folder>" while the session has no name
// (pi's interactive-mode.js updateTerminalTitle): the name alone, or none. my-pane and
// agent-deck-overview carry a copy.
export function piName(title) {
  const m = /^π - (.*)$/su.exec(String(title ?? "").trim());
  if (!m) return String(title ?? "").trim();
  const i = m[1].lastIndexOf(" - ");
  return i < 0 ? "" : m[1].slice(0, i).trim();
}

// Codex reports "session | workspace" as its terminal title. Only the session
// belongs in conversation labels; keep pipes inside the session's own name.
export function sessionTitle(a) {
  const raw = String(a?.title ?? "").trim();
  const key = a?.program?.key;
  if (key === "codex") return raw.replace(/\s+\|\s+[^|]+$/, "");
  if (key === "omp") return raw.replace(OMP_HEAD, "").replace(OMP_CARD, "").trim();
  if (key === "pi") return piName(raw);
  return raw;
}

// A conversation's name, as the Agents list gives it: a tab someone named, else the
// title the agent set (Claude Code's session name), else the program.
const clean = (s) => String(s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
export function nameOf(a, tab) {
  const prog = a.program?.name;
  const raw = sessionTitle(a);
  const live = clean(raw);
  // A folder for a title (a shell's) says nothing: test it before clean() eats its "~/".
  const path = /^[~/]|^[A-Za-z]:\\/.test(raw);
  // A terminal that never set a title shows its address ("t1y"): no name either.
  const bare = live === String(a.address ?? "").split("/").pop();
  const telling = Boolean(live) && !path && !bare && live !== prog && !live.includes("@") && live.toLowerCase() !== a.program?.key;
  let n;
  if (tab?.named && tab.name !== prog) n = tab.name;
  else if (telling) n = live;
  else n = tab?.name ?? prog ?? a.address;
  return /^\d+$/.test(n) ? prog || n : n;
}
