// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "my-pane" } } } }
// Shows the program's icon (the app's program table), the session's name (an
// agent's: the name it gave itself, as the Agents list shows it) or the
// terminal's title, the folder, and the agent's status. Props from the app:
// { pane, terminal }. Click: focus the pane.
// my-pane (a clone of Herdr's pane 0.1.15): instead of split, zoom and close, buttons on hover.
// Fork right and Fork below, for a pane running an agent fork.js can copy (or showing one on a
// compute node, through ssh): a copy of its conversation, started on that side of it and named
// "<name> (fork)". Move to new tab, for a pane of a split: it gets a tab of its own (mods/my-tabs
// "split-out", which the tab bar's drags and right-click menus use too). Keys and the right-click
// menu still split, zoom and close.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layout, hc, exec, notify, terminals } from "herdr";
import { agentOf, agyIn, AGY_FORK, agyForked, claudeIn, FIND, SAVED, codexTitleName, pick, forkName, keptFlags, forkArgv, forkSteps, boxReady, forks, renamedTo, noted, elsewhere, remoteArgv, shown, hcsOpen } from "./fork.js";
import { PAINT, typedOnly } from "./typed.js";

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

// oh-my-pi's "π <state> <icon> <CODE>: <name>": a copy of my-projects/model.js OMP_HEAD and OMP_CARD.
const OMP_HEAD = /^(?:\S+ )?π(?:: | [>:!\\|/\-\u2800-\u28ff\u25cb\u25cf\u25d0-\u25d3](?: |$)| |$)/u;
const OMP_CARD = /^[^\x00-\x7f\s]{1,8} [A-Z0-9]{1,8}: (?=\S)/u;
// Pi's "π - <name> - <folder>" ("π - <folder>" before it has a name): a copy of my-projects/model.js piName.
function piName(title) {
  const m = /^π - (.*)$/su.exec(String(title ?? "").trim());
  if (!m) return String(title ?? "").trim();
  const i = m[1].lastIndexOf(" - ");
  return i < 0 ? "" : m[1].slice(0, i).trim();
}

// A session's name, as the Agents list gives it: the title its agent set, when that says
// something (Claude Code's session name, else its own short title for the conversation; a Codex
// thread's name, the folder after " | " left out; agy's conversation name; an omp session's
// name, without omp's π, state and card; a pi session's name, without pi's π and folder), else null. Claude puts a spinner or a mark before its
// title; the name is what follows.
function sessionName(p) {
  const prog = p.program?.name ?? "";
  let raw = String(p.title ?? "").trim();
  if (agentOf(p) === "codex") raw = raw.replace(/\s+\|\s+[^|]+$/, "");
  else if (p.program?.key === "omp") raw = raw.replace(OMP_HEAD, "").replace(OMP_CARD, "").trim();
  else if (p.program?.key === "pi") raw = piName(raw);
  const live = raw.replace(/^[^\p{L}\p{N}]+/u, "").trim();
  const telling = Boolean(live) && !/^[~/]|^[A-Za-z]:\\/.test(raw) && !live.includes("@") && live !== prog
    && live.toLowerCase() !== p.program?.key && live !== String(p.terminal ?? "").split("/").pop();
  return telling ? live : null;
}

// An agent's name: its session's, else the program's.
const agentName = (p) => sessionName(p) ?? p.program?.name ?? "";

const machineOf = (address) => {
  const a = String(address ?? "");
  return a.includes("/") ? a.slice(0, a.lastIndexOf("/")) : null;
};

// Where what a pane shows runs: its folder (home as ~), after its machine when that's another
// one ("gpu1 · ~"): a worker kept as a tab sits with its starter, whose folder its tab shows. A
// pane hcs attached a shell on another machine to shows that machine and the folder its program
// runs in (fork.js shown). Another machine's home is guessed as the left panel does
// (/home/<user>, /Users/<user>, TACC's /home1/<group>/<user>).
function where(p) {
  const at = shown(p.terminal, p.cwd, terminals());
  const machine = machineOf(at.address);
  if (!machine) return folder(at.cwd);
  const cwd = String(at.cwd ?? "").replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, "~").replace(/^\/home\d+\/\d+\/[^/]+(?=\/|$)/, "~");
  return `${machine} · ${cwd || "~"}`;
}

// Starts a copy of the conversation the pane shows, beside it (place: "right" or "down"), in the
// conversation's folder on its machine, or on the host its agent runs on, and names it. null when
// it started and took its name; why not when it didn't start; { title, body } when it started with
// something left to do.
// A pane hcs attached a shell on another machine to (fork.js shown): the conversation is the
// attached terminal's, and the copy starts on that machine (`via`) in that folder (`here`, the
// fallback folder everywhere below), attached beside the pane.
async function startFork(p, cx, place) {
  const kind = agentOf(p);
  if (!kind) return "No agent runs in this pane.";
  // Only from a terminal on this computer, where hcs-open is.
  const shows = shown(p.terminal, p.cwd, terminals());
  const follow = shows.attached && !p.terminal.includes("/") && Boolean(machineOf(shows.address));
  const where = { via: follow ? machineOf(shows.address) : null, here: follow ? shows.cwd : p.cwd, place };
  const got = JSON.parse((await hc(["get", follow ? shows.address : p.terminal, "--json"])).stdout || "{}");
  const fg = got.foreground ?? {};
  if (kind === "claude") return forkClaude(p, got, fg, where);
  if (kind === "agy") return forkAgy(p, got, fg, where);
  const at = noted(got.labels);
  const before = new Set(panes().filter((x) => x.tab === p.tab).map((x) => x.terminal));
  if (at?.host) {
    // On another host: copied there as its label says.
    openBeside(p, remoteArgv(at.host, forkArgv({ kind, session: at.session, flags: [] }), at.cwd), where.here, where);
  } else {
    // Here: as the machine's records say (fork.js SAVED), since a label can be left by an agent
    // that ran in the terminal before.
    const on = where.via ?? machineOf(p.terminal);
    const r = await exec("python3", ["-c", SAVED, kind, at?.session ?? "-", kind === "codex" ? codexTitleName(got.title) : ""], { on, timeout: 15000 });
    if (r.code !== 0) return `Couldn't look up the conversation${on ? ` on ${on}` : ""}: ${String(r.stderr ?? "").trim().split("\n").pop() || `exit ${r.code}`}`;
    const [session, cwd] = String(r.stdout ?? "").trim().split("\t");
    if (!session) return kind === "codex"
      ? "Codex hasn't said which conversation this is, and its title names no thread yet. It says so after its first message here, if it was started with --no-daemon (the codex command in Herdr's terminals adds it)."
      : kind === "pi" || kind === "omp"
        ? `${kind === "pi" ? "Pi" : "oh-my-pi"} hasn't saved this session yet, or runs without Herdr's extension (agent-note). Send it a message, then fork.`
        : "Antigravity hasn't said which conversation this is yet. Send it a message, then fork.";
    openBeside(p, forkArgv({ kind, session, flags: keptFlags(kind, fg.argv) }), cwd || at?.cwd || fg.cwd || where.here, where);
  }
  const copy = await appeared(cx, p.tab, before);
  if (!copy) return "The copy's pane didn't show up.";
  return settle(cx, copy, kind, forkSteps(kind, sessionName(p)));
}

// Claude's copy, named as it starts, after the name the pane shows (its session's name, else
// Claude's title for the conversation; an unnamed session's record holds only a handle, such as
// "dev-ae"). Its session from Claude Code's records on the pane's machine, or, when the pane's
// program isn't Claude, from the hook's labels: its Claude may run on another host, a compute
// node the pane reaches through ssh or idev. Never here: on a cluster this machine is the login
// node. Its folder from Claude's record of it, which the cluster's shared home shows here too
// (else the hook's).
async function forkClaude(p, got, fg, where) {
  const on = where.via ?? machineOf(p.terminal);
  const want = claudeIn(fg.argv);
  if (want && fg.pid) {
    const r = await exec("/bin/sh", ["-c", FIND, "sh", String(fg.pid), want.attach ?? ""], { on, timeout: 15000 });
    const found = pick(r.stdout, want.attach);
    if (!found) return "Claude Code has no record of the conversation in this pane.";
    openBeside(p, forkArgv({ ...found, name: sessionName(p) ?? found.name, flags: keptFlags("claude", fg.argv) }), found.cwd ?? where.here, where);
    return null;
  }
  const away = elsewhere(got.labels);
  if (!away) return "Claude isn't running in this pane.";
  const r = await exec("/bin/sh", ["-c", FIND, "sh", "", "", away.session], { on, timeout: 15000 });
  const found = pick(r.stdout, away.session) ?? { session: away.session, cwd: null, name: null };
  openBeside(p, remoteArgv(away.host, forkArgv({ ...found, name: sessionName(p) ?? found.name }), found.cwd ?? away.cwd), where.here, where);
  return null;
}

// Antigravity's copy, forked and named before its pane opens (fork.js AGY_FORK): `agy acp` makes
// the new conversation database (on the compute node over ssh when the pane only shows one there),
// and annotations/<copy>.pbtxt gives it `<name> (fork)`. If the fork fails, no pane opens at all,
// so two panes never end up sharing the parent's conversation id.
async function forkAgy(p, got, fg, where) {
  const at = noted(got.labels);
  const alt = !at?.host ? agyIn(fg.argv) : null;
  if (!at?.session && !alt) return "Antigravity hasn't said which conversation this is yet. Send it a message, then fork.";
  const on = where.via ?? machineOf(p.terminal);
  const dir = at?.cwd || (!at?.host && fg.cwd) || where.here;
  const r = await exec("python3", ["-c", AGY_FORK, at?.session ?? "-", alt ?? "", dir ?? "", forkName(sessionName(p)) ?? "", at?.host ?? ""], { on, timeout: 50000 });
  const copy = agyForked(r.stdout);
  if (r.code !== 0 || !copy || copy === at?.session || copy === alt) {
    const why = String(r.stderr ?? "").trim().split("\n").pop() || `exit ${r.code}`;
    if (why === "NO_SAVED") return "Antigravity hasn't said which conversation this is yet. Send it a message, then fork.";
    return `Antigravity couldn't fork the conversation${at?.host ? ` on ${at.host}` : on ? ` on ${on}` : ""}: ${why}`;
  }
  if (at?.host) openBeside(p, remoteArgv(at.host, forkArgv({ kind: "agy", session: copy, flags: [] }), at.cwd), where.here, where);
  else openBeside(p, forkArgv({ kind: "agy", session: copy, flags: keptFlags("agy", fg.argv) }), dir, where);
  return null;
}

// argv in a pane beside this one (place), in dir; on `via` (another machine, for a pane hcs
// attached) through hcs-open there, the new pane's own folder being this pane's.
function openBeside(p, argv, dir, { via, place }) {
  run("pane.focus", { pane: p.pane });
  if (via) run("terminal.open", { argv: hcsOpen(home(), via, dir, argv), place, ...(p.cwd ? { folder: p.cwd } : {}) });
  else run("terminal.open", { argv, place, ...(dir ? { folder: dir } : {}) });
}

// The terminal of the pane that terminal.open just made in this tab (it says nothing back).
async function appeared(cx, tab, before) {
  for (let i = 0; i < 100; i++) {
    const t = panes().find((x) => x.tab === tab && x.terminal && !before.has(x.terminal))?.terminal;
    if (t) return t;
    await cx.sleep(100);
  }
  return null;
}

// Types the copy's first lines (forkSteps), each once the copy is ready for it, and waits for it
// to take. null when each took, else what is left to do.
async function settle(cx, terminal, kind, steps) {
  for (const step of steps) {
    const shown = await readyFor(cx, terminal, kind);
    if (shown === null || !(await took(cx, terminal, step, shown, type(terminal, step.line)))) {
      return step.took === "forked"
        ? { title: "Fork not finished", body: "The copy still shows the same conversation: Antigravity didn't confirm /fork. Type /fork in it before you send it anything, or close it." }
        : { title: "Forked, but not named", body: `The copy kept the old name. To name it, type: ${step.line}` };
    }
  }
  return null;
}

// The copy's screen once its agent reports itself in the pane, isn't working and shows an empty
// box; null when it doesn't within a minute, or the pane closed.
async function readyFor(cx, terminal, kind) {
  for (let i = 0; i < 120; i++) {
    const pane = panes().find((x) => x.terminal === terminal);
    if (!pane) return null;
    if (agentOf(pane) === kind && pane.status !== "working") {
      const text = await screen(terminal);
      if (boxReady(kind, text) || boxReady(kind, await typed(terminal, kind))) return text;
    }
    await cx.sleep(500);
  }
  return null;
}

// Whether a line being typed (`typing`: type's promise) took within 15 s (omp: 45 s, as it asks a
// model for the name's card): agy answered /fork, or the copy shows its new name. Not when hc
// couldn't type it.
async function took(cx, terminal, step, before, typing) {
  const had = forks(before);
  let failed = false;
  typing.then((ok) => { failed = !ok; });
  const kind = agentOf(panes().find((x) => x.terminal === terminal));
  for (let i = 0; i < (kind === "omp" ? 90 : 30); i++) {
    await cx.sleep(500);
    const pane = panes().find((x) => x.terminal === terminal);
    if (failed || !pane) return false;
    if (step.took === "named" && sessionName(pane) === step.name) return true;
    const text = await screen(terminal);
    if (step.took === "forked" ? forks(text) > had : renamedTo(text, step.name)) return true;
  }
  return false;
}

async function screen(terminal) {
  try { return String(JSON.parse((await hc(["read", terminal, "--json"])).stdout || "{}").text ?? ""); } catch { return ""; }
}

// The screen without the agent's own words: in a narrow pane, as a copy's often is, agy and Codex cut
// their hint short (typed.js). "" when it can't be had, or for Pi and omp, whose hints fork.js knows.
async function typed(terminal, kind) {
  if (kind === "pi" || kind === "omp") return "";
  try {
    const r = await exec("python3", ["-I", "-c", PAINT, terminal], { timeout: 10000 });
    return r.code === 0 ? typedOnly(r.stdout) : "";
  } catch { return ""; }
}

// Types one line and presses enter, as a person would, never as a message from an hc terminal
// (<hc from=…>): Herdr's environment has no HC_TERMINAL_ID, and this makes sure of it. Whether hc
// typed it. hc's send then waits five seconds more to see whether a turn started (a slash command
// starts none), so took() watches the line's effect instead of waiting for this.
const SEND = 'unset HC_TERMINAL_ID; H=$(command -v hc) || H="$HOME/.local/bin/hc"; exec "$H" send --json "$1" "$2"';
function type(terminal, line) {
  return exec("/bin/sh", ["-c", SEND, "sh", terminal, line], { timeout: 60000 }).then((r) => r.code === 0, () => false);
}

export default class Pane extends View {
  init() { this.hovered = false; this.forking = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, tip, act) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(tip)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        act(cx);
      })
      .child(svg(`mods/my-pane/${icon}.svg`).size(14));
  }

  fork(p, cx, place) {
    if (this.forking) return;
    this.forking = true;
    cx.notify();
    cx.spawn(async (cx) => {
      let out;
      try { out = await startFork(p, cx, place); } catch (e) { out = String(e?.message ?? e); }
      this.forking = false;
      cx.notify();
      if (typeof out === "string") notify({ title: "Couldn't fork", body: out, level: "warning" });
      else if (out) notify({ ...out, level: "warning" });
    });
  }

  render(cx) {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    // A pane hcs attached a shell on another machine to: the program it shows (fork.js shown).
    const prog = shown(p.terminal, p.cwd, terminals()).term?.program ?? p.program;
    const name = (prog?.agent && agentName({ ...p, program: prog })) || (prog?.shell && prog.name) || p.title || prog?.name || "shell";
    const pic = icon(prog, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    const split = Boolean(p.terminal) && panes().filter((x) => x.tab === p.tab).length > 1;
    const agent = Boolean(p.terminal) && agentOf(p) !== null;
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.background)
      .when(bottom, el => el.border_t(1))
      .when(!bottom, el => el.border_b(1))
      .border_color(t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_color(t.dim).child(where(p)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered && agent, el => el
        .child(this.button(t, `ph-fork-right-${pane}`, "fork-right", "Fork right: a copy of this conversation, to its right", (cx) => this.fork(p, cx, "right"))
          .when(this.forking, b => b.opacity(0.4)))
        .child(this.button(t, `ph-fork-down-${pane}`, "fork-down", "Fork below: a copy of this conversation, under it", (cx) => this.fork(p, cx, "down"))
          .when(this.forking, b => b.opacity(0.4))))
      .when(this.hovered && split, el => el
        .child(this.button(t, `ph-out-${pane}`, "pop-out", "Move to new tab", () => run(`my-tabs.split-out ${p.terminal}`))));
  }
}
