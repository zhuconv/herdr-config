// my-tabs: ⌘V and ⌃V in an hcs pane (keys.json: my-tabs.paste, my-tabs.paste-image). Herdr's
// terminal.paste (⌘V) and terminal.paste_image (⌃V) send what they paste to a terminal on another
// machine and paste the path it has there: copied files (Finder's, or a clipboard manager's image)
// as if dropped, and the clipboard's image (⌃V's, or ⌘V's when it is alone) as a file. That is how
// an agent there gets a screenshot or a file from this Mac. An hcs pane is a terminal on this Mac
// running `hc attach <machine>/<t>`, though, so Herdr pastes into it as into any terminal here: ⌃V
// goes on and the agent reads its own machine's clipboard, which holds nothing from this Mac
// (2026-12-04: Claude Code in an hcs pane on max found no image, while a5k's panes, opened there,
// pasted), and a copied file pastes as its path here, which isn't there. Here an hcs pane gets what
// a pane opened there gets: the files go beside the attached terminal (hc put) and their paths
// there are pasted into the pane, which `hc attach` carries over as a paste. A mod can paste only
// what the clipboard holds (terminal.paste), so the paths stand in on the clipboard for that one
// paste, and what was there comes back right after (pasteboard.jxa). Any other pane gets Herdr's
// own commands, as before, and so does an hcs pane with nothing for them: ⌘V pastes text, ⌃V goes
// on to the program. A file dropped on an hcs pane still pastes its path here, as Herdr tells mods
// of drops on their own views only. These keys come here only while my-tabs runs (the my-main
// layout).
import { attachedOf } from "./projects.js";

// How long the paths stay on the clipboard after terminal.paste, in ms, before what was there
// comes back.
const HOLD = 300;

// The terminal an hcs pane shows on another machine (gpu1/t44): where what is pasted in it goes.
// Null where Herdr's own paste fits: a pane opened there (its address names the machine), a
// terminal that isn't an hcs pane, or one attached to a terminal on this Mac.
export function pasteTarget(terminal, terms) {
  if (!terminal || terminal.includes("/")) return null;
  const at = attachedOf(terminal, terms);
  return at?.machine ? at.address : null;
}

// A path as the paste has it: bare where a shell reads it as it is, else in single quotes ('\''
// for a quote in it). Claude Code reads both and attaches each image of several pasted together,
// separated by spaces. hc put's paths need no quotes so far: it makes names ASCII, spaces too.
const SAFE = /^[A-Za-z0-9_@%+=:,.\/-]+$/;
export const quoted = (path) => (SAFE.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`);

// What Herdr refuses in a path it pastes, clipboard files' included.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

const named = (path) => path.slice(path.lastIndexOf("/") + 1);

// The terminal that gets terminal commands, as focused() describes it: a pane's terminal.show
// replacement, else the pane's own terminal (or a focused block's, or a peek's).
const receiving = (f) => f?.shown ?? f?.terminal ?? null;

// Where `hc put --json` says the file landed, or null.
function landed(stdout) {
  try {
    const path = JSON.parse(stdout)?.path;
    return typeof path === "string" && path ? path : null;
  } catch {
    return null;
  }
}

// One clipboard, one paste using it at a time: the borrow(fn) of the deps below. fn runs once the
// ones before it are done, failed or not.
export function borrower() {
  let last = Promise.resolve();
  return (fn) => {
    const turn = last.then(fn);
    last = turn.catch(() => null);
    return turn;
  };
}

// The terminal a key goes to and the hcs target it shows; anything failing there counts as no
// target, so the key still does what Herdr's own does.
function where({ focused, terminals }) {
  try {
    const terminal = receiving(focused());
    return { terminal, target: pasteTarget(terminal, terminals()) };
  } catch {
    return { terminal: null, target: null };
  }
}

// deps, for both: herdr's focused, terminals, run, hc, exec, notify and appHome; sleep(ms) (a
// cx.timer, as mods have no setTimeout); borrow(fn) (borrower()), so no paste reads or pastes the
// paths that stand in for another's.

// ⌘V: Herdr's terminal.paste, except for copied files or an image alone in an hcs pane.
export async function paste(deps) {
  const { terminal, target } = where(deps);
  const herdrs = () => deps.run("terminal.paste");
  if (!target) return deps.borrow(herdrs);
  return pasteThere(deps, terminal, target, "pasted", herdrs);
}

// ⌃V: Herdr's terminal.paste_image, except in an hcs pane.
export async function pasteImage(deps) {
  const { terminal, target } = where(deps);
  if (!target) return deps.borrow(() => deps.run("terminal.paste_image"));
  return pasteThere(deps, terminal, target, "image", () => deps.run("terminal.send_key", { keys: "ctrl-v", terminal }));
}

// The files the clipboard holds for what (pasteboard.jxa pasted or image) go beside target and
// their paths there are pasted into terminal; with nothing for it, or when the clipboard can't be
// read, otherwise() (Herdr's own, or ⌃V on).
async function pasteThere({ focused, run, hc, exec, notify, appHome, sleep, borrow }, terminal, target, what, otherwise) {
  const machine = target.slice(0, target.lastIndexOf("/"));
  const board = async (...args) => {
    const r = await exec("/usr/bin/osascript", ["-l", "JavaScript", `${appHome()}/mods/my-tabs/pasteboard.jxa`, ...args]);
    if (r.code) throw new Error(`pasteboard.jxa ${args[0]}: ${r.stderr.trim() || `exit ${r.code}`}`);
    return r.stdout.trim();
  };
  const held = await borrow(async () => {
    let found = null;
    try {
      const out = await board(what);
      found = out ? JSON.parse(out) : null;
    } catch (err) {
      notify({ title: "Couldn't read the clipboard", body: String(err?.message ?? err), level: "error" });
    }
    if (!found) otherwise();
    return found;
  });
  if (!held) return null;
  // dir: the folder pasteboard.jxa made (herdr-paste-<uuid>), which keeps what swap takes off the
  // clipboard and holds the image it wrote; gone at the end. Never a folder copied files are in.
  const { dir, files = [], folders = [] } = held;
  try {
    // What Herdr refuses for a terminal on another machine: folders, and control characters.
    if (folders.length) {
      return notify({ title: `Folders can't go to ${machine}`, body: folders.map(named).join(", "), level: "error" });
    }
    const odd = files.find((file) => CONTROL.test(file));
    if (odd !== undefined) {
      return notify({ title: "Not pasted: a file name with control characters", body: JSON.stringify(named(odd)), level: "error" });
    }
    const paths = [];
    for (const file of files) {
      const put = await hc(["put", target, file, "--json"]);
      const path = put.code ? null : landed(put.stdout);
      if (!path) {
        const why = (put.stderr || put.stdout).trim() || `hc put ${target}: exit ${put.code}`;
        return notify({ title: `Couldn't send ${named(file)} to ${machine}`, body: why, level: "error" });
      }
      paths.push(path);
    }
    if (!paths.length) return null;
    await borrow(async () => {
      // Focus moved on while they went: the paths go into no other terminal.
      if (receiving(focused()) !== terminal) {
        return notify({ title: `Sent to ${machine}, not pasted`, body: paths.join("\n"), level: "warning" });
      }
      const count = await board("swap", dir, paths.map(quoted).join(" "));
      try {
        run("terminal.paste");
        await sleep(HOLD);
      } finally {
        await board("restore", dir, count).catch((err) =>
          notify({ title: "Couldn't put the clipboard back", body: String(err?.message ?? err), level: "warning" }));
      }
    });
  } catch (err) {
    notify({ title: `Couldn't paste into ${machine}`, body: String(err?.message ?? err), level: "error" });
  } finally {
    if (typeof dir === "string" && /\/herdr-paste-[0-9A-F-]+$/.test(dir)) await exec("/bin/rm", ["-rf", dir]).catch(() => null);
  }
  return null;
}
