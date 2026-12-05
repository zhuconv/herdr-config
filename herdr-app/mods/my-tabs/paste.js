// my-tabs: ⌘V and ⌃V in an hcs pane (keys.json: my-tabs.paste, my-tabs.paste-image). Herdr's
// terminal.paste (⌘V, when the clipboard holds an image alone) and terminal.paste_image (⌃V) send
// the clipboard's image to a terminal on another machine and paste the file's path there, which
// is how an agent there gets a screenshot from this Mac. An hcs pane is a terminal on this Mac
// running `hc attach <machine>/<t>`, though, so Herdr hands it ⌃V like any terminal here: `hc
// attach` passes it on and the agent reads its own machine's clipboard, which holds nothing from
// this Mac (2026-12-04: Claude Code in an hcs pane on max found no image, while a5k's panes, opened
// there, pasted). Here an hcs pane gets what a pane opened there gets: the image goes beside the
// attached terminal (hc put) and its path is pasted into the pane, which `hc attach` carries over
// as a paste. A mod can paste only what the clipboard holds (terminal.paste), so the path stands
// in on the clipboard for that one paste, and what was there comes back right after
// (pasteboard.jxa). Any other pane gets Herdr's own commands, as before, and so does an hcs pane
// with no image for it: ⌘V pastes, ⌃V goes on to the program. These keys come here only while
// my-tabs runs (the my-main layout).
import { attachedOf } from "./projects.js";

// How long the path stays on the clipboard after terminal.paste, in ms, before what was there
// comes back.
const HOLD = 300;

// The terminal an hcs pane shows on another machine (gpu1/t44): where an image pasted in it goes.
// Null where Herdr's own paste fits: a pane opened there (its address names the machine), a
// terminal that isn't an hcs pane, or one attached to a terminal on this Mac.
export function pasteTarget(terminal, terms) {
  if (!terminal || terminal.includes("/")) return null;
  const at = attachedOf(terminal, terms);
  return at?.machine ? at.address : null;
}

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
// path that stands in for another's image.

// ⌘V: Herdr's terminal.paste, except for an image alone in an hcs pane.
export async function paste(deps) {
  const { terminal, target } = where(deps);
  const herdrs = () => deps.run("terminal.paste");
  if (!target) return deps.borrow(herdrs);
  return pasteThere(deps, terminal, target, true, herdrs);
}

// ⌃V: Herdr's terminal.paste_image, except in an hcs pane.
export async function pasteImage(deps) {
  const { terminal, target } = where(deps);
  if (!target) return deps.borrow(() => deps.run("terminal.paste_image"));
  return pasteThere(deps, terminal, target, false, () => deps.run("terminal.send_key", { keys: "ctrl-v", terminal }));
}

// The clipboard's image (alone: only an image alone) beside target, its path pasted into terminal;
// without one, or when the clipboard can't be read, otherwise() (Herdr's own, or ⌃V on).
async function pasteThere({ focused, run, hc, exec, notify, appHome, sleep, borrow }, terminal, target, alone, otherwise) {
  const machine = target.slice(0, target.lastIndexOf("/"));
  const board = async (...args) => {
    const r = await exec("/usr/bin/osascript", ["-l", "JavaScript", `${appHome()}/mods/my-tabs/pasteboard.jxa`, ...args]);
    if (r.code) throw new Error(`pasteboard.jxa ${args[0]}: ${r.stderr.trim() || `exit ${r.code}`}`);
    return r.stdout.trim();
  };
  const file = await borrow(async () => {
    let found = "";
    try {
      found = await board("image", ...(alone ? ["alone"] : []));
    } catch (err) {
      notify({ title: "Couldn't read the clipboard", body: String(err?.message ?? err), level: "error" });
    }
    if (!found) otherwise();
    return found;
  });
  if (!file) return null;
  // Its folder (herdr-paste-<uuid>, pasteboard.jxa's), which also keeps what swap takes off the
  // clipboard; gone at the end.
  const dir = file.slice(0, file.lastIndexOf("/"));
  try {
    const put = await hc(["put", target, file, "--json"]);
    const path = put.code ? null : landed(put.stdout);
    if (!path) {
      return notify({ title: `Couldn't send the image to ${machine}`, body: (put.stderr || put.stdout).trim() || `hc put ${target}: exit ${put.code}`, level: "error" });
    }
    await borrow(async () => {
      // Focus moved on while it went: the path goes into no other terminal.
      if (receiving(focused()) !== terminal) {
        return notify({ title: `The image is on ${machine}, not pasted`, body: path, level: "warning" });
      }
      const count = await board("swap", dir, path);
      try {
        run("terminal.paste");
        await sleep(HOLD);
      } finally {
        await board("restore", dir, count).catch((err) =>
          notify({ title: "Couldn't put the clipboard back", body: String(err?.message ?? err), level: "warning" }));
      }
    });
  } catch (err) {
    notify({ title: "Couldn't paste the image", body: String(err?.message ?? err), level: "error" });
  } finally {
    if (/\/herdr-paste-[0-9A-F-]+$/.test(dir)) await exec("/bin/rm", ["-rf", dir]).catch(() => null);
  }
  return null;
}
