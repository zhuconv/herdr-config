// A copy of mods/my-projects/sortable.js (a mod can't import outside its folder): edit that one, then copy it here.
// Reordering a vertical list by dragging, for the Projects panel's project rows (main.js) and the
// Agents list's Pinned group (mods/my-agents, which keeps a copy of this file: a mod can't import
// outside its folder; tests/sortable.test.mjs checks the two are the same).
//
// A block's own row, pressed and moved 4 px, lifts: the view draws a copy of the row under the
// pointer (lifted()), the block leaves the list, and the others slide apart to open a gap one row
// high where it would land (items(): the blocks and the gaps between them, whose heights move
// with transition("height")). A tall block (an open project, an agent with workers) travels as
// its row: where it was closes to that gap, smoothly. Let go: the copy glides into the gap, the
// new order goes to `commit`, and the block's contents open again. Let go outside the view, and
// the row goes back where it was.
//
// Herdr animates a property only when a later draw changes its target, so each of those steps
// is two draws, TICK apart: the first puts a new element where the last one was, the second
// sends it on. Positions are window px, as pointer events and on_size_change give them; the view
// divides by the zoom to draw.

export const DUR = 150; // ms: slides, the glide, the opening
export const MOTION = { duration: DUR, easing: "ease-out" };
const TICK = 40; // ms: long enough for a draw to reach the screen
const SPARE = 20; // ms past a motion's end, before what it moved is swapped for what stays
const SLOP = 4; // px a press moves before it is a drag

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Sortable {
  // id: a prefix for the elements the view draws for it (gaps, the lifted copy).
  constructor(id) {
    this.id = id;
    this.sizes = new Map(); // block key -> its height, as on_size_change last reported it
    this.d = null; // the press, then the drag
    this.quiet = 0; // until when a click doesn't count (a drag just ended)
    this.keys = []; // the blocks as last drawn (items())
  }

  // A block's height (on_size_change). Its own sizes while it travels or opens don't count.
  size(key, h) {
    const d = this.d;
    if (d && d.key === key && d.phase !== "press") return;
    if (h > 0) this.sizes.set(key, h);
  }

  // A press on a block's row (on_mouse_down left). keys: the list's blocks in the order drawn.
  // The view redraws so it hears the whole window while the button is down (see active()).
  press(key, keys, e, cx) {
    if (this.d || !e?.local_position || !(e.bounds?.height > 0)) return;
    this.d = {
      phase: "press", key, keys: [...keys],
      x0: e.position.x, y0: e.position.y,
      row: e.position.y - e.local_position.y, // the row's top
      g: e.bounds.height, // a row's height: the gap's, the copy's
    };
    cx.notify();
  }

  // A press or a drag is on: the view listens to the whole window (on_window_mouse_move/up).
  active() { return Boolean(this.d); }
  // A drag is on, or settling: rows don't light up under the pointer.
  moving() { return Boolean(this.d) && this.d.phase !== "press"; }
  // A release that ends a drag isn't a click.
  swallow() { return this.moving() || Date.now() < this.quiet; }

  // Any pointer move in the window (on_window_mouse_move on the view's root).
  move(e, cx) {
    const d = this.d;
    if (!d || !e?.local_position) return;
    // The button came up where this view didn't hear it (another window): a press is
    // forgotten, a drag goes back where it was.
    if (e.pressed_button !== "left" && (d.phase === "press" || d.phase === "prep" || d.phase === "drag")) {
      if (d.phase === "press") { this.d = null; cx.notify(); return; }
      d.t = d.from;
      this.up(cx, () => {});
      return;
    }
    d.px = e.position.x;
    d.py = e.position.y;
    d.box = { x: e.position.x - e.local_position.x, y: e.position.y - e.local_position.y, w: e.bounds?.width ?? 0, h: e.bounds?.height ?? 0 };
    if (d.phase === "press") {
      if (Math.abs(d.px - d.x0) + Math.abs(d.py - d.y0) < SLOP) return;
      if (!this.begin(d)) { this.d = null; cx.notify(); return; }
      d.phase = "prep";
      this.aim(d);
      cx.notify();
      cx.timer.after(TICK, (cx) => { if (this.d === d && d.phase === "prep") { d.phase = "drag"; cx.notify(); } });
      return;
    }
    if (d.phase === "prep" || d.phase === "drag") { this.aim(d); cx.notify(); }
  }

  // The list as it was when the drag began: every block's height and place.
  begin(d) {
    const from = d.keys.indexOf(d.key);
    const hs = d.keys.map((k) => this.sizes.get(k) ?? 0);
    if (from < 0 || hs.some((h) => !(h > 0))) return false;
    d.from = from;
    d.H = hs[from];
    d.first = d.row - hs.slice(0, from).reduce((a, b) => a + b, 0); // the list's top
    d.grab = clamp(d.y0 - d.row, 0, d.g);
    d.stack = []; // the others, closed up: { key, y (from the list's top), h }
    let y = 0;
    d.keys.forEach((k, i) => { if (i !== from) { d.stack.push({ key: k, y, h: hs[i] }); y += hs[i]; } });
    d.rest = y;
    d.t = from;
    d.top = d.row;
    return true;
  }

  // The copy follows the pointer up and down the list; it would land in the gap nearest it:
  // past every other block whose middle (in the list closed up) its top has passed. So it
  // starts halfway between two turns, and moves half the block above or below to take one.
  // Outside the view, it would go back where it was.
  aim(d) {
    const b = d.box;
    const inside = !b?.w || (d.px >= b.x && d.px <= b.x + b.w && d.py >= b.y && d.py <= b.y + b.h);
    d.top = clamp(d.py - d.grab, d.first - 6, d.first + d.rest + 6);
    const top = d.top - d.first;
    let t = 0;
    for (const o of d.stack) if (o.y + o.h / 2 < top) t++;
    d.t = inside ? t : d.from;
  }

  // The button came up anywhere in the window (on_window_mouse_up). commit(order, cx) gets the
  // new order once the copy is in place, only when it changed.
  up(cx, commit) {
    const d = this.d;
    if (!d) return;
    if (d.phase === "press") { this.d = null; cx.notify(); return; }
    if (d.phase !== "prep" && d.phase !== "drag") return;
    this.quiet = Date.now() + 400;
    d.phase = "settle";
    d.gapTop = d.first + (d.t < d.stack.length ? d.stack[d.t].y : d.rest);
    cx.notify();
    cx.timer.after(TICK, (cx) => {
      if (this.d !== d) return;
      d.phase = "glide";
      cx.notify();
      cx.timer.after(DUR + SPARE, (cx) => {
        if (this.d !== d) return;
        // Blocks that went or came while it was dragged: gone, or at the end.
        const order = d.stack.map((o) => o.key);
        order.splice(d.t, 0, d.key);
        const now = new Set(this.keys), was = new Set(order);
        if (d.t !== d.from) commit([...order.filter((k) => now.has(k)), ...this.keys.filter((k) => !was.has(k))], cx);
        if (d.H <= d.g + 1) { this.d = null; cx.notify(); return; }
        d.phase = "open";
        cx.notify();
        cx.timer.after(TICK, (cx) => {
          if (this.d !== d) return;
          d.phase = "open2";
          cx.notify();
          cx.timer.after(DUR + SPARE, (cx) => { if (this.d === d) { this.d = null; cx.notify(); } });
        });
      });
    });
  }

  // What the list draws, in order: blocks ({ key, h }: h, when set, is a height to draw it at,
  // clipped, with transition("height")) and, while a row is away, gaps ({ gap: id, h }) before
  // each of the others and one at the end. keys: the blocks in the order they'd be drawn now.
  items(keys) {
    this.keys = [...keys];
    const d = this.d;
    if (!d || d.phase === "press") return keys.map((key) => ({ key, h: null }));
    if (d.phase === "open" || d.phase === "open2") {
      return keys.map((key) => ({ key, h: key !== d.key ? null : d.phase === "open" ? d.g : d.H }));
    }
    // It went away while it was dragged (unpinned elsewhere, its terminal ended).
    if (!keys.includes(d.key)) { this.d = null; return keys.map((key) => ({ key, h: null })); }
    const shown = new Set(keys), known = new Set(d.keys);
    const gap = (slot) => (d.phase === "prep" ? (slot === d.from ? d.H : 0) : slot === d.t ? d.g : 0);
    const out = [];
    d.stack.forEach((o, i) => {
      out.push({ gap: `${this.id}-gap-${i}`, h: gap(i) });
      if (shown.has(o.key)) out.push({ key: o.key, h: null });
    });
    out.push({ gap: `${this.id}-gap-end`, h: gap(d.stack.length) });
    for (const key of keys) if (!known.has(key)) out.push({ key, h: null });
    return out;
  }

  // The lifted copy of the row: { key, top (from the view's top), id, glide (the view adds
  // transition("top")) }, or null.
  lifted() {
    const d = this.d;
    if (!d?.box || !["prep", "drag", "settle", "glide"].includes(d.phase)) return null;
    const settling = d.phase === "settle" || d.phase === "glide";
    const top = d.phase === "glide" ? d.gapTop : d.top;
    return { key: d.key, top: top - d.box.y, id: `${this.id}-${settling ? "settle" : "lift"}`, glide: settling };
  }
}

// The lifted row's colors: a selected row's (the theme's is see-through: as it looks on the
// sidebar), a step toward the text, edged in the theme's selection color, so it sits above
// everything the list draws.
export function liftColors(t) {
  const rgba = (s) => {
    const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s ?? "");
    return m ? { c: [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)), a: m[2] ? parseInt(m[2], 16) / 255 : 1 } : null;
  };
  const base = rgba(t.chrome), sel = rgba(t.selected), fg = rgba(t.foreground);
  const edge = t.selection || t.input;
  if (!base || !sel || !fg) return { bg: t.selected, edge };
  const flat = sel.c.map((v, i) => v * sel.a + base.c[i] * (1 - sel.a));
  return { bg: `#${flat.map((v, i) => Math.round(v + (fg.c[i] - v) * 0.025).toString(16).padStart(2, "0")).join("")}`, edge };
}
