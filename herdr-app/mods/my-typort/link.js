// my-typort: ⌘-click a file path in a terminal, on this Mac or on another machine, and it opens
// in Typort Desktop here (Markdown as WYSIWYG, code in its editor, HTML with a preview); edits
// save back to the file. The click runs `typort <file>` on the terminal's machine through hc.
// Typort's agent there reaches this Mac over the port typort-link keeps open (herdr-config's
// typort/typort-link), with the token typort-link keeps in ~/.typort/token there.
// Folders and binary files go on to Herdr's own handling here (a toast says so for another
// machine's, which Herdr can't open), and so does every URL.

import { exec, notify } from "herdr";
import { OPEN, pathOf } from "./open.js";

function firstError(r) {
  const line = `${r.stderr || ""}\n${r.stdout || ""}`.split("\n").map((l) => l.trim()).find(Boolean);
  return (line || `typort exited with ${r.code}`).replace(/^error:\s*/, "");
}

export async function handleLink({ link, source }) {
  if (link.kind !== "file") return "pass";
  const path = pathOf(link);
  if (!path || /[\r\n\0]/.test(path)) return "pass";
  const machine = source.machine || null;
  let r;
  try {
    r = await exec("/bin/sh", ["-c", OPEN, "my-typort", path, source.cwd || ""], { on: machine, timeout: 25000 });
  } catch (e) {
    notify({ title: "Typort couldn't open it", body: String(e?.message || e), level: "warning" });
    return "handled";
  }
  if (r.code === 3 || r.code === 4) {
    if (!machine) return "pass";
    const what = r.code === 3 ? "a folder" : "a binary file";
    notify({ title: "Not opened in Typort", body: `${path} on ${machine} is ${what}; Typort opens text files.`, level: "info" });
    return "handled";
  }
  if (r.code !== 0) {
    let body = firstError(r);
    if (machine && /not reachable/i.test(body)) body += ` Run typort-link status on this Mac to see ${machine}'s link.`;
    notify({ title: "Typort couldn't open it", body, level: "warning" });
  }
  return "handled";
}
