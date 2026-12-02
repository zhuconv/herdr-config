// my-typort: ⌘-click a file path in a terminal, on this Mac or on another machine, and it opens
// in Typort Desktop here (Markdown as WYSIWYG, code in its editor, HTML with a preview); edits
// save back to the file. So do editors' file links that agent programs print (vscode://file/…).
// The click runs open.js's script on the terminal's machine through hc: it checks the file and
// starts `typort open -f` in a terminal of its own there, which goes when the file's tab closes.
// Typort's agent there reaches this Mac over the port typort-link keeps open (herdr-config's
// typort/typort-link), with the token typort-link keeps in ~/.typort/token there.
// A pane hcs attached a shell on another machine to is this Mac's terminal running `hc attach`:
// its clicks go to the attached terminal's machine and folder (open.js placeOf).
// Folders and binary files go on to Herdr's own handling here (a toast says so for another
// machine's, which Herdr can't open), and so do other URLs. Every click is noted in
// ~/.local/state/typort-link/clicks.log (typort-link status shows the last ones).

import { exec, notify, terminals } from "herdr";
import { OPEN, RUN, pathOf, placeOf } from "./open.js";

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
  let r;
  try {
    r = await exec("/bin/sh", ["-c", OPEN, "my-typort", path, at.cwd, RUN], { on: machine, timeout: 25000 });
  } catch (e) {
    note(machine, path, `failed: ${e?.message || e}`);
    notify({ title: "Typort couldn't open it", body: String(e?.message || e), level: "warning" });
    return "handled";
  }
  if (r.code === 3 || r.code === 4) {
    const what = r.code === 3 ? "a folder" : "a binary file";
    note(machine, path, `${machine ? "not opened" : "passed"}: ${what}`);
    if (!machine) return "pass";
    notify({ title: "Not opened in Typort", body: `${path} on ${machine} is ${what}; Typort opens text files.`, level: "info" });
    return "handled";
  }
  if (r.code !== 0) {
    const body = firstError(r);
    note(machine, path, `failed: ${body}`);
    notify({ title: "Typort couldn't open it", body, level: "warning" });
    return "handled";
  }
  note(machine, path, "opened");
  return "handled";
}
