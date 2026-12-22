// Context menus (Herdr's items). Opened as a popup with
// props { tab: "pane" | "tab" | "space" | "global", target }.
// ↑/↓ move, Enter runs, Esc closes. An item is [label, command, args];
// a command "worktree" opens the worktree dialog instead.
// my-menu (a clone of Herdr's menu 0.1.15; the my-main layout's "terminal_menu", and the tab
// bar's right-click): a pane of a split can move to a tab of its own ("Move to new tab": mods/
// my-tabs "split-out"), and a tab's menu starts with the items its opener passes (props.extra).
// The Agents list's worker rows open it too (tab "worker", mods/my-agents). A fourth element
// of an item is a hint for the right, in place of its key; a fifth, an icon in its own colors.
// With text selected in a pane that shows Claude Code, its menu starts with Explain in codex and
// Explain in agy, and in pi and omp where they're installed (selected.js; mods/my-tabs explain).

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, openOverlay, theme, keys, terminals, terminalRows, spaces, panes, exec, shared } from "herdr";
import { parentOf } from "./projects.js";
import { onScreen, selectionText } from "./selected.js";

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

const clean = (s) => String(s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
const machineOf = (address) => (String(address ?? "").includes("/") ? String(address).split("/")[0] : null);

// A worker's starter, as Send back names it: the nearest of its ancestors with a pane (else its
// parent), by its hc name, else its program's title, as the Agents list shows them. Null for a
// terminal no other started. Its parent as parentOf() gives it: the terminal its manager's
// conversation runs in now, when hc's parent is gone.
function starterName(term, all) {
  const by = new Map(all.map((t) => [t.address, t])), ps = panes(), seen = new Set(), up = parentOf(all);
  let first = null;
  for (let a = up(term); a && !seen.has(a); a = up(by.get(a))) {
    seen.add(a);
    const t = by.get(a), p = ps.find((x) => x.terminal === a);
    first = first ?? (t?.name || a);
    if (p) return t?.name || clean(p.title) || a;
  }
  return first;
}

// A terminal's rows from..to (to not included), as many as terminalRows gives at once at a time.
function rows(terminal, from, to) {
  const out = [];
  for (let at = from; at < to; at += 128) out.push(...(terminalRows(terminal, at, Math.min(128, to - at))?.rows ?? []));
  return out;
}

// The text selected in a pane that shows Claude Code, or null (selected.js).
function selectedIn(target, cx) {
  const p = panes().find((x) => x.pane === target?.pane);
  if (!p?.terminal || !(String(p.app ?? "").toLowerCase().includes("claude") || p.program?.key === "claude")) return null;
  const own = terminals().find((t) => t.address === p.terminal)?.selection;
  if (own) return selectionText(own, rows(p.terminal, Math.min(own.start.row, own.end.row), Math.max(own.start.row, own.end.row) + 1)) || null;
  const text = cx.read_from_clipboard()?.trim() ?? "", total = terminalRows(p.terminal, 0, 1)?.total ?? 0;
  return onScreen(text, rows(p.terminal, Math.max(0, total - 256), total)) ? text : null;
}

// "Explain in codex" / "Explain in agy", and "Explain in pi" / "Explain in omp" once the + menu found
// them installed on a machine, with their icons as the + menu shows them (mods/my-new-menu).
function explainItems(pane, text) {
  const known = Object.values(shared("new-menu.agents") ?? {}).flat();
  return [["codex", "codex"], ["agy", "antigravity"], ["pi", "pi"], ["omp", "omp"]]
    .filter(([agent, key]) => agent === "codex" || agent === "agy" || known.some((a) => a.key === key && a.installed))
    .map(([agent, key]) =>
      [`Explain in ${agent}`, `my-tabs.explain ${JSON.stringify({ agent, pane, text })}`, undefined, undefined, known.find((a) => a.key === key)?.icon ?? `icons/${key}.svg`]);
}

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

function items(p, git, selected) {
  p = p ?? {};
  const tg = p.target ?? {};
  switch (p.tab) {
    case "pane": {
      // A kept sub-agent can go back under its starter, still running (mods/my-tabs: then its
      // starter's tab shows, when its own was the one shown and goes).
      const all = terminals();
      const term = all.find((t) => t.address === tg.terminal);
      const boss = term ? starterName(term, all) : null;
      // Once they go to the program, Shift+right-click still opens this menu.
      const toProgram = term?.labels?.["herdr.right-click"] === "program";
      // A terminal shown outside a tab (a layout terminal block, a window) has
      // no pane to split, zoom or close: its pane is the block's id.
      const inTab = panes().some((pane) => pane.pane === tg.pane);
      const tab = panes().find((pane) => pane.pane === tg.pane)?.tab;
      const split = inTab && Boolean(tg.terminal) && panes().filter((pane) => pane.tab === tab).length > 1;
      return [
        ...(selected ? explainItems(tg.pane, selected) : []),
        ...(split ? [["Move to new tab", `my-tabs.split-out ${tg.terminal}`]] : []),
        ...(inTab
          ? [
              // my-menu: through mods/my-tabs, which opens a pane hcs attached a shell on another
              // machine to there too (projects.js hcsOpen); any other, as pane.split.
              ["Split right", `my-tabs.split-right ${tg.pane}`],
              ["Split down", `my-tabs.split-down ${tg.pane}`],
              ["Zoom", "pane.zoom", { pane: tg.pane }],
            ]
          : []),
        ...(term
          ? [
              toProgram
                ? ["Use Herdr right-click menu", "terminal.right_click", { terminal: term.address, to: "menu" }]
                : ["Send right-clicks to pane", "terminal.right_click", { terminal: term.address, to: "program" }],
            ]
          : []),
        ...(boss ? [[`Send back to ${boss}`, `my-tabs.sendback ${term.address}`]] : []),
        // my-menu: through mods/my-tabs, which asks first when the terminal has running children
        // (terminals started from it with hc run, e.g. a manager agent's workers).
        ...(inTab ? [["Close pane", `my-tabs.close kill ${tg.pane}`]] : []),
      ];
    }
    case "tab":
      return [
        ...(Array.isArray(p.extra) ? p.extra : []),
        ["Rename", "tab.rename", { id: tg.id }],
        // my-menu: as ⌘T does (mods/my-tabs): in that tab's space, on its machine when hcs attached it.
        ["New tab", `my-tabs.new-tab ${tg.id}`],
        // my-menu: as the tab's × and ⌘W do (mods/my-tabs): parked, ⌘⇧W brings it back, and
        // the bar's next tab shows, not the space's.
        ["Close", `my-tabs.close ${tg.id}`],
      ];
    case "worker": {
      // A worker row in the Agents list (an agent's hc child). Kept as a tab: go there, or send it
      // back under its starter. Else: keep it as a tab on its own machine (named on the right),
      // or peek at it. Either way Kill, in red: it ends now (asking first when it has running
      // children). Through mods/my-tabs, as the row's own click and keep button.
      const all = terminals();
      const term = all.find((t) => t.address === tg.terminal);
      if (!term) return [];
      const boss = starterName(term, all);
      const kill = ["Kill", `my-tabs.kill ${term.address}`];
      return panes().some((p) => p.terminal === term.address)
        ? [["Go to tab", "pane.focus", { terminal: term.address }], ...(boss ? [[`Send back to ${boss}`, `my-tabs.sendback ${term.address}`]] : []), kill]
        : [["Keep as tab", `my-tabs.keep ${term.address}`, undefined, machineOf(term.address) ?? (shared("my-projects.local") || "local")], ["Peek", `my-tabs.peek ${term.address}`], kill];
    }
    case "space":
      return [
        ["Rename", "space.rename", { id: tg.id }],
        ...(git ? [["New worktree", "worktree", { space: tg.id, action: "new" }], ["Open worktree", "worktree", { space: tg.id, action: "open" }]] : []),
        ...(git === "linked" ? [["Remove worktree", "worktree", { space: tg.id, action: "remove" }]] : []),
        // my-menu: through mods/my-tabs, as Close pane above.
        ["Close", `my-tabs.close space ${tg.id}`],
      ];
    default:
      return [
        ["New space", "space.new", {}],
        ["Keybinds", "app.help", {}],
        ["Theme: graphite", "app.theme", { name: "graphite" }],
        ["Theme: ink", "app.theme", { name: "ink" }],
        ["Theme: moss", "app.theme", { name: "moss" }],
        ["Theme: atom one dark", "app.theme", { name: "atom-one-dark" }],
      ];
  }
}

function menuIcon(command) {
  if (command.startsWith("my-tabs.split-out") || command.startsWith("my-tabs.keep") || command === "pane.focus") return "mods/my-menu/pop-out.svg";
  if (command.startsWith("my-tabs.sendback")) return "mods/my-menu/undo-2.svg";
  if (command.startsWith("my-tabs.peek")) return "mods/my-menu/eye.svg";
  if (command.startsWith("my-tabs.kill")) return "mods/my-menu/octagon-x.svg";
  const name = /\.close( |$)/.test(command) ? "x" : command.endsWith(".rename") ? "square-pen" : command.endsWith(".new") ? "plus" : command === "worktree" ? "git-branch" : command === "app.help" ? "terminal" : command === "app.theme" ? "settings" : command === "pane.split" ? "panel-right" : command === "pane.zoom" ? "square" : "terminal";
  return `mods/workspace-chrome/${name}.svg`;
}

// The key bound to a command, for the hint on the right.
function shortcut(name, args) {
  // `pane.split:right` binds pane.split with { direction: "right" }.
  const value = args && Object.values(args)[0];
  const k = keys().find((b) => b.section === "global" && (b.action === name || b.action === `${name}:${value}`));
  return k ? k.keys : "";
}

export default class Menu extends View {
  init(_props, cx) {
    this.at = -1; // the highlighted item (point): none until the pointer or an arrow key gets to one
    this.git = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props();
    this.selected = p?.tab === "pane" ? selectedIn(p.target, cx) : null;
    const space = p?.tab === "space" && spaces().find((s) => s.id === p.target?.id);
    const folder = space && place(space);
    if (folder)
      cx.spawn(async (cx) => {
        this.git = await checkout(folder, space.machine).catch(() => null);
        cx.notify();
      });
  }

  // Moves the one highlight, which the pointer and the arrow keys share.
  point(i, cx) {
    if (i === this.at) return;
    this.at = i;
    cx.notify();
  }

  choose(i, cx) {
    const it = items(props(), this.git, this.selected)[i];
    if (!it) return;
    closeOverlay(props()?.overlay);
    if (it[1] === "worktree") openOverlay({ mod: "worktree", kind: "dialog", ...(it[2].action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }), props: it[2] });
    else run(it[1], it[2]);
  }

  render(cx) {
    const t = theme();
    const list = items(props(), this.git, this.selected);
    return v_flex()
      .id("menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.point((this.at + 1) % list.length, cx);
        else if (e.key === "up") this.point(this.at > 0 ? this.at - 1 : list.length - 1, cx);
        else if (e.key === "enter") this.choose(this.at, cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
      })
      .children(
        list.map((it, i) =>
          v_flex()
            .when(i > 0 && (/\.(close|kill)( |$)/.test(it[1]) || it[1] === "app.help" || (it[1] === "app.theme" && list[i - 1][1] !== "app.theme")
              || (list[i - 1][1].startsWith("my-tabs.explain") && !it[1].startsWith("my-tabs.explain"))
              || (list[i - 1][1].startsWith("my-tabs.split-out") && !it[1].startsWith("my-tabs.split-out"))
              || (list[i - 1][1].startsWith("my-tabs.sendback") && !it[1].startsWith("my-tabs.sendback"))), el => el.child(div().mx(7).my(4).h(1).bg(t.border)))
            .child(h_flex()
            .id(`mi-${i}`)
            .h(31)
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .justify_between()
            .text_color(it[1].startsWith("my-tabs.kill") ? t.blocked : t.foreground)
            .when(i === this.at, (el) => el.bg(t.selected))
            .on_mouse_move((_e, cx) => this.point(i, cx))
            .on_hover((inside, cx) => { if (!inside && i === this.at) this.point(-1, cx); })
            .on_click((_e, cx) => this.choose(i, cx))
            .child(it[4] ? image(it[4]).size(14).flex_none()
              : svg(menuIcon(it[1])).size(14).flex_none().text_color(it[1].startsWith("my-tabs.kill") ? t.blocked : t.muted))
            .child(div().flex_1().child(it[0]))
            .child(div().text_size(11).text_color(t.dim).child(it[3] ?? shortcut(it[1], it[2])))),
        ),
      );
  }
}
