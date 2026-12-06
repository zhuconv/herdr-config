// Agents in grouped or priority views; parents take their most urgent sub-agent's place.
// A viewed done agent stays in Done until left.
// my-agents: a Bg group at the bottom, for agents you put there (the bell on a row): one rings
// only when it needs you, and (by priority) waits in Needs you then. Its finishing makes no sound
// or toast (mods/my-toast), ⌘G passes it by (mods/my-tabs waiting.js), and the phone stays quiet
// (mobile/hub/push.js): all of them read its terminal's label (projects.js BG).
// my-agents: drag a pinned agent up or down to reorder Pinned: its row lifts and follows the
// pointer, and the others slide apart where it would land (sortable.js, shared with the Projects
// panel's project rows). The order holds still after that, whatever their states (pins.js).

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, hc, settings } from "herdr";
import { agentKeys, withBackground, sessionTitle, projectOf, starters, filedPane, attachedOf, LOCAL_KEY, BG, inBg, parentOf } from "./projects.js";
import { PIN_ORDER, placeOf, byPlace, newPlaces } from "./pins.js";
import { Sortable, MOTION, liftColors } from "./sortable.js";

// my-agents: background sessions too (`claude attach` to one), which Herdr's agents() leaves
// out: projects.js withBackground (a copy of mods/my-projects/model.js).
// my-agents: a row reads "agent · project" with a small machine tag, the project as the left
// panel (mods/my-projects) files it, from its shared "my-projects.state".
const PROJECTS = "my-projects.state";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(sessionTitle(l));
  const telling = live && live !== prog && !/^[~/]|^[A-Za-z]:\\/.test(live) && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
const kidStatus = (k, listed) => {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[0];
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

export default class Agents extends View {
  init(_props, cx) {
    if (props()?.sortMenu) return;
    this.folded = new Set();
    // Each agent's last state and when it changed (ms), kept across restarts.
    this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}");
    this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]");
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    // Bg moves asked for (address -> in Bg), shown until the core echoes the label.
    this.bgWant = new Map();
    // A pinned agent being dragged to a new place in Pinned (sortable.js).
    this.pinSort = new Sortable("pin");
    // Places a drop just gave (address -> place; null: none), shown until the labels come back.
    this.pinWant = new Map();
    this.pinView = []; // Pinned as drawn: addresses, in order
    this.places = new Map(); // and each one's place
    cx.timer.every(30000, (cx) => cx.notify());
  }

  // Writes pinned agents' places ([address, place]; null clears one). A failed write puts that
  // agent back where it was.
  setPlaces(entries, cx) {
    for (const [address, place] of entries) {
      this.pinWant.set(address, place);
      cx.spawn(async (cx) => {
        let ok = false;
        try { ok = (await hc(["label", address, `${PIN_ORDER}=${place ?? ""}`])).code === 0; } catch {}
        if (!ok && this.pinWant.get(address) === place) {
          this.pinWant.delete(address);
          cx.notify();
        }
      });
    }
  }

  // In the Bg group: its terminal's label (projects.js BG), or the move just asked for.
  isBg(a, termOf) {
    return this.bgWant.get(a.address) ?? inBg(termOf.get(a.address)?.labels);
  }

  // A failed write puts the row back. A pane hcs attached a shell on another machine to: the
  // session it shows gets the label too, which the phone's hub reads (projects.js attachedOf).
  setBg(address, on, cx) {
    this.bgWant.set(address, on);
    const shows = attachedOf(address, terminals());
    if (shows?.machine) hc(["label", shows.address, `${BG}=${on ? "1" : ""}`]).catch(() => {});
    cx.spawn(async (cx) => {
      let ok = false;
      try { ok = (await hc(["label", address, `${BG}=${on ? "1" : ""}`])).code === 0; } catch {}
      if (!ok && this.bgWant.get(address) === on) {
        this.bgWant.delete(address);
        cx.notify();
      }
    });
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  // When its state last changed: the core's time (Herdr 0.1.19's AgentInfo.since), right even
  // for a change made while this window was closed or the Mac asleep; else this list's own stamp
  // (track), for an agent whose core doesn't say (an older core's remote agents, a background one).
  since(a) {
    return a.since ?? this.changed[a.address]?.at ?? 0;
  }

  // Looking at a done agent makes it idle; it stays with Done until you leave
  // it rather than drop away under you. Any other change moves it at once.
  hold(list) {
    const cur = list.find((a) => a.focused);
    const same = cur && cur.address === this.held?.address;
    // Arriving, or any change but done turning idle, sets what it was.
    if (!same || cur.status !== "idle") this.held = cur ? { address: cur.address, rank: RANK[cur.status] ?? 0 } : null;
  }

  rank(a) {
    const sawDone = a.address === this.held?.address && this.held.rank === RANK.done && a.status === "idle";
    return sawDone ? RANK.done : RANK[a.status] ?? 0;
  }

  sortMenu(t) {
    const on = sortOf().id;
    return v_flex()
      .w_full()
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("Sort agents"))
      .children(SORTS.map((s) => h_flex()
        .id(`sort-${s.id}`)
        .h(31)
        .px(8)
        .gap(9)
        .rounded(7)
        .items_center()
        .text_color(t.foreground)
        .hover((el) => el.bg(t.hover))
        .on_click(() => {
          setShared("agents.sort", s.id);
          closeOverlay(props().overlay);
        })
        .child(svg(`mods/workspace-chrome/${s.icon}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(s.label))
        .when(s.id === on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.foreground)))));
  }

  // A look at a worker with no pane: mods/my-tabs' peek, whose keep is this list's (my-peek).
  peek(addr) {
    run(`my-tabs.peek ${addr}`);
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it. A shell hcs
  // opened from it (label hcs) is the other machine's side of its pane, not a sub-agent: what
  // runs under that shell shows in its place. A worker whose manager now runs in another
  // terminal shows under that one (parentOf()).
  tree(all, addr, lead = []) {
    const up = parentOf(all);
    const kidsOf = (a) => all.filter((k) => up(k) === a && k.state === "live").flatMap((k) => (k.labels?.hcs ? kidsOf(k.address) : [k]));
    const kids = kidsOf(addr);
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  // A worker (an agent's hc child), under its starter, with its machine on the right when it's
  // another one. With no pane: a click peeks at it, and on hover a keep button (in its state's
  // place, as a top row's pin takes its time's) makes it a tab on its own machine (both through
  // mods/my-tabs, the peek's keep too). Kept (in a pane of its own): a click goes there.
  // Right-click: the worker menu (mods/my-menu), with the same.
  // inPane: the terminals shown in panes; on: the one focused or peeked at.
  subRow(t, s, on, compact, inPane) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = icon(k.program, 14, t.foreground);
    const here = k.address === on;
    const kept = inPane.has(k.address);
    const machine = k.address.includes("/") ? k.address.split("/")[0] : null;
    const keep = div()
      .id(`keep-${k.address}`)
      .size(20)
      .mr(-4)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(5)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(`Keep as a tab on ${machine ?? (shared(LOCAL_KEY) || "local")}`)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(`my-tabs.keep ${k.address}`);
        this.hoveredSub = null;
        cx.notify();
      })
      .child(svg("mods/my-menu/pop-out.svg").size(14));
    return h_flex()
      .id(`sub-${k.address}`)
      .pl(39)
      .pr(8)
      .rounded(8)
      .h(26)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(here, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_hover((inside, cx) => {
        if (inside) this.hoveredSub = k.address;
        else if (this.hoveredSub === k.address) this.hoveredSub = null;
        cx.notify();
      })
      .on_click(() => (kept ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "my-menu", kind: "popup", width: 240, props: { tab: "worker", target: { terminal: k.address } } });
      })
      .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", el => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), el => el.child(div().mr(8).child(pic)))
      .child(div().flex_1().truncate().text_color(here ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .when(Boolean(machine), el => el.child(div().flex_none().ml(6).mr(6).text_size(10).text_color(t.dim).child(machine)))
      .child(!kept && this.hoveredSub === k.address ? keep : this.status(t, { status: st }, compact));
  }

  // compact: a ! for blocked where a header already says "Needs you".
  status(t, a, compact = false) {
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    // Idle: a ring; done: a dot.
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? color : t.dim + "00");
  }

  render(cx) {
    const t = theme();
    if (props()?.sortMenu) return this.sortMenu(t);
    const collapsed = narrow();
    const sort = sortOf();
    // my-agents: while the ⌃Tab popup is open (mods/agent-switcher), the highlight sits on
    // the agent it would switch to rather than the focused one: where you'd land.
    const picking = shared("my-tabs.switcher");
    const picked = picking?.list?.[picking.index] ?? null;
    // Read each snapshot once: every host read copies the whole list into JS.
    const paneList = panes(), spaceList = spaces(), all = terminals();
    const termOf = new Map(all.map((x) => [x.address, x]));
    for (const [addr, on] of this.bgWant) if (!termOf.has(addr) || inBg(termOf.get(addr).labels) === on) this.bgWant.delete(addr);
    for (const [addr, place] of this.pinWant) {
      if (!termOf.has(addr) || placeOf(termOf.get(addr).labels?.[PIN_ORDER]) === placeOf(place)) this.pinWant.delete(addr);
    }
    let list = withBackground(agents(), { panes: paneList, spaces: spaceList, terminals: all, keys: agentKeys(shared("new-menu.agents")) });
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    this.migratePins(all);
    // The agent focused; a worker peeked at has the keyboard with no pane (mods/my-tabs peek.js).
    const f = focused();
    const shown = f?.agent ?? null;
    const peeked = f && !f.pane ? f.terminal : null;
    const inPane = new Set(paneList.map((p) => p.terminal).filter(Boolean));
    const now = Date.now();
    this.track(list, now);
    this.hold(list);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const byPriority = sort.id === "priority";
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => RANK[kidStatus(s.t, this.listed)] ?? 0))]));
    const rankOf = (a) => urgency.get(a.address);
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    // my-agents: Pinned in its dragged order (pins.js), not by state.
    const placeNow = (a) => placeOf(this.pinWant.has(a.address) ? this.pinWant.get(a.address) : termOf.get(a.address)?.labels?.[PIN_ORDER]);
    const pinned = byPlace(list.filter((a) => a.pinned), placeNow);
    this.pinView = pinned.map((a) => a.address);
    this.places = new Map(pinned.map((a) => [a.address, placeNow(a)]));
    // Bg: what's in it, unless it needs you; a pinned one stays with Pinned.
    const quiet = (a) => !a.pinned && this.isBg(a, termOf) && !(byPriority && rankOf(a) === RANK.blocked);
    const bg = list.filter(quiet);
    const rest = list.filter((a) => !a.pinned && !quiet(a));
    list = [...pinned, ...rest, ...bg];
    setAgentOrder(list.map((a) => a.address));

    const withKids = (a, i) => {
      const subs = collapsed ? [] : this.tree(all, a.address);
      const r = row(a, i, subs);
      if (this.folded.has(a.address)) return [r];
      return [r, ...subs.map((s) => this.subRow(t, s, peeked ?? shown, byPriority, inPane))];
    };

    // The fold chevron; folded, the count too, colored by the most urgent one. shut: drawn
    // folded whatever it is (a lifted row travels without its workers).
    const fold = (a, subs, shut = false) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !shut && !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}${shut ? "-lifted" : ""}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    // A row's name is a tab someone named or the agent's own title, never an automatic
    // tab number unless two rows of a space would otherwise read the same.
    const leads = leadPanes(paneList);
    const tabs = new Map(spaceList.flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    // Each agent's project (null: Unsorted), from its pane's folder and its machine.
    const paneOf = new Map(paneList.map((p) => [p.pane, p]));
    const spaceOf = new Map(spaceList.flatMap((s) => (s.tabs ?? []).map((tab) => [tab.id, s])));
    const filed = shared(PROJECTS);
    // A kept worker's (a pinned one has a row of its own): its starter's (projects.js starters).
    const kept = starters(all, paneList);
    const projectBy = new Map(list.map((a) => {
      const p = filedPane(paneOf.get(a.pane) ?? { terminal: a.address, tab: a.tab }, kept);
      return [a.address, projectOf(p, termOf.get(p.terminal), spaceOf.get(p.tab ?? a.tab), filed, termOf)];
    }));
    const labels = new Map(list.map(a => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (sessionTitle(a) || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    // While a pinned agent is dragged, rows don't light up or show their buttons under the pointer.
    const dragging = this.pinSort.moving();
    const lc = liftColors(t);
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }

    // lifted: the copy a drag carries under the pointer (sortable.js): a step lighter, with an
    // edge and a shadow, and nothing in it to click.
    const row = (a, i, subs = [], lifted = false) => {
      // A pane hcs attached a shell on another machine to: what it shows (projects.js attachedOf).
      const shows = attachedOf(a.address, termOf);
      const pic = icon(shows?.term?.program ?? a.program, 16, t.foreground);
      const more = detail.get(a.address);
      // An agent on another machine (`vps/t7`) says which.
      const machine = shows ? shows.machine : a.address.includes("/") ? a.address.split("/")[0] : null;
      if (collapsed) {
        return h_flex()
          .id(`ag-${a.address}`)
          .h(26)
          .px(8)
          .flex_none()
          .items_center()
          .gap(4)
          .when(a.address === picked, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(t.muted).child(String(i + 1)))
          .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));
      }
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      const isPinned = a.pinned;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(isPinned ? "Unpin" : "Pin to the top")
        // Pressing it starts no drag.
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // An hcs pane: the session it shows too, which the phone lists (projects.js attachedOf).
          const shows = attachedOf(a.address, terminals());
          if (shows?.machine) hc(["label", shows.address, `herdr.pinned=${isPinned ? "" : "1"}`]).catch(() => {});
          // Unpinned, it gives up its place: pinned again, it starts at the bottom.
          if (isPinned && this.places.get(a.address) !== Infinity) this.setPlaces([[a.address, null]], cx);
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      const inGroup = this.isBg(a, termOf);
      const bell = div()
        .id(`bg-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(inGroup ? "Out of Bg: alerts as before" : "Move to Bg: alerts only when it needs you")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          this.setBg(a.address, !inGroup, cx);
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/my-agents/${inGroup ? "bell" : "bell-off"}.svg`).size(13));
      // An automatic tab number says nothing.
      // my-agents: the agent comes first, then its project, dimmed ("fix-login · web-app"),
      // in every view: a space header doesn't say the project. An Unsorted agent names none.
      // As in the ⌃Tab cards; the shipped list reads "local · herdr" (space, then agent).
      const name = more ?? (/^\d+$/.test(label(a)) ? a.program?.name || label(a) : label(a));
      const project = projectBy.get(a.address);
      return h_flex()
        .id(`${lifted ? "lifted" : "ag"}-${a.address}`)
        // A lifted row's 1 px edge comes out of its padding, so what's in it stays put as it lifts and lands.
        .px(lifted ? 7 : 8)
        .h(30)
        .flex_none()
        .rounded(8)
        .items_center()
        .gap(9)
        .when(lifted, (el) => el.bg(lc.bg).border_1().border_color(lc.edge).shadow_lg())
        .when(!lifted && (picked ? a.address === picked : a.focused), (el) => el.bg(t.selected))
        .cursor_pointer()
        .when(!lifted, (el) => el
          .when(!dragging, (el) => el.hover((s) => s.bg(t.hover)))
          .on_hover((on, cx) => {
            if (on) this.hovered = a.address;
            else if (this.hovered === a.address) this.hovered = null;
            cx.notify();
          })
          // my-agents: a pinned row is dragged from a press on it (sortable.js).
          .when(isPinned, (el) => el.on_mouse_down("left", (e, cx) => this.pinSort.press(a.address, this.pinView, e, cx)))
          // A release that ends a drag isn't a click.
          .on_click(() => { if (!this.pinSort.swallow()) run("pane.focus", { pane: a.pane }); }))
        .when(Boolean(pic), el => el.child(div().id(`agent-fold-${a.address}${lifted ? "-lifted" : ""}`)
          .when(subs.length > 0 && !lifted, el => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          })).child(pic)))
        .child(h_flex().flex_1().min_w(0).gap(5).items_center()
          .child(div().min_w(0).max_w(project ? 140 : 200).truncate().text_color(idle ? t.muted : t.foreground).child(name))
          .when(Boolean(project), el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`\u00b7 ${project}`))))
        .when(Boolean(machine), el => el.child(div().flex_none().text_size(10).text_color(t.dim).child(machine)))
        .when(subs.length > 0, el => el.child(fold(a, subs, lifted)))
        .when(this.hovered === a.address && !dragging, el => el.child(h_flex().flex_none().gap(2).items_center().child(bell).child(pin)))
        .when((this.hovered !== a.address || dragging) && Boolean(when), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
        .child(this.status(t, a, byPriority && !isPinned));
    };

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    for (const a of rest) {
      const r = rankOf(a) || RANK.idle;
      const id = byPriority ? `sec-${r}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: byPriority ? SECTION[r] : a.space_name || "", status: byPriority ? SECTION_STATUS[r] : null, members: [a] });
    }
    if (bg.length) groups.push({ id: "bg", label: "Bg", status: null, members: bg });

    // A group's header; it folds the group. Folded, it says how many and the most urgent state.
    const header = (g) => {
      const open = !this.folded.has(g.id);
      const top = g.members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
      return h_flex()
        .id(g.id)
        .px(8)
        .pt(8)
        .h(30)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
        .when(byPriority || !open, (el) => el.child(div().text_color(t.dim).child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(!byPriority && top && top !== "idle", (el) => el.child(this.status(t, { status: top }, true)))
          .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };
    // my-agents: Pinned as sortable.js lays it out: each pinned agent and its workers in one box
    // (its height is what a drag goes by), and while one is dragged, gaps between the others
    // that open and close. Sizes there are window px: the zoom scales a mod's.
    const z = Number(settings()?.zoom) || 1;
    const byAddr = new Map(pinned.map((a) => [a.address, a]));
    const pinBlock = (it, i) => {
      if (it.gap) return div().id(it.gap).flex_none().h(it.h / z).transition("height", MOTION);
      const a = byAddr.get(it.key);
      return v_flex().id(`pin-block-${a.address}`).flex_none()
        .on_size_change((size) => this.pinSort.size(a.address, size.height))
        .when(it.h != null, (el) => el.h(it.h / z).overflow_hidden().transition("height", MOTION))
        .children(withKids(a, i));
    };
    const rows = collapsed
      ? list.flatMap(withKids)
      : groups.flatMap((g) => [header(g), ...(this.folded.has(g.id) ? [] : g.id === "pinned" ? this.pinSort.items(this.pinView).map(pinBlock) : g.members.flatMap(withKids))]);
    // The row a drag carries, under the pointer; let go, it glides into its gap. The list sits
    // 8 px in from both sides, and below the root's 1 px top border.
    const lift = collapsed ? null : this.pinSort.lifted();
    const liftA = lift ? byAddr.get(lift.key) : null;
    const liftedRow = liftA
      ? div().id(lift.id).absolute().left(8).right(8).top(lift.top / z - 1)
        .when(lift.glide, (el) => el.transition("top", MOTION))
        .child(row(liftA, 0, this.tree(all, liftA.address), true))
      : null;
    const commit = (order, cx) => this.setPlaces(newPlaces(order, (a) => this.places.get(a) ?? Infinity), cx);

    return v_flex()
      .id("agents-root")
      .relative()
      .overflow_hidden()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      // my-agents: while a pinned row is pressed or dragged, the whole window's pointer moves and
      // the release, wherever they happen (sortable.js).
      .when(this.pinSort.active(), (el) => el
        .on_window_mouse_move((e, cx) => this.pinSort.move(e, cx))
        .on_window_mouse_up("left", (_e, cx) => this.pinSort.up(cx, commit)))
      .when(!collapsed, (el) =>
        el.child(
          h_flex()
            .px(16)
            .h(41)
            .pt(14)
            .pb(5)
            .flex_none()
            .items_center()
            .justify_between()
            .child(div().text_size(11.5).font_medium().text_color(t.dim).child("Agents"))
            .child(
              div()
                .id("ag-sort")
                .text_size(11)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(() => openOverlay({ mod: "my-agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }))
                .tooltip(`Sort agents: ${sort.label}`)
                .child(svg(`mods/workspace-chrome/${sort.icon}.svg`).size(14)),
            ),
        ),
      )
      .when(list.length === 0 && !collapsed, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(v_flex().id("ag-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scrollbar().mode("always").children(rows))
      .when(Boolean(liftedRow), (el) => el.child(liftedRow))
      .when(collapsed, (el) =>
        el.child(
          h_flex()
            .h(28)
            .items_center()
            .justify_center()
            .child(
              div()
                .id("collapse")
                .text_size(13)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(toggleSidebar)
                .child("»"),
            ),
        ),
      );
  }
}
