// my-new-menu: a copy of Herdr's shipped `new-menu` (the tab bar's +; Herdr puts its own back at
// every start). Herdr's code (Apache License 2.0, https://github.com/herdrdev/herdr-app), with one
// change: from a pane hcs attached a shell on another machine to (projects.js attachedOf, a copy
// of my-projects/model.js made by build.sh), it opens as a pane opened on that machine would:
// Terminal and the agents (that machine's) start there, in that folder, attached in the new tab
// (hcs-open: projects.js hcsOpen), and a worktree is that folder's, on that machine.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, spaces, panes, knownAgents, run, openOverlay, closeOverlay, props, window, keys, shared, setShared, terminals, home } from "herdr";
import { attachedOf, hcsOpen } from "./projects.js";

// The focused pane, when hcs attached a shell on another machine to it: { machine, cwd } of what
// it shows, and the pane; else null. Only for a terminal on this computer, where hcs-open is.
function attachedHere() {
  const p = panes().find((x) => x.focused);
  const shows = p?.terminal && !p.terminal.includes("/") ? attachedOf(p.terminal, terminals()) : null;
  return shows?.machine ? { machine: shows.machine, cwd: shows.cwd, pane: p } : null;
}


// The last agents each machine reported, shown at once while knownAgents() checks again.
const KNOWN = "new-menu.agents";

function shortcut(name) {
  const k = keys().find(b => b.section === "global" && b.action === name);
  if (!k?.keys.trim()) return "";
  const mac = window()?.platform === "macos";
  const names = mac ? { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘", fn: "fn" } : { ctrl: "Ctrl", alt: "Alt", shift: "Shift", cmd: "Super", fn: "Fn" };
  const alias = { secondary: mac ? "cmd" : "ctrl", super: "cmd", win: "cmd" };
  return k.keys.trim().split(/\s+/).map(stroke => {
    const parts = stroke.split("-");
    let key = parts.pop();
    if (key === "") { key = "-"; parts.pop(); }
    const held = new Set(parts.map(m => alias[m.toLowerCase()] ?? m.toLowerCase()));
    if (/^[A-Z]$/.test(key)) held.add("shift");
    const label = key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1).toLowerCase();
    return [...Object.keys(names).filter(m => held.has(m)).map(m => names[m]), label].join(mac ? "" : "+");
  }).join(" ");
}

export default class NewMenu extends View {
  init(_props, cx) {
    this.shows = attachedHere();
    const machine = this.shows?.machine ?? spaces().find(s => s.active)?.machine;
    const where = machine ?? "";
    this.agents = shared(KNOWN)?.[where] ?? [];
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async cx => {
      try {
        this.agents = await knownAgents({ on: machine });
        setShared(KNOWN, { ...shared(KNOWN), [where]: this.agents });
      }
      catch { this.failed = true; }
      cx.notify();
    });
  }
  // A tab with a terminal (agent: null) or an agent; through hcs-open on the machine an hcs pane shows.
  start(space, agent) {
    if (this.shows) {
      const folder = this.shows.pane.cwd;
      return run("tab.new", { ...(agent ? { name: agent.name } : {}), space: space?.id, ...(folder ? { folder } : {}), argv: hcsOpen(home(), this.shows.machine, this.shows.cwd, agent?.run ?? []) });
    }
    run("tab.new", agent ? { name: agent.name, space: space?.id, argv: agent.run } : { space: space?.id });
  }
  // The worktree dialog's props: an hcs pane's folder on its machine (a repo without a space).
  worktree(space, action) {
    return this.shows ? { folder: this.shows.cwd, machine: this.shows.machine, action } : { space: space?.id, folder: panes().find(p => p.focused)?.cwd, action };
  }
  row(id, icon, name, action, hint = "", enabled = true) {
    const t = theme();
    return h_flex().id(id).h(31).px(9).gap(10).rounded(7).items_center().flex_none()
      .text_color(enabled ? t.foreground : t.dim).when(enabled, el => el.hover(s => s.bg(t.selected)))
      .on_click(() => { if (enabled) { closeOverlay(props().overlay); action(); } })
      .child(icon).child(div().flex_1().child(name)).child(div().text_size(11).text_color(t.dim).child(hint));
  }
  render() {
    const t = theme();
    const space = spaces().find(s => s.active);
    const installed = this.agents.filter(a => a.installed);
    const choices = this.failed ? installed : [...installed, ...this.agents.filter(a => !a.installed).slice(0, 2)];
    return v_flex().min_h(0).w_full().h(Math.min(491, 167 + Math.max(1, choices.length + (this.failed ? 1 : 0)) * 31)).bg(t.popover).p(5).text_size(12.8)
      .id("new-menu").track_focus(this.handle)
      .on_key_down((e) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        const agent = /^[1-9]$/.test(e.key) ? installed[Number(e.key) - 1] : null;
        if (!agent) return;
        closeOverlay(props().overlay);
        this.start(space, agent);
      })
      .child(this.row("terminal", svg("icons/shell.svg").size(14), this.shows ? `Terminal on ${this.shows.machine}` : "Terminal", () => this.start(space, null), shortcut("tab.new")))
      .child(div().px(9).pt(8).pb(4).text_size(11).text_color(t.dim).child(this.shows ? `Start an agent on ${this.shows.machine}` : "Start an agent"))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar()
        .children(choices.map((a, i) => this.row(a.key, a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14), a.name,
          () => this.start(space, a), a.installed ? (i < 9 ? String(i + 1) : "") : "not installed", a.installed)))
        .when(this.failed || this.agents.length === 0, el => el.child(div().px(9).py(6).text_color(t.dim).child(this.failed ? "Could not check installed agents" : "Checking installed agents…"))))
      .child(div().h(1).mx(4).my(5).bg(t.border))
      .child(this.row("space", div().w(14).child("+"), "New space", () => run("space.new"), shortcut("space.new")))
      .child(this.row("worktree", svg("mods/workspace-chrome/branch.svg").size(14), "New worktree…", () => openOverlay({ mod: "worktree", kind: "dialog", width: 460, height: 280, props: this.worktree(space, "new") }), "", Boolean(space) || Boolean(this.shows)))
      .child(this.row("worktree-open", svg("mods/workspace-chrome/branch.svg").size(14), "Open worktree\u2026", () => openOverlay({ mod: "worktree", kind: "dialog", width: 560, height: 480, props: this.worktree(space, "open") }), "", Boolean(space) || Boolean(this.shows)));
  }
}
