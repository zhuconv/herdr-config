// my-tabs: what closing does to a terminal's hc children. A worker is a terminal whose hc
// parent still runs (terminals()[].parent, named as `address` is, or the terminal its manager's
// conversation runs in now: parentOf() in projects.js): an agent's worker, shown in a tab after
// a keep. Closing its tab or pane doesn't end it: it goes back under its parent, still running,
// as Send back does (main.js closeTab, reopen.js). Closing a manager asks first (ask.js), and
// its "End all" ends everything running under it too.
// Only pure imports: reopen.js and the node tests use it as well.
import { parentOf } from "./projects.js";

// A shell hcs (~/.zshrc) opened: the other machine's side of the pane it was typed in, whose
// terminal is its hc parent (label hcs). It ends with that terminal, so it is part of the
// pane, not a worker; what runs in it can be one.
export const isHcsShell = (t) => Boolean(t?.labels?.hcs);

// `addrs` and the hcs shells under them (and under those): what closes together.
export function withHcsShells(all, addrs) {
  const set = new Set(addrs ?? []), up = parentOf(all);
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of all ?? []) {
      if (t.state === "live" && isHcsShell(t) && set.has(up(t)) && !set.has(t.address)) { set.add(t.address); grew = true; }
    }
  }
  return [...set];
}

// Of `addrs`, the workers.
export function workersOf(all, addrs) {
  const by = new Map((all ?? []).map((t) => [t.address, t])), up = parentOf(all);
  return new Set((addrs ?? []).filter((a) => !isHcsShell(by.get(a)) && by.get(up(by.get(a)))?.state === "live"));
}

// Every live terminal under `addrs`: their children, those children's, and so on, deepest
// first, so that each ends before its parent.
export function descendants(all, addrs) {
  const seen = new Set(addrs), levels = [], up = parentOf(all);
  for (let level = [...seen]; level.length; ) {
    const at = new Set(level);
    const next = (all ?? []).filter((t) => t.state === "live" && at.has(up(t)) && !seen.has(t.address));
    for (const t of next) seen.add(t.address);
    if (next.length) levels.push(next);
    level = next.map((t) => t.address);
  }
  return levels.reverse().flat();
}

// Ends each of `list` (descendants()) through hc, one after another, and names the ones that
// couldn't be ended (their machine not connected) in a warning. hc, notify: herdr's; verb: the
// warning's word for it, as the button that asked said it ("end", or "kill" for Kill).
export async function endEach(list, hc, notify, verb = "end") {
  const failed = [];
  for (const t of list) {
    const r = await hc(["kill", t.address]).catch(() => null);
    if (r?.code !== 0) failed.push(t);
  }
  if (failed.length) notify({
    title: `Couldn't ${verb} ${failed.length === 1 ? "a worker" : `${failed.length} workers`}`,
    body: failed.map((t) => (t.name ? `${t.name} (${t.address})` : t.address)).join("\n"),
    level: "warning", timeout: 12000,
  });
  return failed;
}
