import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, layout, settings,
  terminals, focused, machines, hc, exec, notify, nextCommand, agents, setShared, home, appHome,
  watchFolder, readTextFile, writeTextFile, checking, playSound, props, closeOverlay, updates } from "herdr";
import { readdir } from "fs/promises";
import { Reopener, paneSnap, exitRecord } from "./reopen.js";
import { Namer } from "./rename.js";
import { childrenOf, askClose, askView } from "./ask.js";
import { workersOf, descendants, endEach } from "./workers.js";
import { pickWaiting } from "./waiting.js";
import { paneBox, rings, strips } from "./glow.js";
import { Jobs, attachedTo, fromRecord, fromNote, matches } from "./jobs.js";
import { Recent } from "./recent.js";
import { openPeek } from "./peek.js";
import { paste, pasteImage, borrower } from "./paste.js";
import { tabsOf, agentKeys, withBackground, tabProject, tabGroups, nthTab, replacement, dropZone, withDirColors, place, withGroup, shortPath, ownerOf, starters, attachedOf, hcsOpen, seenMirror, LOCAL_KEY, inBg, toastRings, nameOf } from "./projects.js";
import { mergeLayout, insertBelow, swapOrder, localId } from "./layoutdoc.js";
import { AGENTS, promptFor, namesFor, loginArgv, nodeOf, nodeArgv } from "./explain.js";
import { CHECK_EVERY, HOLD, HeldNotice, readyKey, installedKey, about, notice } from "./updatecheck.js";
import { openReport, reportView } from "./updateview.js";

// Shared with mods/agent-switcher: { list, index, from, at, alive } while the ⌃Tab popup is open.
const SWITCH = "my-tabs.switcher";
// ⌘G's glow (glow.js): how far the halo reaches out from the pane, in px at zoom 1 (the gap between
// panes is 8); how long it takes to come in, stays, then takes to fade, in ms.
const GLOW_SIZE = 7, GLOW_IN = 150, GLOW_HOLD = 300, GLOW_FADE = 300;

// The bar shows one project's tabs (from every space), grouped by directory like the left
// panel's pills (mods/my-projects; projects.js is a copy of its model). Shared with it: its
// projects, its pill order, the project picked there ({ project, at }), each directory's
// color; and from here, the project shown ({ project }) and the tabs' dragged order (tab ids,
// one list). Each project's last-used pane the left panel keeps itself: a shared write
// redraws every mod, too much for each move of focus.
const STATE = "my-projects.state";
const PILLS = "my-projects.pills";
const PICK = "my-projects.pick";
const DIRCOLORS = "my-projects.groupcolors";
const ICONS = "my-projects.icons";
const SHOWN = "my-tabs.project";
const ORDER = "my-tabs.order";

const projectState = () => {
  const s = shared(STATE);
  return s && Array.isArray(s.projects) ? { projects: s.projects, loose: s.loose ?? [] } : { projects: [], loose: [] };
};
const hash = (s) => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 2166136261).toString(36);
// A color at some opacity ("80" = 50%), when it's a plain #rrggbb; else the fallback.
const faint = (c, alpha, fallback) => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? c + alpha : fallback);
// Every tab, with the agents it lists (projects.js tabsOf), told apart as the left panel does;
// a background session's state from its agent-note label; a kept worker's tab filed with its
// starter's (projects.js starters).
const allTabs = () => {
  const ps = panes(), ts = terminals();
  return tabsOf(spaces(), ps, agents(), agentKeys(shared("new-menu.agents")), new Map(ts.map((x) => [x.address, x.labels])), starters(ts, ps), ts);
};
const select = (tab) => { run("space.select", { id: tab.space }); run("tab.select", { id: tab.id }); };
// A machine whose layout can't be read now (offline, or waiting for a login, as vista after its
// MFA lapses): Herdr's commands on its spaces fail. Never this computer (null).
const down = (machine) => Boolean(machine) && machines().find((m) => m.name === machine)?.layout === "unavailable";
// The machine of a tab or pane id ("vista/tb…"); null for this computer's.
const machineOf = (id) => (String(id ?? "").includes("/") ? String(id).split("/")[0] : null);

// One call to herdr-core's API (JSON-RPC, a line each, over `hc connect`; exec has no stdin, so
// sh pipes the two lines in). The reply, or null.
async function coreCall(method, params) {
  const line = (id, m, p) => JSON.stringify({ jsonrpc: "2.0", id, method: m, params: p });
  const r = await exec("/bin/sh", ["-c", 'H=$(command -v hc) || H="$HOME/.local/bin/hc"; printf "%s\\n%s\\n" "$1" "$2" | "$H" connect',
    "sh", line(1, "hello", {}), line(2, method, params)], { timeout: 20000 });
  for (const l of r.stdout.split("\n")) {
    try { const m = JSON.parse(l); if (m?.id === 2) return m; } catch {}
  }
  return null;
}

// Rewrites a machine's layout document (layoutdoc.js; machine: null for this computer): edit(value)
// gives { doc, … }, or null when it can't be done there. Another writer got there first: read again.
// What edit gave, once written; null when nothing was.
async function editLayout(machine, edit) {
  const on = machine ? { on: machine } : {};
  for (let i = 0; i < 3; i++) {
    const got = (await coreCall("doc.get", { name: "herdr-app", ...on }))?.result;
    const plan = got ? edit(got.value) : null;
    if (!plan) return null;
    const set = await coreCall("doc.set", { name: "herdr-app", value: plan.doc, version: got.version, ...on });
    if (set?.result) return plan;
    if (set?.error?.data?.kind !== "conflict") return null;
  }
  return null;
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class Tabs extends View {
  // Herdr is closing this copy (a reload): the job watcher stops before it could ring twice.
  close() {
    this.ended = true;
  }

  init(_props, cx) {
    // The close dialog (ask.js) and the update check's report (updateview.js) are this mod's
    // overlays: such a copy draws only its dialog.
    if (props()?.closeAsk || props()?.updateReport) {
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }
    this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}");
    let folded = [];
    try { folded = JSON.parse(localStorage.getItem("folded") ?? "[]"); } catch {}
    this.folded = new Set(Array.isArray(folded) ? folded : []); // folded directory groups
    // Focus: a project picked in the left panel shows until it moves (track()).
    this.focusPane = focused()?.pane ?? null;
    this.focusAt = Date.now();
    this.published = undefined; // the project last said to be shown
    this.view = []; // the groups as drawn: data, for the wheel and drags
    this.nums = new Map(); // each tab's number, as drawn
    this.lastShown = null; // the shown tab, its project and the bar's tab ids, as drawn
    // A drag: a tab ({ kind: "tab", id }) or one pane of a split ({ kind: "pane", id, pane,
    // terminal }), pressed at x, y; it counts once the pointer has gone 5 px.
    this.drag = null;
    this.over = null; // the tab under the pointer while dragging: { id, x (0–1 across it) }
    this.hit = null; // the tab the pointer event now going up the tree passed through
    this.pressPane = null; // the pane of a split pressed (its segment hears the press first)
    this.hoverTab = null; // the tab under the pointer: its close button shows
    // my-tabs: ⌘W parks the focused pane, or the tab with its last pane, so that ⌘⇧W can
    // bring it back (reopen.js). keys.json binds them as my-tabs.close / my-tabs.reopen;
    // "close <tab or pane id>" closes that one instead of the focused one.
    // my-tabs: a tab a person renames that holds one Claude or Antigravity renames its session
    // (rename.js); the names reopen gives tabs back aren't such renames.
    this.namer = new Namer({ spaces, panes, run, hc, exec, notify });
    const runOwn = (name, args) => {
      if (name === "tab.rename") this.namer.expect(args?.id, args?.name);
      return run(name, args);
    };
    this.reopen = new Reopener({ spaces, panes, terminals, focused, machines, run: runOwn, hc, exec, notify, home },
      { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v) });
    this.agentPanes = null; // each agent pane's paneSnap as last drawn: an agent that ends by itself can come back
    this.commands = cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand());
        try {
          // "close" (⌘W), "close <tab or pane>" (a tab's ×, the tab menu), "close kill <pane>" and
          // "close space <id>" (mods/my-menu): each asks first when the terminals it ends have
          // running children (ask.js). "close-confirmed …" is that dialog's yes, in the same forms;
          // "close-end …" its "End all": the children that would keep running end too.
          if (c === "close" || c.startsWith("close ")) {
            const arg = c.slice(6).trim();
            if (arg.startsWith("kill ")) this.killPane(arg.slice(5).trim());
            else if (arg.startsWith("space ")) this.closeSpace(arg.slice(6).trim());
            else this.closeTab(cx, arg || null);
          }
          else if (c.startsWith("close-confirmed ") || c.startsWith("close-end ")) {
            const end = c.startsWith("close-end ");
            const arg = c.slice(end ? 10 : 16).trim();
            if (arg.startsWith("kill ")) await this.endPane(cx, arg.slice(5).trim(), end);
            else if (arg.startsWith("space ")) await this.endSpace(cx, arg.slice(6).trim(), end);
            else this.closeTab(cx, arg, true, end);
          }
          // "new-tab [<tab>]": ⌘T, and the tab menu's New tab (mods/my-menu) with its tab.
          else if (c === "new-tab" || c.startsWith("new-tab ")) this.newTab(c.slice(8).trim() || null);
          // "split-right|split-down [<pane>]": ⌘D and ⌘⇧D (keys.json), and the pane menu's Split
          // right and Split down (mods/my-menu) with their pane.
          else if (c === "split-right" || c.startsWith("split-right ")) this.split("right", c.slice(12).trim() || null);
          else if (c === "split-down" || c.startsWith("split-down ")) this.split("down", c.slice(11).trim() || null);
          else if (c === "reopen") await this.reopen.reopen(cx);
          else if (c === "waiting" || c === "waiting away") this.goWaiting(cx, c === "waiting away");
          // "glow": the focused pane's halo, as after ⌘G.
          else if (c === "glow") this.glow(cx, focused()?.pane);
          // "update-check" / "update-check after": herdr-update-check now, as when Herdr has an
          // update ready / after the restart (updatecheck.js). "update-report before|after": the
          // last one's report in a dialog (a click on its notification).
          else if (c === "update-check" || c === "update-check after") this.checkUpdateNow(c.endsWith("after") ? "after" : "before");
          else if (c.startsWith("update-report")) await this.updateReport(c.slice(13).trim());
          else if (c === "switch" || c === "switch-back") this.switchAgent(c === "switch" ? 1 : -1);
          else if (c === "switch-preview") this.switchAgent(1, true);
          else if (/^tab-[1-9]$/.test(c)) this.goTab(Number(c.slice(4)), cx);
          // "split-out <terminal>": from the pane header's button (mods/my-pane) and the
          // right-click menus (mods/my-menu).
          else if (c.startsWith("split-out ")) await this.splitOut(cx, c.slice(10).trim());
          // A worker (an agent's hc child) as a tab of its own and back, and a look at it: from
          // the Agents list's rows (mods/my-agents), the menus (mods/my-menu) and the peek's keep
          // (mods/my-peek), so each does the same.
          else if (c.startsWith("keep ")) await this.keepWorker(cx, c.slice(5).trim());
          else if (c.startsWith("sendback ")) await this.sendBack(cx, c.slice(9).trim());
          else if (c.startsWith("peek ")) openPeek(c.slice(5).trim());
          // "explain {agent, pane, text}": the pane menu's Explain in codex / Explain in agy (mods/
          // my-menu). A task of its own, as the machine may take a moment; one after another, so the
          // next one's name and place go by what the last one left.
          else if (c.startsWith("explain ")) {
            const ask = JSON.parse(c.slice(8));
            cx.spawn((cx) => (this.explaining = (this.explaining ?? Promise.resolve()).then(() => this.explain(cx, ask))
              .catch((err) => console.log("my-tabs explain", String(err?.stack ?? err)))));
          }
          // "paste" / "paste-image": ⌘V and ⌃V in a terminal (keys.json). In an hcs pane, what
          // they paste from this Mac (copied files, or an image) goes to the machine the pane shows
          // and the paths there are pasted, as in a pane opened there; anywhere else they are
          // Herdr's terminal.paste and terminal.paste_image (paste.js). A task of its own, so a slow
          // send holds up none of the keys after it.
          else if (c === "paste" || c === "paste-image") cx.spawn(async (cx) => this.pasteKey(cx, c));
          // "kill <terminal>": the worker menu's Kill (mods/my-menu) and the peek's (mods/my-peek).
          // "kill-confirmed" / "kill-end": the close dialog's Kill worker / Kill all.
          else if (c.startsWith("kill ")) this.kill(c.slice(5).trim());
          else if (c.startsWith("kill-confirmed ") || c.startsWith("kill-end ")) {
            const end = c.startsWith("kill-end ");
            await this.killNow(c.slice(end ? 9 : 15).trim(), end);
          }
        } catch (err) {
          console.log("my-tabs", c, String(err?.stack ?? err));
        }
      }
    });
    this.sweeper = cx.timer.every(15000, () => this.reopen.sweep());
    // my-tabs: "waiting" (⌘G) goes to the agent that rang last (waiting.js). "waiting away"
    // comes from the Raycast hotkey (~/raycast-scripts/herdr-waiting.sh) when Herdr wasn't
    // in front, so the focused agent isn't one you were looking at.
    // my-tabs: ⌃Tab / ⌃⇧Tab ("switch" / "switch-back") open the switcher (mods/agent-switcher)
    // over the panes in the order you last focused them (recent.js). Herdr redraws the bar
    // whenever focus moves, so render notes each move (visit, track); nothing polls for it.
    this.recent = new Recent(JSON.parse(localStorage.getItem("recent") ?? "[]"));
    if (shared(SWITCH)) setShared(SWITCH, null); // no popup survives a restart
    // my-tabs: background sessions (a pane running `claude attach <id>`) as Herdr's agents
    // (jobs.js): each one's state goes on its terminal as the label note.job, which the lists
    // read (projects.js noteStatus), and a finish or a question rings as Herdr's own do. A session
    // here is read from Claude Code's record of it; another machine's, from the label its hook
    // writes there (agent-plugin/shared/agent-note: note.bg).
    let seen = null;
    try { seen = JSON.parse(localStorage.getItem("jobs.seen") ?? "null"); } catch {}
    this.fresh = !(seen && typeof seen === "object"); // the first run: every ending so far counts as seen
    this.jobs = new Jobs(this.fresh ? {} : seen);
    this.savedSeen = JSON.stringify(this.jobs.seen);
    this.attached = new Map(); // terminal → what it attached to: an id, its start, or a name
    this.remote = new Map(); // another machine's such terminal → { raw: its note.bg as last read, key }
    this.written = new Map(); // terminal → its note.job as last written
    this.seenWas = new Map(); // hcs panes' herdr.seen here and there, as mirrorSeen last read them
    this.watchJobs(cx);
    // Herdr doesn't redraw the bar while its window isn't in front, so then another machine's
    // labels are looked at every 2 s, in Herdr's own list of terminals: nothing goes over the network.
    this.remoteTimer = cx.timer.every(2000, () => { if (this.remote.size && !window()?.active) this.readRemote(); });
    // my-tabs: when Herdr has an update ready, herdr-update-check runs by itself and a
    // notification says whether restarting is safe for this setup; after the restart it checks
    // again (updatecheck.js). Not while `herdr-app check` loads this mod: the check after a
    // restart runs that on every mod, this one included.
    if (!checking()) {
      this.updateWatch = { busy: false, checked: localStorage.getItem("update.checked"), installed: localStorage.getItem("update.installed") };
      this.heldNotice = new HeldNotice({ post: notify, close: closeOverlay,
        store: { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v) } });
      cx.timer.after(20000, () => this.pollUpdates());
      this.updateTimer = cx.timer.every(CHECK_EVERY, () => this.pollUpdates());
    }
  }

  // ---- Herdr's updates (updatecheck.js)

  // What's waiting and what's installed, from Herdr: a new update ready is checked once, and so is
  // a new version once it's installed (and the core is done updating). The verdict before the
  // restart stays while its update waits (updatecheck.js HOLD).
  pollUpdates() {
    const w = this.updateWatch;
    if (!w || w.busy || this.ended) return;
    let u;
    try { u = updates(); } catch { return; }
    const ready = readyKey(u);
    this.heldNotice.poll(ready);
    const installed = installedKey(u);
    if (installed && installed !== w.installed) {
      const before = w.installed;
      w.installed = installed;
      localStorage.setItem("update.installed", installed);
      if (before) return void this.runUpdateCheck("after", about("after", u, before));
    }
    if (ready && ready !== w.checked) {
      w.checked = ready;
      this.runUpdateCheck("before", about("before", u), ready);
    }
  }

  checkUpdateNow(mode) {
    if (!this.updateWatch || this.updateWatch.busy) return;
    let u = null;
    try { u = updates(); } catch {}
    this.runUpdateCheck(mode, about(mode, u), mode === "before" ? readyKey(u) : null);
  }

  // `ready`: the update this run is about, when Herdr has one waiting (readyKey). It counts as
  // checked once the verdict is out: a copy of this mod that ends meanwhile drops the verdict, and
  // the next copy checks again.
  async runUpdateCheck(mode, what, ready = null) {
    const w = this.updateWatch;
    w.busy = true;
    let result;
    try {
      result = await exec(`${home()}/.local/bin/herdr-update-check`, mode === "after" ? ["--after"] : [], { timeout: 300000 });
    } catch (err) {
      result = { code: -1, stdout: "", stderr: String(err?.message ?? err) };
    } finally {
      w.busy = false;
    }
    if (this.ended) return;
    if (ready) localStorage.setItem("update.checked", ready);
    const n = notice(mode, result, what, Boolean(ready));
    if (n.timeout === HOLD) this.heldNotice.set(ready, n);
    else notify(n);
  }

  // The last check's report, as herdr-update-check saved it, in a dialog (updateview.js). A click
  // on the held notice lands here (Herdr has closed it): it's been seen, so it isn't held any more.
  async updateReport(mode) {
    mode = mode === "after" ? "after" : "before";
    if (mode === "before" && this.heldNotice?.held) this.heldNotice.set(null);
    const text = await readTextFile(`${home()}/.cache/herdr-update-check/report-${mode}.txt`);
    if (text) openReport(mode, text);
    else notify({ title: "No update check report yet", timeout: 4000 });
  }

  // ---- background sessions

  // Claude Code's records of its background sessions here: every one once (nothing rings for
  // what happened before), then each one that changes. Its other files change all the time
  // (timeline.jsonl, tmp/): only state.json is read.
  watchJobs(cx) {
    const root = `${home()}/.claude/jobs`;
    cx.spawn(async (cx) => {
      let first = true;
      while (!this.ended) {
        let names = null; // all
        if (!first) {
          let got;
          try { got = await watchFolder(root); } catch { await cx.sleep(60000); first = true; continue; } // no folder yet
          if (this.ended) return;
          const jobs = got.map((p) => p.split("/.claude/jobs/")[1]);
          // A batch naming the folder itself means: look at everything. A job's folder alone:
          // made or deleted.
          if (!jobs.some((j) => j === undefined || j === "")) {
            names = [...new Set(jobs.filter((j) => j.endsWith("/state.json") || !j.includes("/")).map((j) => j.split("/")[0]))];
            if (!names.length) continue;
          }
        }
        try {
          if (!names) {
            try { names = await readdir(root); } catch { names = []; }
            for (const job of [...this.jobs.recs.keys()]) if (!job.includes("/") && !names.includes(job)) this.jobs.read(job, null);
          }
          const top = Math.max(0, ...agents().map((a) => a.seq ?? 0)), rings = [];
          for (const job of names) {
            if (!/^[0-9a-f]{6,}$/i.test(job)) continue;
            let r;
            try { r = JSON.parse((await readTextFile(`${root}/${job}/state.json`)) ?? "null"); } catch { continue; } // half-written: the next change reads it
            if (this.ended) return;
            const ring = this.jobs.read(job, fromRecord(r), { first, looking: this.lookingAt(job), top });
            if (ring) rings.push([job, ring]);
          }
          if (first) this.started();
          first = false;
          for (const [job, ring] of rings) this.ring(job, ring);
          this.saveSeen();
          this.labelJobs();
        } catch (err) {
          console.log("my-tabs jobs", String(err?.stack ?? err)); // the watch goes on
          if (first) this.started();
          first = false;
        }
      }
    });
  }

  // Seen on an hcs pane (Herdr marks it as you look here) and on the session it shows (the phone's
  // hub marks that one as you open it there) go together, as on one terminal (projects.js seenMirror).
  mirrorSeen(terms) {
    const { now, writes } = seenMirror(terms, this.seenWas);
    this.seenWas = now;
    for (const w of writes) hc(["label", w.terminal, `herdr.seen=${w.seen}`]).catch(() => {});
  }

  // Every record here read once: from now on changes are news, and labels can be written.
  started() {
    this.jobs.settle(this.fresh);
    this.fresh = false;
    this.ready = true;
    this.readRemote();
  }

  saveSeen() {
    const s = JSON.stringify(this.jobs.seen);
    if (s !== this.savedSeen) { this.savedSeen = s; localStorage.setItem("jobs.seen", s); }
  }

  // Which session each `claude attach` pane shows: Herdr's list of terminals has what each one
  // runs (foreground.argv). Noted as Herdr redraws the bar, which it does when panes come and go
  // and when what they run changes. A pane that stopped showing one loses its label.
  // In a pane hcs attached a shell on another machine to (projects.js attachedOf), the attached
  // terminal runs it: that one is noted, as another machine's.
  mapJobs(terms) {
    const reported = new Set(agents().map((a) => a.pane)), byAddr = new Map(terms.map((x) => [x.address, x]));
    const now = new Map();
    for (const p of panes()) {
      if (!p.terminal || reported.has(p.pane)) continue;
      const shows = attachedOf(p.terminal, byAddr);
      const t = shows?.machine ? shows.address : p.terminal;
      const id = attachedTo(byAddr.get(t)?.foreground?.argv);
      if (id) now.set(t, id);
    }
    for (const t of [...this.attached.keys()]) {
      if (now.has(t)) continue;
      this.attached.delete(t);
      this.remote.delete(t);
      if (this.written.get(t)) { this.written.set(t, ""); hc(["label", t, "note.job="]).catch(() => {}); }
    }
    for (const [t, id] of now) {
      if (this.attached.get(t) !== id) { this.attached.set(t, id); this.remote.delete(t); }
      if (t.includes("/") && !this.remote.has(t)) this.remote.set(t, { raw: null, key: null });
    }
  }

  // Another machine's sessions: the hook there puts each one's state on the terminals showing it
  // (note.bg), and a new value is news, as a changed record is here. A pane's first value isn't:
  // it was so before this looked.
  readRemote(terms = terminals()) {
    if (!this.ready || !this.remote.size) return;
    const labels = new Map(terms.map((x) => [x.address, x.labels ?? {}]));
    const rings = [];
    let top = null;
    for (const [t, r] of this.remote) {
      const raw = labels.get(t)?.["note.bg"] ?? "";
      if (r.raw === raw) continue;
      const first = r.raw === null, e = fromNote(raw), id = this.attached.get(t);
      r.raw = raw;
      // A label left by an earlier session in this terminal isn't this one's.
      r.key = e && id && matches(id, e.job) ? `${t.split("/")[0]}/${e.job}` : null;
      if (!r.key) continue;
      top ??= Math.max(0, ...agents().map((a) => a.seq ?? 0));
      const ring = this.jobs.read(r.key, e, { first, looking: this.looking(t), top });
      if (ring) rings.push([r.key, ring]);
    }
    for (const [key, ring] of rings) this.ring(key, ring);
    this.saveSeen();
    this.labelJobs();
  }

  // The session a pane shows, as the tracker knows it: a job here, "<machine>/<job>" elsewhere.
  keyOf(t) {
    return t.includes("/") ? this.remote.get(t)?.key ?? null : this.jobs.find(this.attached.get(t));
  }

  // Each attach pane's label note.job: its session's state as the lists show it ("" removes it).
  // Not while its machine can't be reached (one waiting for a login, say): it would only fail.
  labelJobs() {
    if (!this.ready) return;
    let labels = null;
    for (const t of this.attached.keys()) {
      if (down(machineOf(t))) continue;
      const key = this.keyOf(t), want = (key && this.jobs.shown(key)) || "";
      if (!this.written.has(t)) {
        labels ??= new Map(terminals().map((x) => [x.address, x.labels ?? {}]));
        this.written.set(t, labels.get(t)?.["note.job"] ?? "");
      }
      if (this.written.get(t) === want) continue;
      this.written.set(t, want);
      hc(["label", t, `note.job=${want}`]).then((r) => { if (r.code) this.written.delete(t); }).catch(() => this.written.delete(t));
    }
  }

  // The panes showing a session.
  termsOf(key) {
    return [...this.attached.keys()].filter((t) => this.keyOf(t) === key);
  }

  // Whether you're looking at a terminal, as Herdr decides it: its window is in front and the
  // terminal is on screen (in the shown tab, not behind another pane's zoom).
  looking(terminal) {
    if (!window()?.active) return false;
    // Its pane, or the pane hcs attached it in (projects.js attachedOf).
    const all = panes(), ts = terminals(), tab = focused()?.tab;
    const p = all.find((x) => x.terminal === terminal) ?? all.find((x) => x.terminal && attachedOf(x.terminal, ts)?.address === terminal);
    return Boolean(p && tab && p.tab === tab && !all.some((x) => x.tab === tab && x.zoomed && x.pane !== p.pane));
  }

  lookingAt(key) {
    return this.termsOf(key).some((t) => this.looking(t));
  }

  // A finished session you're looking at has been seen: it shows idle from now on.
  lookJobs() {
    let seen = false;
    for (const t of this.attached.keys()) {
      const key = this.keyOf(t);
      if (key && this.jobs.shown(key) === "done" && this.looking(t)) seen = this.jobs.look(key) || seen;
    }
    if (seen) { this.saveSeen(); this.labelJobs(); }
  }

  // As Herdr tells you an agent needs you or finished (window.rs alert): its sound, and unless
  // you're looking at it, a toast that takes you there (my-toast names it as the Agents list
  // does). Only for a session shown in a pane here.
  ring(key, kind) {
    const terms = this.termsOf(key);
    if (!terms.length) return;
    // In the Agents list's Bg group (projects.js inBg): a finish makes no sound and no toast.
    if (kind === "done" && terminals().some((x) => terms.includes(x.address) && inBg(x.labels))) return;
    // A finish's sound comes with its toast (mods/my-toast) while Herdr's own is silent.
    if (settings()?.sounds?.enabled !== false && !(kind === "done" && toastRings(settings()))) playSound(kind);
    if (terms.some((t) => this.looking(t))) return;
    const p = panes().find((x) => x.terminal === terms[0]);
    const space = spaces().find((s) => (s.tabs ?? []).some((x) => x.id === p?.tab));
    const tab = space?.tabs.find((x) => x.id === p?.tab);
    notify({
      title: `${this.jobs.recs.get(key)?.name || "Claude Code"} ${kind === "blocked" ? "needs you" : "finished"}`,
      ...(space && tab ? { body: `${space.name} / ${tab.name}` } : {}),
      level: kind === "blocked" ? "error" : "info",
      action: { name: "agent.focus", args: { terminal: terms[0] } },
    });
  }

  // A background session's entry (projects.js withBackground) with its state and ⌘G place from
  // the tracker: the label lags a moment behind.
  withJob(a) {
    const key = this.keyOf(a.address);
    return key ? { ...a, status: this.jobs.shown(key) ?? a.status, seq: this.jobs.seq.get(key) ?? 0 } : a;
  }

  // The focused pane's terminal (a mod pane has none), noted for ⌃Tab.
  focusedTerminal() {
    const f = focused();
    return (f?.pane ? panes().find((p) => p.pane === f.pane)?.terminal : null) ?? f?.terminal ?? null;
  }

  visit() {
    const t = this.focusedTerminal();
    if (t && this.recent.visit(t)) localStorage.setItem("recent", JSON.stringify(this.recent.order));
  }

  // Focus moved: note when (a project picked in the left panel shows until then). True when it
  // moved. If it moved because the shown tab went away (⌘W, its ×, a menu, its shell exited)
  // and Herdr showed another project's tab (the next one in the space), the bar's neighbour is
  // shown instead (projects.js replacement).
  track() {
    const f = focused(), pane = f?.pane ?? null;
    if (pane === this.focusPane) return false;
    this.focusPane = pane;
    this.focusAt = Date.now();
    const was = this.lastShown;
    // The shown tab is still there (the usual move): nothing to replace, no tabs to work out.
    if (!was || !pane || spaces().some((s) => s.tabs.some((t) => t.id === was.tab))) return true;
    const tabs = allTabs(), tab = tabs.find((t) => t.id === f.tab);
    if (tab && (tabProject(tab, projectState()) ?? null) !== was.project) {
      const id = replacement(was, new Set(tabs.map((t) => t.id)));
      const to = id ? tabs.find((t) => t.id === id) : null;
      if (to) { this.lastShown = null; select(to); }
    }
    return true;
  }

  // A tab a person just renamed that holds one Claude or Antigravity: its session takes the name,
  // and the tab then follows the session (rename.js). The work starts after this render.
  noteRenames(cx) {
    for (const e of this.namer.see(spaces(), panes())) {
      cx.spawn(async (cx) => {
        await cx.sleep(0);
        await this.namer.rename(cx, e.id, e.name, e.terminal);
      });
    }
  }

  // Each agent's pane as drawn (paneSnap). One gone since the last render, its terminal not shown
  // elsewhere, is looked up in hc after this render (checkExit).
  noteExits(cx) {
    const at = new Map();
    for (const s of spaces()) for (const t of s.tabs ?? []) at.set(t.id, [s, t]);
    const all = panes(), now = new Map(), before = this.agentPanes;
    for (const p of all) {
      if (!p.terminal || !(p.app || p.program?.agent) || !at.has(p.tab)) continue;
      const [s, t] = at.get(p.tab);
      const snap = paneSnap(p, s, t), old = before?.get(p.terminal);
      // An agent on its way out clears its title, and the pane then shows its address ("t136"):
      // the name it had is kept for the toast.
      const bare = !snap.title.trim() || snap.title === p.terminal.split("/").pop();
      if (old && bare) snap.title = old.title;
      now.set(p.terminal, snap);
    }
    this.agentPanes = now;
    if (!before) return;
    const shown = new Set(all.map((p) => p.terminal).filter(Boolean));
    for (const [terminal, snap] of before) {
      if (now.has(terminal) || shown.has(terminal)) continue;
      cx.spawn(async (cx) => {
        await cx.sleep(0);
        await this.checkExit(snap);
      });
    }
  }

  // An agent's pane went: if hc says its program ended by itself (not ⌘W's park, a move, a kill),
  // ⌘⇧W can resume it (reopen.js exitRecord).
  async checkExit(snap) {
    if (this.reopen.closed.some((r) => r.panes.some((p) => p.terminal === snap.terminal))) return; // ⌘W parked it
    let d = null;
    try { d = JSON.parse((await hc(["get", snap.terminal, "--json"])).stdout || "null"); } catch { return; }
    const gone = !spaces().some((s) => (s.tabs ?? []).some((t) => t.id === snap.tab.id));
    const rec = exitRecord(snap, d, Date.now(), gone);
    if (rec && !this.ended) this.reopen.exited(rec);
  }

  // The project shown (null: Unsorted): the one picked in the left panel while focus hasn't
  // moved since, else the focused tab's.
  shownProject(tabs, st) {
    const pick = shared(PICK), tab = tabs.find((t) => t.id === focused()?.tab);
    if (pick && pick.at > this.focusAt) return pick.project ?? null;
    return tab ? tabProject(tab, st) : pick?.project ?? null;
  }

  // The shown project's tabs, by directory.
  bar() {
    const st = projectState(), tabs = allTabs();
    const project = this.shownProject(tabs, st);
    const groups = tabGroups(tabs, st, project, { home: home(), pills: shared(PILLS) ?? [], order: shared(ORDER) ?? [] });
    return { st, project, groups };
  }

  // ⌘W, a tab's ×, the tab menu's Close: reopen.js parks the pane, or the tab with its last pane.
  // When that takes the shown tab away, the bar's neighbour (projects.js replacement) is shown
  // first, so Herdr never shows the next tab of the space (maybe another project's) in between.
  // id: a tab ("tb…") or a pane ("p…"); none: the focused pane, or its tab if it's alone there.
  // confirmed: the dialog below already asked; end: it said "End all".
  closeTab(cx, id, confirmed = false, end = false) {
    // ⌘W in a peek (peek.js, or Herdr's terminal.peek) closes the peek, the top dialog, and
    // leaves the tab under it: the peek's terminal has the keyboard, which focused() reports
    // with no pane (my-main has no terminal blocks of its own).
    const f0 = id ? null : focused();
    if (f0 && !f0.pane && f0.terminal) {
      run("overlay.close", {});
      return;
    }
    // On a machine that can't be reached nothing there can close (and no reopen record should
    // be kept for it): ⌘W gives you a local terminal instead; a tab's × or Close says why.
    const at = id ? machineOf(id) : this.shownMachine();
    if (down(at)) {
      if (id) this.machineNotice(at);
      else this.offline(at);
      return;
    }
    const f = focused(), all = panes(), pane = id && String(id).split("/").pop().startsWith("p");
    const tabId = id ? (pane ? all.find((p) => p.pane === id)?.tab : id) : f?.tab;
    const mine = all.filter((p) => p.tab === tabId);
    const whole = (id && !pane) || mine.length <= 1 || (!id && !mine.some((p) => p.pane === f?.pane));
    // A worker (workers.js: its hc parent still runs, e.g. an agent's worker kept as a tab) goes
    // back under its parent, still running, as Send back does. The others are parked and end
    // after their grace (reopen.js). When those have running children, e.g. a manager agent's
    // workers, ask first; the dialog sends "close-confirmed" or "close-end".
    const target = whole ? tabId : (pane ? id : f?.pane);
    const closing = (whole ? mine : mine.filter((p) => p.pane === target)).filter((p) => p.terminal);
    const ts = terminals();
    const back = workersOf(ts, closing.map((p) => p.terminal));
    const ending = closing.filter((p) => !back.has(p.terminal));
    const kids = confirmed ? [] : childrenOf(ts, ending.map((p) => p.terminal));
    if (target && kids.length) {
      const agent = ending.some((p) => p.program?.agent || p.app);
      const name = whole ? spaces().flatMap((s) => s.tabs).find((t) => t.id === tabId)?.name : ending[0]?.title;
      askClose({ what: whole ? "tab" : "pane", name: name || target, command: `my-tabs.close-confirmed ${target}`,
        endCommand: `my-tabs.close-end ${target}`, kids,
        when: `It ends in ${agent ? "10 minutes" : "a minute"}; ⌘⇧T reopens it until then.` });
      return;
    }
    // Only workers: when their tab is on screen, the tab of the one that started them shows next.
    const boss = closing.length && !ending.length ? starters(ts, all).get(closing[0].terminal) ?? null : null;
    const opts = { back, end, to: boss ? this.nameOf(boss.terminal) : null };
    if (boss && whole && tabId && tabId === f?.tab) {
      this.lastShown = null;
      run("pane.focus", { pane: boss.pane });
      this.reopen.close(cx, id ?? tabId, opts);
      return;
    }
    const shown = this.lastShown;
    if (whole && tabId && tabId === f?.tab && shown?.tab === tabId) {
      const next = replacement(shown, new Set(shown.list.filter((x) => x !== tabId)));
      const to = next ? allTabs().find((t) => t.id === next) : null;
      if (to) {
        this.lastShown = null;
        select(to);
        this.reopen.close(cx, id ?? tabId, opts);
        return;
      }
    }
    this.reopen.close(cx, id, opts);
  }

  // A terminal's name as the bar names it, else its hc name, else its address.
  nameOf(terminal) {
    const listed = (this.view ?? []).flatMap((g) => g.tabs).flatMap((x) => x.listed).find((p) => p.terminal === terminal);
    return listed?.name || terminals().find((t) => t.address === terminal)?.name || terminal;
  }

  // The pane menu's Close pane (mods/my-menu): ends its terminal at once, as Herdr's pane.close
  // does, after asking when that terminal has running children.
  killPane(id) {
    const p = panes().find((x) => x.pane === id);
    const kids = p?.terminal ? childrenOf(terminals(), [p.terminal]) : [];
    if (kids.length) askClose({ what: "pane", name: p.title || p.terminal, command: `my-tabs.close-confirmed kill ${id}`,
      endCommand: `my-tabs.close-end kill ${id}`, kids, when: "It ends at once." });
    else run("pane.close", { pane: id });
  }

  // Kill (the worker menu, the peek): the terminal ends now, through hc, wherever it shows.
  // Herdr then drops its pane or peek by itself. ⌘W on a worker's tab only sends it back
  // (workers.js). When it has running children, the close dialog asks first, as Close pane does.
  kill(addr) {
    const all = terminals(), term = all.find((t) => t.address === addr);
    if (term?.state !== "live") return;
    const kids = childrenOf(all, [addr]);
    if (kids.length) askClose({ verb: "Kill", what: workersOf(all, [addr]).size ? "worker" : "terminal",
      name: this.nameOf(addr), command: `my-tabs.kill-confirmed ${addr}`, endCommand: `my-tabs.kill-end ${addr}`,
      kids, when: "It ends at once." });
    else this.killNow(addr).catch((err) => console.log("my-tabs kill", String(err?.stack ?? err)));
  }

  // end ("Kill all"): everything running under it ends first, deepest first, while its parent
  // links still hold. A machine that can't be reached is named in a warning.
  async killNow(addr, end = false) {
    const all = terminals(), term = all.find((t) => t.address === addr);
    if (term?.state !== "live") return;
    await endEach([...(end ? descendants(all, [addr]) : []), term], hc, notify, "kill");
  }

  // The space menu's Close (mods/my-menu). Herdr's space.close asks on its own; when the
  // space's terminals have running children, this dialog names them and stands in for it.
  closeSpace(id) {
    const s = spaces().find((x) => x.id === id);
    const tabs = new Set((s?.tabs ?? []).map((t) => t.id));
    const kids = childrenOf(terminals(), panes().filter((p) => p.terminal && tabs.has(p.tab)).map((p) => p.terminal));
    if (kids.length) askClose({ what: "space", name: s?.name || id, command: `my-tabs.close-confirmed space ${id}`,
      endCommand: `my-tabs.close-end space ${id}`, kids, when: "Its terminals end at once." });
    else run("space.close", { id });
  }

  // Close pane, once the dialog said yes: the pane goes as with pane.close, but its terminal ends
  // through hc. Herdr's pane.close and terminal.kill end the terminal's children too, even those
  // started with --outlive-parent (a manager's workers); hc's kill keeps them, as the dialog says.
  // end ("End all"): everything running under it ends first, while its parent
  // links still hold.
  async endPane(cx, id, end = false) {
    const term = panes().find((x) => x.pane === id)?.terminal;
    if (!term) {
      run("pane.close", { pane: id });
      return;
    }
    const under = end ? descendants(terminals(), [term]) : [];
    run("terminal.park", { terminal: term });
    await cx.sleep(300);
    if (under.length) await endEach(under, hc, notify);
    await hc(["kill", term]).catch(() => {});
  }

  // A space's Close, once the dialog said yes: its terminals are parked (the space goes with its
  // last pane; space.close takes what's left, e.g. mod panes), then end through hc, as in endPane.
  async endSpace(cx, id, end = false) {
    const tabs = new Set((spaces().find((x) => x.id === id)?.tabs ?? []).map((t) => t.id));
    const terms = panes().filter((p) => p.terminal && tabs.has(p.tab)).map((p) => p.terminal);
    const under = end ? descendants(terminals(), terms) : [];
    for (const t of terms) run("terminal.park", { terminal: t });
    await cx.sleep(300);
    if (spaces().some((x) => x.id === id)) run("space.close", { id, confirmed: true });
    if (under.length) await endEach(under, hc, notify);
    for (const t of terms) await hc(["kill", t]).catch(() => {});
  }

  // ⌘T ("new-tab" in keys.json): a new tab in the shown space, as Herdr's tab.new; tabId (the tab
  // menu's New tab): in that tab's space. On a machine that can't be reached, a local terminal
  // instead. From a pane hcs attached a shell on another machine to (the focused one, or the
  // tab's first), a terminal on that machine in that folder, attached in the new tab, as a tab
  // opened beside one on that machine would hold (projects.js hcsOpen).
  newTab(tabId = null) {
    const ps = panes();
    const p = tabId ? ps.find((x) => x.tab === tabId && x.terminal) : ps.find((x) => x.pane === focused()?.pane);
    const space = tabId ? spaces().find((s) => (s.tabs ?? []).some((t) => t.id === tabId))?.id : undefined;
    const shows = this.attachedHere(p);
    if (shows) {
      if (down(shows.machine)) return this.offline(shows.machine);
      return run("tab.new", { ...(space ? { space } : {}), ...(p.cwd ? { folder: p.cwd } : {}), argv: hcsOpen(home(), shows.machine, shows.cwd) });
    }
    if (space) return run("tab.new", { space });
    const at = this.shownMachine();
    if (down(at)) this.offline(at);
    else run("tab.new");
  }

  // ⌘D / ⌘⇧D: a split as Herdr's pane.split (paneId: the menu's pane, else the focused one). From
  // a pane hcs attached a shell on another machine to: a terminal on that machine in that folder,
  // attached in the new pane (projects.js hcsOpen).
  split(direction, paneId = null) {
    const p = panes().find((x) => x.pane === (paneId ?? focused()?.pane));
    const shows = this.attachedHere(p);
    if (shows && !down(shows.machine)) run("pane.split", { direction, pane: p.pane, argv: hcsOpen(home(), shows.machine, shows.cwd) });
    else run("pane.split", { direction, ...(paneId ? { pane: paneId } : {}) });
  }

  // What a pane hcs attached a shell on another machine to shows (projects.js attachedOf): that
  // machine and its program's folder; null for any other pane, for an attach to this computer's
  // own terminal (a split there is an ordinary one), and for a pane of another machine's terminal
  // (hcs-open is this computer's).
  attachedHere(p) {
    const shows = p?.terminal && !p.terminal.includes("/") ? attachedOf(p.terminal, terminals()) : null;
    return shows?.machine ? shows : null;
  }

  // The machine of the tab on screen (of the shown space when no pane has focus); null: this computer.
  shownMachine() {
    return machineOf(focused()?.tab) ?? spaces().find((s) => s.active)?.machine ?? null;
  }

  // The shown machine can't be reached: a new local terminal (a tab in this computer's first
  // space, or a new local space), so there's somewhere to work or log in, and a note saying why.
  offline(machine) {
    const local = spaces().find((s) => !s.machine);
    if (local) {
      run("space.select", { id: local.id });
      run("tab.new", { space: local.id });
    } else run("space.new", { machine: "" });
    this.machineNotice(machine);
  }

  // Why a machine can't be used, as a toast. A login in Herdr's own words, which the toast mod
  // shows as the command with a Copy button; else its state from `hc machine ls`.
  async machineNotice(machine) {
    let state = null;
    try { state = JSON.parse((await hc(["machine", "ls", "--json"])).stdout).machines?.find((m) => m.name === machine)?.state ?? null; } catch {}
    if (state && state !== "needs_login") {
      notify({ title: `${machine} isn't connected`, body: `It's ${state.replace(/_/g, " ")}.`, level: "warning", timeout: 15000 });
    } else {
      notify({ title: `${machine} needs login`, body: `${machine} needs login; run hc machine login ${machine}`, level: "warning", timeout: 30000 });
    }
  }

  // ⌘1–⌘9 ("tab-1"…"tab-9" in keys.json): the bar's tabs (nthTab). Herdr's own tab.select
  // counts the space's tabs, and a space holds other projects' tabs too. A folded group opens
  // to show the tab picked in it.
  goTab(n, cx) {
    this.track();
    const groups = this.bar().groups, tab = nthTab(groups, n);
    if (!tab) return;
    const g = groups.find((x) => x.tabs.includes(tab));
    if (g && this.folded.delete(g.key)) { this.saveFolds(); cx.notify(); }
    select(tab);
  }

  saveFolds() {
    localStorage.setItem("folded", JSON.stringify([...this.folded]));
  }

  // While the popup is open, ⌃Tab only moves its selection; letting go of ⌃ switches.
  // preview: the popup shows for a moment without the keyboard (for checking its look).
  switchAgent(step, preview = false) {
    const open = shared(SWITCH);
    // A popup that never came up (alive is set by the popup itself) doesn't count.
    if (!preview && open?.list?.length && (open.alive || Date.now() - open.at < 1000)) {
      setShared(SWITCH, { ...open, index: (open.index + step + open.list.length) % open.list.length });
      return;
    }
    this.visit();
    const ps = panes(), live = ps.filter((p) => p.terminal).map((p) => p.terminal);
    const mine = withBackground(agents(), { panes: ps, spaces: spaces(), terminals: terminals(), keys: agentKeys(shared("new-menu.agents")) });
    const current = this.focusedTerminal();
    const list = this.recent.list(live, mine.map((a) => a.address), current).slice(0, 15);
    if (list.length - (list[0] === current ? 1 : 0) < 1) {
      notify({ title: "Nothing else to switch to", timeout: 2500 });
      return;
    }
    // Like ⌘Tab: the current pane shows first and the one before it is picked.
    const index = step > 0 ? (list[0] === current ? 1 : 0) : list.length - 1;
    setShared(SWITCH, { list, index, from: focused()?.pane ?? null, at: Date.now(), alive: false });
    openOverlay({ mod: "agent-switcher", kind: "window", frame: "none", props: { preview } });
  }

  // ⌘V ("paste") and ⌃V ("paste-image"), paste.js: one at a time where they use the clipboard
  // (this.borrow).
  async pasteKey(cx, which) {
    if (!this.borrow) this.borrow = borrower();
    const sleep = (ms) => new Promise((done) => cx.timer.after(ms, () => done()));
    const deps = { focused, terminals, run, hc, exec, notify, appHome, sleep, borrow: this.borrow };
    try {
      await (which === "paste" ? paste(deps) : pasteImage(deps));
    } catch (err) {
      console.log("my-tabs", which, String(err?.stack ?? err));
    }
  }

  // Background sessions count too: their ending's place among Herdr's (withJob).
  goWaiting(cx, away) {
    const terms = terminals();
    const list = withBackground(agents(), { panes: panes(), spaces: spaces(), terminals: terms, keys: agentKeys(shared("new-menu.agents")) });
    const quiet = new Set(terms.filter((x) => inBg(x.labels)).map((x) => x.address));
    const a = pickWaiting(list.map((x) => this.withJob(x)), !away, quiet);
    if (a) {
      run("pane.focus", { pane: a.pane });
      this.glow(cx, a.pane);
    }
    else notify({ title: "No agent is waiting for you", timeout: 2500 });
  }

  // ⌘G's glow (glow.js; mods/my-glow draws it): a halo around the outside of the pane it lands on,
  // in the pane's focus color. It comes in, stays a moment and fades out. It shows with the tab, on
  // Herdr's next frames; a split tab first reads its tree from its machine (about 50 ms). From
  // another app (Raycast's ⌘G), my-glow waits for Herdr's window to come to the front. A press
  // meanwhile replaces it.
  async glow(cx, paneId) {
    const run = (this.glowRun = (this.glowRun ?? 0) + 1);
    try {
      for (const id of this.glows ?? []) closeOverlay(id);
      this.glows = [];
      const p = panes().find((x) => x.pane === paneId);
      const tab = p && spaces().flatMap((s) => s.tabs.map((t) => ({ ...t, machine: s.machine }))).find((t) => t.id === p.tab);
      if (!tab) return;
      const pane = localId(paneId);
      // Alone or zoomed, it fills the tab: no tree to read.
      let root = { id: "tab", type: "row", children: [{ id: pane, type: "block", content: {} }] };
      if (tab.panes > 1 && !p.zoomed) {
        const doc = (await coreCall("doc.get", { name: "herdr-app", ...(tab.machine ? { on: tab.machine } : {}) }))?.result?.value;
        root = doc?.spaces?.flatMap((s) => s.tabs ?? []).find((t) => t.id === localId(tab.id))?.root;
        if (run !== this.glowRun) return;
      }
      const zoom = Number(settings()?.zoom) || 1, viewport = globalThis.window.viewport_size();
      const box = root && paneBox({ layout: layout(), root, pane, panes: tab.panes, viewport, zoom });
      if (!box) return;
      const frame = box.frame ?? {}, name = frame.focus?.color ?? frame.border?.color ?? "border";
      const color = String(name).startsWith("#") ? name : theme()?.[name] ?? "#6272a4";
      const size = GLOW_SIZE * zoom, radius = (Number(frame.radius) || 0) * zoom;
      const all = rings(box, { size, radius }), start = Date.now();
      for (const s of strips(box, { size, corner: radius + 1, viewport })) {
        // An overlay's size is px at zoom 1, and up to 1 would be a share of the window.
        if (s.w / zoom <= 1 || s.h / zoom <= 1) continue;
        this.glows.push(openOverlay({ mod: "my-glow", kind: "window", frame: "none", at: { x: s.x, y: s.y }, width: s.w / zoom, height: s.h / zoom,
          props: { rings: all.map((r) => ({ ...r, x: r.x - s.x, y: r.y - s.y })), color, start, in: GLOW_IN, hold: GLOW_HOLD, fade: GLOW_FADE } }));
      }
    } catch (err) {
      console.log("my-tabs glow", String(err?.stack ?? err));
    }
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  // ---- dragging tabs

  press(d, e) {
    this.drag = { ...d, x: e.position.x, y: e.position.y, moved: false, at: null, grab: e.local_position ?? { x: 14, y: 14 } };
    this.over = null;
  }

  // The pointer moved over the bar. The tab it passed through on the way said which.
  dragMove(e, cx) {
    const hit = this.hit, d = this.drag;
    this.hit = null;
    if (!d) return;
    d.last = { x: e.local_position.x, y: e.local_position.y, w: e.bounds?.width ?? 0, h: e.bounds?.height ?? 0 };
    if (!d.moved && Math.abs(e.position.x - d.x) + Math.abs(e.position.y - d.y) < 5) return;
    d.moved = true;
    d.at = e.local_position;
    d.alt = Boolean(e.modifiers?.alt);
    this.over = hit;
    cx.notify();
  }

  tabOf(id) {
    for (const g of this.view) {
      const tab = g.tabs.find((t) => t.id === id);
      if (tab) return { tab, group: g };
    }
    return null;
  }

  // Where the drag would land: { tab, group, zone } over a tab (zone: see dropZone), { blank }
  // over the bar's free space with one pane of a split (it becomes a tab of its own).
  target() {
    const d = this.drag;
    if (!d?.moved) return null;
    const src = this.tabOf(d.id);
    if (!this.over) return d.kind === "pane" && src ? { blank: true } : null;
    const dst = this.tabOf(this.over.id);
    if (!src || !dst) return null;
    const zone = dropZone(src.tab, dst.tab, this.over.x, d.kind === "tab" && src.group.key === dst.group.key);
    return zone ? { tab: dst.tab, group: dst.group, zone } : null;
  }

  drop(cx) {
    const d = this.drag, to = this.target();
    this.drag = null;
    this.over = null;
    if (!d) return;
    if (to?.blank) cx.spawn(async (cx) => this.splitOut(cx, d.terminal));
    else if (to?.zone === "merge") cx.spawn(async (cx) => this.merge(cx, d, to.tab));
    else if (to?.zone === "before" || to?.zone === "after") {
      const ids = to.group.tabs.map((t) => t.id);
      setShared(ORDER, withGroup(shared(ORDER) ?? [], place(ids, d.id, to.tab.id, to.zone === "after")));
    }
    cx.notify();
  }

  cancel(cx) {
    if (!this.drag) return;
    this.drag = null;
    this.over = null;
    cx.notify();
  }

  // The pointer left the bar mid-drag. One name of a split dragged down out of it (the bottom
  // edge the nearest when it was last seen) stays in hand: the bar shows its "New tab" slot, and
  // the pane moves to a tab of its own when the button comes up, unless the pointer came back
  // into the bar first. The bar can't hear a release outside it, so herdr-optwatch (my-projects'
  // helper, mode "up") says when it happened. Without the helper the pane moves at once, the way
  // a browser tears a tab off. Any other way out just ends the drag.
  leave(cx) {
    const d = this.drag, l = d?.last;
    const down = Boolean(l?.h) && l.h - l.y <= Math.min(l.y, l.x, l.w - l.x);
    if (!(d?.moved && d.kind === "pane" && down)) { this.cancel(cx); return; }
    d.out = true;
    this.over = null;
    cx.notify();
    if (d.waiting) return;
    d.waiting = true;
    cx.spawn(async (cx) => {
      let r = null;
      try { r = await exec(`${home()}/.local/bin/herdr-optwatch`, ["up"], { timeout: 65000 }); } catch {}
      d.waiting = false;
      if (this.drag !== d || !d.out) return; // let go back in the bar, or still dragging there
      this.drag = null;
      this.over = null;
      cx.notify();
      if (!r || r.code !== 0 || r.stdout.trim() === "up") await this.splitOut(cx, d.terminal);
    });
  }

  // Waits (up to 10 s: parking and keeping wait for the terminal's machine) until the terminal
  // is or isn't shown in a pane.
  async shown(cx, terminal, want) {
    for (let i = 0; i < 100 && panes().some((p) => p.terminal === terminal) !== want; i++) await cx.sleep(100);
    return panes().some((p) => p.terminal === terminal) === want;
  }

  // A tab (or one pane of a split) joins another tab: on its right (⌥: below its first pane).
  // The screen goes straight to the split (mergeByDoc); if that can't be done, Herdr's commands
  // do it in steps (mergeByKeep), and the tab shows alone for a moment first.
  async merge(cx, d, dst) {
    if (this.merging) return;
    this.merging = true;
    try {
      if (!(await this.mergeByDoc(cx, d, dst))) await this.mergeByKeep(cx, d, dst);
    } catch (err) {
      console.log("my-tabs merge", String(err?.stack ?? err));
    } finally {
      this.merging = false;
      cx.notify();
    }
  }

  // In one write to the machine's layout (layoutdoc.js): the panes move and the screen shows the
  // result at once. If the tab being moved is the one on screen, it stays on screen and turns
  // into the split, taking the other's place in the bar (so nothing else shows in between).
  // Else the result is shown once it's there. False when nothing was written.
  async mergeByDoc(cx, d, dst) {
    const tabs = allTabs(), src = tabs.find((t) => t.id === d.id), to = tabs.find((t) => t.id === dst.id);
    if (!src || !to || src.id === to.id) return false;
    const machine = spaces().find((s) => s.id === to.space)?.machine ?? null;
    const full = (id) => (machine ? `${machine}/${id}` : id);
    const shown = focused()?.tab ?? null;
    const keep = shown === src.id && src.space === to.space ? "src" : "dst";
    let tried = false;
    const plan = await editLayout(machine, (value) => {
      const p = mergeLayout(value, { src: localId(src.id), dst: localId(to.id), terminal: d.kind === "pane" ? localId(d.terminal) : null,
        mode: d.alt ? "down" : "right", keep });
      // The tab on screen leaving for another space: show the other first, as the steps would.
      if (p && !tried && shown === src.id && keep === "dst") select(to);
      tried = true;
      return p;
    });
    if (!plan) return false;
    // A terminal's herdr.space / herdr.tab labels say where it shows when it has no pane: they
    // follow it, as Herdr's own moves do.
    await Promise.all(plan.moved.map((m) => hc(["label", full(m.terminal), `herdr.space=${m.space}`, `herdr.tab=${m.tab}`]).catch(() => null)));
    // Until Herdr has it (up to 5 s).
    const want = plan.moved.map((m) => [full(m.terminal), full(m.tab)]);
    for (let i = 0; i < 100 && !want.every(([t, tab]) => panes().find((p) => p.terminal === t)?.tab === tab); i++) await cx.sleep(50);
    if (keep === "src") setShared(ORDER, swapOrder(shared(ORDER) ?? [], src.id, to.id, !plan.gone));
    // Focus the moved one (for a whole tab, the one it's named after); showing it if it isn't.
    const first = d.kind === "pane" ? d.terminal : src.listed.find((p) => p.terminal)?.terminal ?? src.panes.find((p) => p.terminal)?.terminal;
    if (!(keep === "src" && d.kind === "tab")) {
      if (first) run("pane.focus", { terminal: first });
      else select(to);
    }
    // A zoomed pane there would hide the newcomer.
    const zoomed = panes().find((p) => p.tab === full(plan.container) && p.zoomed);
    if (zoomed) run("pane.zoom", { pane: zoomed.pane });
    return true;
  }

  // The same in steps, with Herdr's commands: the target tab is shown and focused, then each
  // terminal is parked (its pane goes, it keeps running) and given a pane beside the focused one.
  // The tab they left goes with its last pane.
  async mergeByKeep(cx, d, dst) {
    const src = allTabs().find((t) => t.id === d.id);
    const moving = d.kind === "pane" ? [d.terminal] : (src?.panes ?? []).map((p) => p.terminal).filter(Boolean);
    const anchor = [...dst.listed, ...dst.panes].find((p) => p.terminal)?.pane;
    if (!moving.length || !anchor) return;
    select(dst);
    run("pane.focus", { pane: anchor });
    await cx.sleep(150);
    for (const terminal of moving) {
      run("terminal.park", { terminal });
      if (!(await this.shown(cx, terminal, false))) continue;
      run("terminal.keep", { terminal, place: d.alt ? "down" : "right" });
      await this.shown(cx, terminal, true);
    }
    cx.notify();
  }

  // A pane of a split becomes a tab of its own, in the same space: its terminal is parked (its
  // pane goes; it keeps running) and kept as a new tab.
  async splitOut(cx, terminal) {
    const src = allTabs().find((t) => t.panes.some((p) => p.terminal === terminal));
    if (!terminal || !src || src.panes.length < 2) return;
    run("space.select", { id: src.space });
    run("terminal.park", { terminal });
    if (!(await this.shown(cx, terminal, false))) return;
    run("terminal.keep", { terminal, place: "tab" });
    if (await this.shown(cx, terminal, true)) {
      // A tab made for a kept terminal is named after it ("t2v"): give it Herdr's own name.
      const tab = panes().find((p) => p.terminal === terminal)?.tab;
      if (tab) run("tab.rename", { id: tab, name: "" });
    }
    cx.notify();
  }

  // ---- workers kept as tabs (the keep-worker design, 2026-11-17)

  // A worker (a running terminal with no pane, such as an agent's hc child) becomes a tab on its
  // own machine, and the view goes there. Herdr's terminal.keep puts it in the shown space and
  // refuses another machine's terminal, so a space on its machine shows first: the shown one if
  // it's there, else that machine's first, else a new one, whose own first tab (a shell) then
  // goes. The tab takes the worker's hc name, as the Agents list shows it, and sits right after
  // its starter's tab in the bar (placeKept); the left panel and the bar file it with its
  // starter (projects.js starters). One already in a pane is just shown.
  async keepWorker(cx, terminal) {
    if (!terminal || this.keeping) return;
    if (panes().some((p) => p.terminal === terminal)) { run("pane.focus", { terminal }); return; }
    const term = terminals().find((t) => t.address === terminal);
    if (term?.state !== "live") return;
    const machine = machineOf(terminal);
    if (down(machine)) { this.machineNotice(machine); return; }
    this.keeping = true;
    try {
      const mine = (s) => (s.machine ?? null) === machine;
      let space = spaces().find((s) => s.active && mine(s)) ?? spaces().find(mine);
      let shells = [];
      if (!space) {
        const before = new Set(spaces().map((s) => s.id));
        run("space.new", { machine: machine ?? "" });
        for (let i = 0; i < 100 && !space?.tabs?.length; i++) {
          await cx.sleep(100);
          space = spaces().find((s) => !before.has(s.id) && mine(s));
        }
        if (!space?.tabs?.length) return;
        shells = space.tabs.map((t) => t.id);
      } else if (!space.active) {
        // Selecting that space would show its own tab first, and whatever follows focus would
        // take that tab's agent as looked at: Herdr drops its done mark, ⌃Tab's order and the
        // Projects panel's open pill move to it. A blank tab (a mod pane, so nothing starts on
        // that machine) is shown there instead, and goes once the worker has its tab.
        const before = new Set(space.tabs.map((t) => t.id));
        run("tab.new", { space: space.id, mod: "my-peek", props: { blank: true } });
        let blank = null;
        for (let i = 0; i < 100 && !blank; i++) {
          await cx.sleep(50);
          const s = spaces().find((x) => x.id === space.id);
          blank = s?.active ? s.tabs.find((t) => !before.has(t.id) && t.active) : null;
        }
        if (!blank) return;
        shells = [blank.id];
      }
      run("terminal.keep", { terminal, place: "tab" });
      if (!(await this.shown(cx, terminal, true))) return;
      const tab = panes().find((p) => p.terminal === terminal)?.tab;
      // Herdr names a tab made for a kept terminal after its address ("t44"): give it Herdr's own
      // name, which follows the agent's session name (one name: a /rename shows in the tab and
      // the Agents list; a fixed name here would hide it). A worker started by hc-workers has its
      // hc name as its session name (claude -n).
      if (tab) run("tab.rename", { id: tab, name: "" });
      run("pane.focus", { terminal });
      for (const id of shells) if (id !== tab) run("tab.close", { id, confirmed: true });
      if (tab) this.placeKept(tab);
    } finally {
      this.keeping = false;
      cx.notify();
    }
  }

  // A kept worker's tab in the bar: right after its starter's tab and the ones kept from it
  // before, in the tabs' dragged order (ORDER), as a drag there would put it.
  placeKept(id) {
    const tabs = allTabs(), me = tabs.find((t) => t.id === id);
    if (!me?.starter) return;
    const st = projectState();
    const groups = tabGroups(tabs, st, tabProject(me, st), { home: home(), pills: shared(PILLS) ?? [], order: shared(ORDER) ?? [] });
    const ids = groups.find((g) => g.tabs.some((t) => t.id === id))?.tabs.map((t) => t.id).filter((x) => x !== id) ?? [];
    const by = new Map(tabs.map((t) => [t.id, t]));
    let i = ids.findIndex((x) => by.get(x)?.panes.some((p) => p.terminal === me.starter));
    if (i < 0) return;
    while (i + 1 < ids.length && by.get(ids[i + 1])?.starter === me.starter) i++;
    ids.splice(i + 1, 0, id);
    setShared(ORDER, withGroup(shared(ORDER) ?? [], ids));
  }

  // A kept worker goes back under its starter, still running (terminal.park: its pane goes, and
  // its tab with it when it was alone there). When that was the tab shown, its starter's shows
  // instead of whatever Herdr would show next; else the view stays where it is.
  async sendBack(cx, terminal) {
    const all = panes(), mine = all.find((p) => p.terminal === terminal);
    if (!mine) return;
    const alone = all.filter((p) => p.tab === mine.tab).length === 1;
    if (alone && focused()?.tab === mine.tab) {
      const boss = starters(terminals(), all).get(terminal);
      if (boss) run("pane.focus", { pane: boss.pane });
    }
    run("terminal.park", { terminal });
    await this.shown(cx, terminal, false);
    cx.notify();
  }

  // ---- Explain in codex / Explain in agy (the pane menu, mods/my-menu; explain.js)

  // The text selected in a pane that shows Claude Code goes to a new Codex or agy right below it, in
  // a quarter of its height. The new one is the pane's hc child (under it in the Agents list, and
  // ends with it), called "explain-<the session's name>": agent-note gives its session the name in the
  // label note.name. It starts where that Claude runs: on its machine, in its folder; for an hcs pane
  // attached here from there, as a split of it would be.
  async explain(cx, { agent, pane, text }) {
    const p = panes().find((x) => x.pane === pane);
    if (!p?.terminal) return;
    const all = terminals(), via = this.attachedHere(p), machine = machineOf(p.terminal);
    const address = via?.address ?? p.terminal, here = shared(LOCAL_KEY);
    const title = nameOf({ ...p, address: p.terminal }), name = title === p.program?.name ? null : title;
    const names = namesFor(name ?? localId(address), new Set(all.filter((t) => t.state === "live").map((t) => t.name)));
    const node = nodeOf((via?.term ?? all.find((t) => t.address === address))?.labels);
    let argv = AGENTS[agent](promptFor(address.includes("/") || !here ? address : `${here}/${address}`, name, text));
    if (node) argv = nodeArgv(node, argv);
    const label = ["--label", `note.name=${names.session}`];
    const r = await hc(["run", "--bg", "--json", "--keep", "--no-notify", "--name", names.hc, "--parent", p.terminal,
      ...(machine ? ["--on", machine] : []), ...(p.cwd ? ["--cwd", p.cwd] : []),
      ...(via ? ["--", ...hcsOpen(home(), via.machine, via.cwd, argv, label)] : [...label, "--", ...loginArgv(argv)])]);
    let got = null;
    try { got = JSON.parse(r.stdout || r.stderr); } catch {}
    const terminal = got?.address;
    if (!terminal) {
      notify({ title: `Couldn't start ${agent}`, body: got?.error?.message ?? r.stderr, level: "error" });
      return;
    }
    const at = await editLayout(machine, (value) => insertBelow(value, { tab: localId(p.tab), pane: localId(pane), terminal: localId(terminal), share: 1 / 4 }));
    if (at) await hc(["label", terminal, `herdr.space=${at.space}`, `herdr.tab=${at.tab}`]);
    else { // Herdr's own way, half and half
      run("pane.focus", { pane });
      run("terminal.keep", { terminal, place: "down" });
    }
    if (!(await this.shown(cx, terminal, true))) return;
    // Zoomed, the pane would hide it.
    if (panes().find((x) => x.pane === pane)?.zoomed) run("pane.zoom", { pane });
    if (focused()?.tab === p.tab) run("pane.focus", { terminal });
  }

  // ---- drawing

  programIcon(t, program) {
    if (!program?.icon) return null;
    return program.tint ? svg(program.icon).size(14).flex_none().text_color(t.muted) : image(program.icon).size(14).flex_none();
  }

  // An agent's state. Done is a check, never a dot: dots mean groups here.
  mark(t, status) {
    if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
    if (status === "done") return svg("mods/workspace-chrome/check.svg").size(12).flex_none().text_color(t.ansi4 ?? t.done);
    if (status === "blocked") return div().size(14).flex_none().rounded(4).bg(faint(t.blocked, "2e", t.hover)).text_size(10.5).font_bold()
      .text_color(t.blocked).flex().items_center().justify_center().child("!");
    return null;
  }

  // One pane a tab lists (its agents: terminals beside them aren't): its program, name and
  // state. When it lists more than one, pressing one drags that pane.
  segment(t, tab, p, i) {
    const icon = this.programIcon(t, p.program), m = this.mark(t, p.status);
    const many = tab.listed.length > 1;
    return h_flex().id(`seg-${hash(p.pane)}`).gap(7).items_center().min_w(0)
      .when(many && Boolean(p.terminal), (el) => el.on_mouse_down("left", () => { this.pressPane = { pane: p.pane, terminal: p.terminal, name: p.name, program: p.program }; }))
      .when(i > 0, (el) => el.child(div().w(1).h(14).mr(2).flex_none().bg(t.border)))
      .when(Boolean(icon), (el) => el.child(icon))
      .child(div().max_w(170).truncate().child(p.name))
      .when(Boolean(m), (el) => el.child(m));
  }

  // A tab: its number first (⌘1–⌘8 pick that one, ⌘9 the last: one number per tab, a split's
  // too, counted left to right with folded groups keeping theirs), one step dimmer than its
  // name. Only its own background says it's the shown one. It always keeps room for its close
  // button (shown on the shown tab and under the pointer), so picking a tab changes no width.
  // While a tab is dragged, everything stays gray: the tab it would join turns the hover gray
  // and shows a split icon, a gray line marks where it would move to instead, and another
  // machine's tab doesn't light up (the pointer says no).
  tab(t, g, tab, color, active) {
    const on = tab.id === active, d = this.drag, to = d?.moved ? this.target() : null;
    const aimed = to && !to.blank && to.tab.id === tab.id ? to.zone : null;
    const lifted = d?.moved && d.id === tab.id && d.kind === "tab";
    const num = this.nums.get(tab.id);
    return h_flex().id(`tab-${tab.id}`).relative().h(29).pl(8).pr(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
      .border(1).border_color(t.chrome).bg(on ? t.raised : t.chrome).text_color(on ? t.foreground : t.muted)
      .when(!on && !d?.moved, (el) => el.hover((s) => s.bg(t.hover)))
      .on_hover((inside, cx) => {
        if (inside && this.hoverTab !== tab.id) { this.hoverTab = tab.id; cx.notify(); }
        else if (!inside && this.hoverTab === tab.id) { this.hoverTab = null; cx.notify(); }
      })
      .when(lifted, (el) => el.opacity(0.4))
      .when(aimed === "merge", (el) => el.bg(t.hover))
      .when(aimed === "deny", (el) => el.cursor_not_allowed())
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation(); // a press on a tab doesn't drag the window
        const p = this.pressPane;
        this.pressPane = null;
        // A double-click renames it (Herdr asks for the name); a tab with one Claude or Antigravity
        // names its session so (rename.js).
        if (e.click_count === 2) { run("tab.rename", { id: tab.id }); return; }
        this.press(p ? { kind: "pane", id: tab.id, ...p } : { kind: "tab", id: tab.id, name: tab.listed[0]?.name, program: tab.listed[0]?.program, count: tab.listed.length }, e);
      })
      .on_mouse_move((e) => { if (this.drag) this.hit = { id: tab.id, x: e.local_position.x / (e.bounds?.width || 1) }; })
      // A release that ends a drag isn't a click.
      .on_click(() => { if (!this.drag?.moved) select(tab); })
      // Right-click: Herdr's tab menu (mods/my-menu), led by a kept worker's way back under its
      // starter (named as the bar names it), then a split's names, each of which can move to a
      // tab of its own.
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        const boss = tab.starter ? this.view.flatMap((g) => g.tabs).flatMap((x) => x.listed).find((p) => p.terminal === tab.starter) : null;
        const back = tab.starter ? [[`Send back to ${boss?.name || tab.starter}`, `my-tabs.sendback ${tab.listed[0].terminal}`]] : [];
        const split = tab.listed.length > 1 ? tab.listed.filter((p) => p.terminal).map((p) => [`Move ${p.name} to new tab`, `my-tabs.split-out ${p.terminal}`]) : [];
        const extra = [...back, ...split];
        openOverlay({ mod: "my-menu", kind: "popup", width: extra.length ? 260 : 200, props: { tab: "tab", target: { id: tab.id, space: tab.space }, extra } });
      })
      .when(num != null, (el) => el.child(div().min_w(7).flex_none().flex().justify_center().text_size(11).font_semibold()
        .text_color(on ? t.muted : t.dim).child(String(num))))
      .children(tab.listed.map((p, i) => this.segment(t, tab, p, i)))
      .child(div().id(`close-${tab.id}`).size(14).flex_none().flex().items_center().justify_center().rounded(4).text_color(t.dim)
        .opacity(on || this.hoverTab === tab.id ? 1 : 0).hover((s) => s.text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); this.closeTab(cx, tab.id); }).child(svg("mods/pane/close.svg").size(12)))
      .when(aimed === "merge", (el) => el.child(svg("mods/workspace-chrome/panel-right.svg").size(13).flex_none().text_color(t.muted)))
      .when(aimed === "before" || aimed === "after", (el) => el.child(div().absolute().top(4).bottom(4).w(2).rounded(1).bg(t.muted)
        .when(aimed === "before", (line) => line.left(-5)).when(aimed === "after", (line) => line.right(-5))));
  }

  // A directory with one tab (a split counts as one) is no group: just the tab, with no dot or
  // line, never folded (a fold left from when it had more mustn't hide it).
  // A group, with no name: a dot in its directory's color (on hover it names the directory, a click folds the group and leaves the dot and its tab count), its
  // tabs, and a thin line in that color, equally strong all along, under all of it.
  group(t, g, color, active) {
    if (g.tabs.length === 1) return h_flex().id(`group-${hash(g.key)}`).h_full().flex_none().items_center().child(this.tab(t, g, g.tabs[0], color, active));
    const folded = this.folded.has(g.key);
    const dot = h_flex().id(`grp-${hash(g.key)}`).h(29).px(7).gap(5).flex_none().items_center().rounded(7)
      .text_size(11.5).font_semibold().text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(`${g.machine ?? (shared(LOCAL_KEY) || "local")} · ${shortPath(g.path, g.machine ? null : home())}`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { folded ? this.folded.delete(g.key) : this.folded.add(g.key); this.saveFolds(); cx.notify(); })
      .child(div().size(7).flex_none().rounded(4).bg(color))
      .when(folded, (el) => el.child(String(g.tabs.length)));
    return h_flex().id(`group-${hash(g.key)}`).relative().h_full().flex_none().gap(2).items_center()
      .child(dot)
      .when(!folded, (el) => el.children(g.tabs.map((tab) => this.tab(t, g, tab, color, active))))
      .child(div().absolute().left(2).right(2).bottom(3).h(1).rounded(1).bg(faint(color, "b3", color)));
  }

  // The dragged tab or pane, where the pointer holds it: it looks like the shown tab, lifted.
  // Pointer positions are screen pixels; sizes are scaled by the zoom setting, so the offset is
  // divided by it.
  ghost(t) {
    const d = this.drag;
    // Dragged down out of the bar, it can't follow the pointer: the bar's "New tab" slot shows instead.
    if (!d?.moved || !d.at || d.out) return null;
    const z = Number(settings()?.zoom) || 1, icon = this.programIcon(t, d.program);
    return h_flex().absolute().left((d.at.x - d.grab.x) / z).top((d.at.y - d.grab.y) / z).h(29).px(10).gap(7).rounded(7).items_center()
      .text_size(12.8).text_color(t.foreground).border(1).border_color(t.border).bg(t.raised).shadow_md()
      .when(Boolean(icon), (el) => el.child(icon))
      .child(div().max_w(170).truncate().child(d.name ?? ""))
      .when(d.kind === "tab" && d.count > 1, (el) => el.child(div().text_color(t.muted).child(`+${d.count - 1}`)));
  }

  render(cx) {
    const t = theme();
    if (props()?.closeAsk) return askView(t, props(), terminals(), this, cx);
    if (props()?.updateReport) return reportView(t, props(), this, cx);
    const space = spaces().find(p => p.active);
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    // Herdr redraws the bar when focus moves (it reads focused()): this is where moves are noted.
    this.visit();
    this.track();
    // And when tabs and panes change: a tab a person renamed, an agent's pane gone by itself.
    this.noteRenames(cx);
    this.noteExits(cx);
    // And when panes change, or the window comes to the front: which session each attach pane
    // shows, and which finished one you're looking at now.
    const terms = terminals();
    this.mapJobs(terms);
    this.readRemote(terms);
    this.lookJobs();
    this.mirrorSeen(terms);
    const { st, project, groups } = this.bar();
    if (this.published !== project) { this.published = project; setShared(SHOWN, { project }); }
    // Each directory's color (the left panel gives most; this one, to directories with no pill):
    // colors already given to the project's directories, and its icon's, count as used.
    const stored = shared(DIRCOLORS) ?? {};
    const owned = Object.keys(stored).filter((k) => ownerOf(k, st.projects, st.loose) === project);
    const icon = project === null ? null : (shared(ICONS) ?? {})[project]?.color ?? null;
    const given = withDirColors(stored, [{ keys: [...new Set([...groups.filter((g) => !g.terminal).map((g) => g.key), ...owned])], icon }]);
    if (given) setShared(DIRCOLORS, given);
    const colors = given ?? stored;
    this.view = groups;
    // Every tab's number, folded groups' too (nthTab counts the same way).
    this.nums = new Map(groups.flatMap((g) => g.tabs).map((x, i) => [x.id, i + 1]));
    const active = focused()?.tab ?? null;
    // What the bar shows, for track(): if this tab goes away, its neighbour here follows.
    const ids = groups.flatMap((g) => g.tabs).map((x) => x.id);
    this.lastShown = active && ids.includes(active) ? { tab: active, project, list: ids } : null;
    const flat = groups.filter((g) => g.tabs.length === 1 || !this.folded.has(g.key)).flatMap((g) => g.tabs);
    const to = this.drag?.moved ? this.target() : null;
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    this.syncPanel(space, panel, body, enabled);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        }).child(svg(icon).size(14)).child(label);
    };
    // my-tabs: opens the agent-deck Overview dialog (every agent and terminal on every
    // machine), the same as cmd-shift-o; mod.open toggles it.
    const overviewButton = h_flex().id("overview-open").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
      .text_size(12).bg(t.chrome).text_color(t.muted)
      .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
      .tooltip("Every agent and terminal on every machine (⌘⇧O)")
      .on_click(() => run("mod.open", { name: "agent-deck-overview" }))
      .child(svg("mods/workspace-chrome/layers.svg").size(14)).child("Overview");
    const ghost = this.ghost(t);
    return h_flex().id("tabs-bar").relative().overflow_hidden().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      // Drags. Each tab notes that the pointer is over it (this.hit) before this hears the move.
      .on_mouse_move((e, cx) => this.dragMove(e, cx))
      .on_mouse_up("left", (_e, cx) => this.drop(cx))
      // Out: see leave(). Back in with a pane still in hand: an ordinary drag again.
      .on_hover((inside, cx) => {
        if (!inside) this.leave(cx);
        else if (this.drag?.out) { this.drag.out = false; cx.notify(); }
      })
      // The wheel goes through the shown tabs.
      .on_scroll_wheel(e => {
        if (Math.abs(e.delta.y) < 1 || !flat.length) return;
        const i = flat.findIndex((x) => x.id === active), step = e.delta.y > 0 ? -1 : 1;
        select(flat[((i < 0 ? 0 : i + step) + flat.length) % flat.length]);
      })
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(13).overflow_x_scrollbar()
        .when(!groups.length, (el) => el.child(div().px(6).text_size(12).text_color(t.dim).child(`No tabs in ${project ?? "Unsorted"} yet`)))
        .children(groups.map((g) => this.group(t, g, colors[g.key] ?? t.accent, active)))
        // One pane of a split let go here becomes a tab of its own.
        .when(Boolean(to?.blank), (el) => el.child(h_flex().h(29).px(12).ml(6).flex_none().items_center().rounded(7)
          .bg(t.hover).text_size(12).text_color(t.muted).child("New tab"))))
      .child(button("tab-new", "+", () => openOverlay({ mod: "my-new-menu", kind: "popup", width: 250, height: 512 })))
      .child(overviewButton)
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/my-tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/my-tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/my-tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))))
      .when(Boolean(ghost), el => el.child(ghost));
  }
}
