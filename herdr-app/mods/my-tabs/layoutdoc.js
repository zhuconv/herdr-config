// Merging tabs, and putting closed panes back where they were, by rewriting a machine's layout
// document in one step.
//
// Herdr keeps each machine's spaces, tabs and splits in that machine's core, as the document
// "herdr-app": { spaces: [{ id, name, folder, tabs: [{ id, name, root }] }] }. A tab's root is
// { type: "row", id: <the tab's id>, children }; a node is a pane, { type: "block", id: "p…",
// content: { terminal } or { mod, props }, size?: { weight } }, or a split, { type: "row" |
// "column", id: "s…", children, size? }. Ids are the machine's own (no "machine/" prefix).
//
// Herdr's commands can only give a terminal a pane beside the focused one, so joining a tab
// that isn't shown meant showing it first, alone, and the split came a moment later. Written
// here, the panes move in one write and the screen goes straight to the result. The document
// isn't a documented interface: anything unexpected returns null, and main.js (reopen.js) falls
// back to the commands (to Herdr's own choice). Pure; they read and write the document (doc.get /
// doc.set).

export const localId = (id) => String(id ?? "").split("/").pop();

const isNode = (n) => Boolean(n) && typeof n === "object" && typeof n.id === "string" && (n.type === "block"
  ? Boolean(n.content) && typeof n.content === "object"
  : (n.type === "row" || n.type === "column") && Array.isArray(n.children) && n.children.length > 0 && n.children.every(isNode));
const isTab = (t) => Boolean(t) && typeof t.id === "string" && t.root?.type === "row" && t.root.id === t.id
  && Array.isArray(t.root.children) && t.root.children.length > 0 && t.root.children.every(isNode);

function findTab(doc, id) {
  for (const space of Array.isArray(doc?.spaces) ? doc.spaces : []) {
    for (const tab of Array.isArray(space?.tabs) ? space.tabs : []) if (tab?.id === id) return { space, tab };
  }
  return null;
}

// Each terminal shown in a tree.
function terminalsIn(node, out = []) {
  if (node.type === "block") { if (typeof node.content.terminal === "string") out.push(node.content.terminal); }
  else for (const c of node.children) terminalsIn(c, out);
  return out;
}

// The children's shares, summing to 1 (a missing weight counts as an even share).
function shares(kids) {
  const given = kids.map((k) => Number(k.size?.weight)).map((w) => (w > 0 ? w : null));
  const known = given.filter((w) => w !== null);
  const fill = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
  const ws = given.map((w) => w ?? fill), sum = ws.reduce((a, b) => a + b, 0);
  return ws.map((w) => w / sum);
}
function setShares(kids, ws) {
  const sum = ws.reduce((a, b) => a + b, 0) || 1;
  kids.forEach((k, i) => { k.size = { ...(k.size ?? {}), weight: ws[i] / sum }; });
}

// Takes the block showing `terminal` out of a tree and closes up: the rest of its split keep
// their proportions, and a split left with one child gives way to it (in the split's place and
// size). Returns the block, or null.
function takeBlock(node, terminal) {
  for (let i = 0; i < node.children.length; i++) {
    const c = node.children[i];
    if (c.type === "block") {
      if (c.content.terminal !== terminal) continue;
      const ws = shares(node.children);
      node.children.splice(i, 1);
      ws.splice(i, 1);
      if (node.children.length) setShares(node.children, ws);
      delete c.size;
      return c;
    }
    const got = takeBlock(c, terminal);
    if (!got) continue;
    if (c.children.length === 1) {
      const only = c.children[0];
      if (c.size) only.size = c.size; else delete only.size;
      node.children[i] = only;
    }
    return got;
  }
  return null;
}

// The first pane, left to right and top to bottom, with the split holding it.
function firstBlock(node) {
  const c = node.children[0];
  return c.type === "block" ? { block: c, parent: node } : firstBlock(c);
}

// A new split's id, or a pane's ("p"), shaped like Herdr's own ("s" and 32 hex digits).
const randomId = (kind = "s") => kind + Array.from({ length: 32 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");

// `moving` (nodes, as they came out of their tab) joins `root`'s children: "right" adds them at
// the right end, each an even share (the others keep their proportions); "down" puts them,
// side by side, under the tab's first pane.
function join(root, moving, mode, newId) {
  if (mode === "down") {
    const { block, parent } = firstBlock(root);
    const unit = moving.length === 1 ? moving[0] : { type: "row", id: newId(), children: moving };
    if (moving.length > 1) setShares(moving, shares(moving));
    if (parent.type === "column") {
      const ws = shares(parent.children), i = parent.children.indexOf(block);
      parent.children.splice(i + 1, 0, unit);
      ws.splice(i + 1, 0, ws[i] / 2);
      ws[i] /= 2;
      setShares(parent.children, ws);
    } else {
      const col = { type: "column", id: newId(), children: [block, unit] };
      if (block.size) col.size = block.size;
      delete block.size;
      setShares(col.children, [1, 1]);
      parent.children[parent.children.indexOf(block)] = col;
    }
    return;
  }
  const n = root.children.length, k = moving.length;
  const ws = [...shares(root.children).map((w) => (w * n) / (n + k)), ...moving.map(() => 1 / (n + k))];
  root.children.push(...moving);
  setShares(root.children, ws);
}

// Moves one tab's panes (all of them, or the one showing `terminal`) into another tab.
//   src, dst: the two tabs' ids; mode: "right" or "down" (see join).
//   keep: which tab id holds the result. "dst" is the usual one. "src" is for when the tab
//     being moved is the one on screen: it keeps showing and turns into the result, taking
//     dst's name and place among the space's tabs, while whatever stays behind (the rest of a
//     split) goes to dst's id, with src's name and place. The two must share a space.
// Returns { doc, container, gone, moved: [{ terminal, space, tab }] } (container: the tab
// holding the result; gone: the tab id that went, or null; moved: each terminal now in another
// tab, for its herdr.space / herdr.tab labels), or null when this can't be done here: an
// unexpected document, a tab missing, or a space that would be left empty (Herdr's commands
// close it properly).
export function mergeLayout(value, { src, dst, terminal = null, mode = "right", keep = "dst" }, newId = randomId) {
  if (src === dst) return null;
  const doc = JSON.parse(JSON.stringify(value ?? null));
  const a = findTab(doc, src), b = findTab(doc, dst);
  if (!a || !b || !isTab(a.tab) || !isTab(b.tab)) return null;
  if (keep === "src" && a.space !== b.space) return null;
  const before = new Map();
  for (const { space, tab } of [a, b]) for (const t of terminalsIn(tab.root)) before.set(t, { space: space.id, tab: tab.id });
  // What moves, and what stays behind in src.
  let moving;
  if (terminal) {
    const blk = takeBlock(a.tab.root, terminal);
    if (!blk) return null;
    moving = [blk];
  } else {
    moving = a.tab.root.children;
    a.tab.root.children = [];
  }
  const rest = a.tab.root.children;
  const result = { ...b.tab.root, children: b.tab.root.children };
  join(result, moving, mode, newId);
  const holder = keep === "src" ? a : b, other = keep === "src" ? b : a;
  holder.tab.root.children = result.children;
  if (keep === "src") {
    const names = [a.tab.name, b.tab.name];
    a.tab.name = names[1];
    b.tab.name = names[0];
  }
  const tabs = holder.space.tabs;
  if (rest.length) {
    other.tab.root.children = rest;
    if (keep === "src") {
      const i = tabs.indexOf(a.tab), j = tabs.indexOf(b.tab);
      [tabs[i], tabs[j]] = [tabs[j], tabs[i]];
    }
  } else if (keep === "src") {
    // src takes dst's place, and dst goes.
    const i = tabs.indexOf(a.tab);
    tabs[tabs.indexOf(b.tab)] = a.tab;
    tabs.splice(i, 1);
  } else {
    const gone = a.space.tabs;
    if (gone.length === 1) return null;
    gone.splice(gone.indexOf(a.tab), 1);
  }
  const moved = [];
  for (const { space, tab } of [a, b]) {
    if (!space.tabs.includes(tab)) continue;
    for (const t of terminalsIn(tab.root)) {
      const was = before.get(t);
      if (!was || was.tab !== tab.id || was.space !== space.id) moved.push({ terminal: t, space: space.id, tab: tab.id });
    }
  }
  return { doc, container: holder.tab.id, gone: rest.length ? null : other.tab.id, moved };
}

// The bar's dragged order (tab ids) after a merge kept in src: src takes dst's place, and dst
// (holding what stayed behind, if anything) takes src's.
export function swapOrder(order, src, dst, both) {
  const out = [];
  for (const id of order ?? []) {
    if (id === dst) out.push(src);
    else if (id === src) { if (both) out.push(dst); }
    else out.push(id);
  }
  return out;
}

// ---- closed panes (reopen.js)

const weightOf = (n) => (Number(n.size?.weight) > 0 ? Number(n.size.weight) : 1);
const sized = (n, weight) => ({ ...n, size: { weight } });

// The way down a tree to a node: [[split, index], ...], the last pair holding it; null when it
// isn't there.
function wayTo(root, fits) {
  for (const [i, c] of (root?.children ?? []).entries()) {
    const rest = fits(c) ? [] : wayTo(c, fits);
    if (rest) return [[root, i], ...rest];
  }
  return null;
}

// The way to what a tree still has of a node of an older one: the node itself, or the same
// terminal in another pane, else the first of the node's parts still there.
function wayLeft(root, node) {
  const terminal = node.content?.terminal;
  const way = wayTo(root, (n) => n.id === node.id || (terminal !== undefined && n.content?.terminal === terminal));
  if (way) return way;
  for (const c of node.children ?? []) {
    const part = wayLeft(root, c);
    if (part) return part;
  }
  return null;
}

// Puts a closed pane back in its tab's tree. `was`: the tree before it closed; `now`: the terminal
// that shows it again. Herdr gave the room of a closed pane to the one before it in its split (the
// next one for the first), and let a split with one child left give way to it. So the pane goes
// back beside that neighbour, or the nearest one still there, and takes its share of their room;
// if their split is gone, it opens again around the two. With no neighbour left, its split's
// place in the split around it counts, and so on up to the tab. False when `was` doesn't have it.
function putBack(root, was, terminal, now, fresh) {
  const way = wayTo(was, (n) => n.content?.terminal === terminal);
  if (!way) return false;
  const old = way.at(-1)[0].children[way.at(-1)[1]];
  const pane = { ...old, id: fresh(old.id, "p"), content: { ...old.content, terminal: now } };
  for (const [split, i] of way.reverse()) {
    const kids = split.children, share = weightOf(kids[i]);
    const at = split === was ? null : wayTo(root, (n) => n.id === split.id)?.at(-1);
    const still = split === was ? root : at && at[0].children[at[1]];
    const near = [...kids.slice(0, i).reverse(), ...kids.slice(i + 1)]
      .map((n) => ({ n, way: wayLeft(still || root, n) })).find((x) => x.way);
    if (!still && !near) continue;
    const before = near ? kids.indexOf(near.n) < i : i > 0; // the neighbour comes before the pane
    const other = near ? weightOf(near.n) : share;
    // In a split that's still there, the neighbour is whichever child holds what's left of it.
    const [parent, k] = still ? [still, near ? near.way[0][1] : Math.min(Math.max(i - 1, 0), still.children.length - 1)] : near.way.at(-1);
    const node = parent.children[k], pair = (a, b) => (before ? [a, b] : [b, a]);
    if (still) {
      const room = weightOf(node) / (share + other);
      parent.children.splice(k, 1, ...pair(sized(node, room * other), sized(pane, room * share)));
    } else {
      parent.children[k] = { ...split, id: fresh(split.id, "s"), size: node.size, children: pair(sized(node, other), sized(pane, share)) };
    }
    return true;
  }
  return false;
}

// A closed tab's tree with the panes that are back, each with the terminal that shows it now
// (back: closed terminal -> that one). A split left with one child gives way to it.
function onlyBack(node, back, fresh) {
  if (node.type === "block") {
    const now = back.get(node.content.terminal);
    return now ? { ...node, id: fresh(node.id, "p"), content: { ...node.content, terminal: now } } : null;
  }
  const children = node.children.map((c) => onlyBack(c, back, fresh)).filter(Boolean);
  return children.length > 1 ? { ...node, id: fresh(node.id, "s"), children } : children.length ? { ...children[0], size: node.size } : null;
}

// A tab as the document has it, for putting its panes back once they've closed: { space (without
// its tabs), tab, at: [the space's place, the tab's] }; null when it isn't there, or not as expected.
export function tabLayout(value, id) {
  const found = findTab(value, id);
  if (!found || !isTab(found.tab)) return null;
  const { tabs, ...space } = found.space;
  return JSON.parse(JSON.stringify({ space, tab: found.tab, at: [value.spaces.indexOf(found.space), tabs.indexOf(found.tab)] }));
}

// The document with closed panes back where they were. was: their tab before they closed
// (tabLayout); back: a Map of each closed terminal -> the one that shows it again. The other panes
// stay as they are now. A tab that went with its panes comes back whole, in its place, and so
// does its space. null when there's nothing to put back, or it can't be done here.
export function restoreLayout(value, was, back, newId = randomId) {
  const doc = JSON.parse(JSON.stringify(value ?? null));
  if (!Array.isArray(doc?.spaces) || !isTab(was?.tab)) return null;
  const inDoc = (fits) => doc.spaces.some((s) => (s.tabs ?? []).some((t) => wayTo(t.root, fits)));
  const fresh = (id, kind) => (inDoc((n) => n.id === id) ? newId(kind) : id);
  const closed = new Map([...back].filter(([, now]) => !inDoc((n) => n.content?.terminal === now)));
  const here = findTab(doc, was.tab.id);
  if (here) {
    if (!isTab(here.tab)) return null;
    let put = 0;
    for (const [terminal, now] of closed) if (putBack(here.tab.root, was.tab.root, terminal, now, fresh)) put++;
    return put ? doc : null;
  }
  const root = { ...was.tab.root, children: was.tab.root.children.map((c) => onlyBack(c, closed, fresh)).filter(Boolean) };
  if (!root.children.length) return null;
  let space = doc.spaces.find((s) => s.id === was.space.id);
  if (!space) doc.spaces.splice(was.at[0], 0, space = { ...was.space, tabs: [] });
  if (!Array.isArray(space.tabs)) return null;
  space.tabs.splice(was.at[1], 0, { ...was.tab, root });
  return doc;
}

// A closed terminal came back as another one: `was` (tabLayout), which has it as a neighbour, names
// that one from now on.
export function renameTerminal(was, from, to) {
  const way = was && wayTo(was.tab.root, (n) => n.content?.terminal === from);
  if (way) way.at(-1)[0].children[way.at(-1)[1]].content.terminal = to;
}
