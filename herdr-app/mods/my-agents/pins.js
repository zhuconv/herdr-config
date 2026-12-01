// The Pinned group's order (main.js), set by dragging a pinned agent onto another: it takes that
// one's place, as a project row does in the panel above (mods/my-projects). Each pinned agent's
// place (1 = top) is a label on its terminal, so every Herdr client shows the same order. A pin
// with no place (pinned since the last drag) comes after the placed ones; those keep the order
// the list gives them.

import { moveTo } from "./projects.js";

export const PIN_ORDER = "my-agents.pinorder";

// A place from a label's text (or a number): a whole number from 1, else Infinity (none).
export function placeOf(v) {
  const n = v == null || v === "" ? NaN : Number(v);
  return Number.isInteger(n) && n > 0 ? n : Infinity;
}

// The pinned agents by place; equal places, and agents with none, as they came.
export function byPlace(list, place) {
  return list.map((a, i) => ({ a, i, p: place(a) }))
    .sort((x, y) => (x.p === y.p ? x.i - y.i : x.p < y.p ? -1 : 1))
    .map((x) => x.a);
}

// `addr` dropped onto `onto`: every pinned agent's new place, 1 up, as [address, place], for
// those whose place (current(address)) isn't that already.
export function newPlaces(order, addr, onto, current) {
  return moveTo(order, addr, onto).flatMap((a, i) => (current(a) === i + 1 ? [] : [[a, i + 1]]));
}
