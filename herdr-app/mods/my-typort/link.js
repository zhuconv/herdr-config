// my-typort: ⌘-click a file path in a terminal, on this Mac or on another machine, and it opens
// in Typort Desktop here (Markdown as WYSIWYG, code in its editor, HTML with a preview); edits
// save back to the file. So do editors' file links that agent programs print (vscode://file/…).
// The click runs open.js's script on the terminal's machine through hc: it checks the file and
// starts `typort open -f` in a terminal of its own there, which goes when the file's tab closes.
// Typort's agent there reaches this Mac over the port typort-link keeps open (herdr-config's
// typort/typort-link), with the token typort-link keeps in ~/.typort/token there.
// A pane hcs attached a shell on another machine to is this Mac's terminal running `hc attach`:
// its clicks go to the attached terminal's machine and folder (open.js placeOf).
// A path a program broke onto the next line (Claude Code does, when it doesn't fit) reaches the
// handler as its first line's part when the file isn't on this Mac. If that isn't there, or is a
// folder, the click tries it joined with the next lines (open.js brokenPaths) on that machine.
// Folders and binary files go on to Herdr's own handling here (a toast says so for another
// machine's, which Herdr can't open), and so do other URLs. Every click is noted in
// ~/.local/state/typort-link/clicks.log (typort-link status shows the last ones).

import { exec, notify, panes, terminals, terminalRows } from "herdr";
import { OPEN, RUN, brokenPaths, pathOf, placeOf } from "./open.js";

// hc on this Mac, with the arguments given.
const HC = 'h=$(command -v hc 2>/dev/null) || h=$HOME/.local/bin/hc; exec "$h" "$@"';

// What the clicked terminal shows and its width: { text, cols }, a line per row with the rows
// the terminal wrapped itself joined (as `hc read` gives them), or null. From its pane's view
// when it can (viewText), else from hc (hcText).
function shownText(source) {
  return viewText(source) ?? hcText(source);
}

// The pane's view, read at once and without a process (terminalRows, Herdr 0.1.19): the rows it
// shows, and a few below for a broken path's last lines. On the alternate screen (Claude Code and
// other full-screen programs: no scroll position) a view keeps no history, so its rows are the
// screen. null without a pane or a view.
function viewText(source) {
  try {
    const pane = source.pane ? panes().find((p) => p.pane === source.pane) : null;
    const head = pane ? terminalRows(source.terminal, 0, 0) : null;
    if (!head) return null;
    const s = pane.scroll;
    const from = s ? s.offset : Math.max(0, head.total - 300);
    const to = s ? Math.min(head.total, s.offset + s.len + 8) : head.total;
    const lines = [];
    let line = "", cols = 0;
    for (let at = from; at < to; at += 128) {
      const got = terminalRows(source.terminal, at, Math.min(128, to - at));
      if (!got) return null;
      for (const row of got.rows) {
        cols = Math.max(cols, row.cells.reduce((n, c) => n + (c.wide ? 2 : 1), 0));
        line += row.cells.map((c) => c.text || " ").join("");
        if (!row.wrapped) {
          lines.push(line);
          line = "";
        }
      }
    }
    if (line) lines.push(line);
    return cols > 0 ? { text: lines.join("\n"), cols } : null;
  } catch {
    return null;
  }
}

// From hc: `hc read`, with as much history as its pane is scrolled up, and `hc get` for the width.
async function hcText(source) {
  try {
    const up = panes().find((p) => p.pane === source.pane)?.scroll?.from_bottom || 0;
    const hc = (...args) => exec("/bin/sh", ["-c", HC, "hc", ...args], { timeout: 5000 });
    const [read, get] = await Promise.all([
      hc("read", source.terminal, "--lines", String(Math.min(up, 5000))),
      hc("get", source.terminal, "--json"),
    ]);
    const cols = read.code === 0 && get.code === 0 ? JSON.parse(get.stdout).cols : 0;
    return cols > 0 ? { text: read.stdout, cols } : null;
  } catch {
    return null;
  }
}

const NOTE = 'd=$HOME/.local/state/typort-link; mkdir -p "$d" && printf "%s\\t%s\\t%s\\t%s\\n" "$(date "+%F %T")" "$1" "$2" "$3" >>"$d/clicks.log"';

function note(machine, path, outcome) {
  exec("/bin/sh", ["-c", NOTE, "sh", machine || "this Mac", path, outcome]).catch(() => {});
}

function firstError(r) {
  const line = `${r.stderr || ""}\n${r.stdout || ""}`.split("\n").map((l) => l.trim()).find(Boolean);
  return (line || `exited with ${r.code}`).replace(/^error:\s*/, "");
}

export async function handleLink({ link, source }) {
  const at = placeOf(source, terminals());
  const machine = at.machine;
  // Through an attach, Herdr checked the text against this Mac's folder, which isn't the session's.
  const path = pathOf(at.attached ? { ...link, path: null } : link);
  if (!path || /[\r\n\0]/.test(path)) {
    if (link.kind === "file") note(machine, link.raw, "passed: no path in it");
    return "pass";
  }
  // Read at once, while the screen still shows what was clicked; needed only if the path isn't there.
  const shown = link.kind === "file" && !/^file:/i.test(link.raw) ? shownText(source) : null;
  const open = (paths, timeout) => exec("/bin/sh", ["-c", OPEN, "my-typort", at.cwd, RUN, ...paths], { on: machine, timeout });
  let r;
  let joined = false;
  try {
    r = await open([path], 15000);
    // Not there, or a folder: maybe the start of a path broken across lines.
    if (shown && (r.code === 2 || r.code === 3)) {
      const s = await shown;
      const paths = s ? brokenPaths(s.text, s.cols, link.raw) : [];
      const j = paths.length ? await open(paths, 10000) : null;
      // None there either: a missing file is named as it reads joined; a folder stays the folder.
      if (j && (j.code !== 2 || r.code === 2)) {
        joined = j.code !== 2;
        r = j;
      }
    }
  } catch (e) {
    note(machine, path, `failed: ${e?.message || e}`);
    notify({ title: "Typort couldn't open it", body: String(e?.message || e), level: "warning" });
    return "handled";
  }
  // The path the script took (it prints it): the clicked one, or one joined across lines.
  const took = r.stdout.trim().split("\n").pop() || path;
  if (r.code === 3 || r.code === 4) {
    const what = r.code === 3 ? "a folder" : "a binary file";
    note(machine, took, `${machine ? "not opened" : "passed"}: ${what}`);
    if (!machine) return "pass";
    notify({ title: "Not opened in Typort", body: `${took} on ${machine} is ${what}; Typort opens text files.`, level: "info" });
    return "handled";
  }
  if (r.code !== 0) {
    const body = firstError(r);
    note(machine, path, `failed: ${body}`);
    notify({ title: "Typort couldn't open it", body, level: "warning" });
    return "handled";
  }
  note(machine, path, joined ? `opened, joined with the next line: ${took}` : "opened");
  return "handled";
}
