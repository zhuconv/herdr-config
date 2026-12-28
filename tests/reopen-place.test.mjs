// ⌘⇧T puts a closed pane back where it was in its tab's splits, with the room it had (my-tabs
// layoutdoc.js restoreLayout, reopen.js). Herdr is played by Fake below: its layout document, and
// what it does to a tab's tree when a pane closes, splits or is shown by its labels (herdr-app
// 0.1.21: layout.rs remove_inner, collapse and split; window.rs adopt_layout).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const { tabLayout, restoreLayout, renameTerminal } = await import(pathToFileURL(`${root}/herdr-app/mods/my-tabs/layoutdoc.js`));
const { Reopener, exitRecord, paneSnap } = await import(pathToFileURL(`${root}/herdr-app/mods/my-tabs/reopen.js`));

const clone = (x) => JSON.parse(JSON.stringify(x));
const isSplit = (n) => n.type !== 'block';
const weight = (n) => n.size?.weight ?? 1;
const pane = (t, w) => ({ type: 'block', id: `p${t}`, content: { terminal: t }, ...(w && { size: { weight: w } }) });
const split = (type, id, w, ...children) => ({ type, id, children, ...(w && { size: { weight: w } }) });
const tab = (id, ...children) => ({ id, name: '', root: { type: 'row', id, children } });
const docOf = (...tabs) => ({ spaces: [{ id: 'sp1', name: '', folder: '/w', tabs }] });

// A tree in short, each split's shares in %: "row[t1:50 column[t2:30 t3:70]:50]".
function show(n) {
  if (!isSplit(n)) return n.content.terminal ?? n.content.mod;
  const sum = n.children.reduce((a, c) => a + weight(c), 0);
  return `${n.type}[${n.children.map((c) => `${show(c)}:${Math.round((weight(c) / sum) * 100)}`).join(' ')}]`;
}
const shown = (doc, id = 'tb1') => show(doc.spaces.flatMap((s) => s.tabs).find((t) => t.id === id).root);
const blocks = (n) => (isSplit(n) ? n.children.flatMap(blocks) : [n]);

// ---- what Herdr does

// A pane goes: its share to the one before it (the first one's: to the next); a split left with
// one child gives way to it.
function remove(node, id) {
  const i = node.children.findIndex((c) => c.id === id);
  if (i < 0) return node.children.some((c) => isSplit(c) && remove(c, id));
  const [gone] = node.children.splice(i, 1);
  const n = node.children[Math.max(i - 1, 0)];
  if (n) n.size = { weight: weight(n) + weight(gone) };
  return true;
}
function collapse(node) {
  for (const c of node.children) if (isSplit(c)) collapse(c);
  node.children = node.children.filter((c) => !isSplit(c) || c.children.length)
    .map((c) => (isSplit(c) && c.children.length === 1 ? { ...c.children[0], size: c.size } : c));
}
function close(tab, id) {
  assert.ok(remove(tab.root, id), `${id} was there`);
  collapse(tab.root);
}
// A new pane beside another: in its split if that runs the same way, else the two share its place.
function splitPane(node, target, axis, fresh, sid) {
  const i = node.children.findIndex((c) => c.id === target);
  if (i < 0) return node.children.some((c) => isSplit(c) && splitPane(c, target, axis, fresh, sid));
  const old = node.children[i], w = weight(old);
  if (node.type === axis) {
    old.size = { weight: w / 2 };
    node.children.splice(i + 1, 0, { ...fresh, size: { weight: w / 2 } });
  } else {
    const { size, ...rest } = old;
    node.children[i] = { type: axis, id: sid, ...(size && { size }), children: [rest, fresh] };
  }
  return true;
}

// ---- layoutdoc.js

const back = (...ts) => new Map(ts.map((t) => (Array.isArray(t) ? t : [t, t])));
// Closes panes one by one, as ⌘W does: each with its tab as it was just before.
const closing = (doc, ...ts) => ts.map((t) => {
  const was = tabLayout(doc, 'tb1');
  close(doc.spaces[0].tabs.find((x) => x.id === 'tb1'), `p${t}`);
  return { t, was };
});

test('a pane goes back to its side of a split, with the room it had', () => {
  // Stacked on the right: the split closed up around the other one, and opens again.
  const doc = docOf(tab('tb1', pane('t1', 0.45), split('column', 's1', 0.55, pane('t2', 1.1), pane('t3', 0.9))));
  const before = shown(doc);
  for (const t of ['t1', 't2', 't3']) {
    const now = clone(doc);
    const [{ was }] = closing(now, t);
    assert.notEqual(shown(now), before);
    assert.equal(shown(restoreLayout(now, was, back(t))), before, t);
  }
  // Herdr's own place for it would be right of the last pane.
  const now = clone(doc);
  const [{ was }] = closing(now, 't2');
  assert.equal(shown(now), 'row[t1:45 t3:55]');
  const again = restoreLayout(now, was, back('t2'));
  assert.equal(shown(again), 'row[t1:45 column[t2:55 t3:45]:55]');
  // The same split and pane as before, so that panes closed earlier find them.
  assert.equal(again.spaces[0].tabs[0].root.children[1].id, 's1');
  assert.equal(again.spaces[0].tabs[0].root.children[1].children[0].id, 'pt2');
});

test('a divider dragged meanwhile stays where it is', () => {
  const doc = docOf(tab('tb1', pane('a', 1), split('column', 's1', 1, pane('b', 1), pane('c', 3))));
  const [{ was }] = closing(doc, 'b');
  const kids = doc.spaces[0].tabs[0].root.children;
  kids[0].size = { weight: 7 };
  kids[1].size = { weight: 3 };
  assert.equal(shown(restoreLayout(doc, was, back('b'))), 'row[a:70 column[b:25 c:75]:30]');
});

// A tree of `n` panes, split at random as a person would, dividers dragged at random.
function randomTab(rnd, n) {
  const t = tab('tb1', pane('t1'));
  for (let i = 2; i <= n; i++) {
    const at = blocks(t.root)[Math.floor(rnd() * (i - 1))].id;
    splitPane(t.root, at, rnd() < 0.5 ? 'row' : 'column', pane(`t${i}`), `s${i}`);
  }
  const drag = (node) => node.children.forEach((c) => { c.size = { weight: 0.1 + rnd() }; if (isSplit(c)) drag(c); });
  drag(t.root);
  return t;
}
// Repeatable random numbers (mulberry32).
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
// The same tree: ids, order and shares.
function same(a, b, at = '') {
  assert.equal(a.id, b.id, at);
  assert.equal(a.type, b.type, at);
  if (!isSplit(a)) return assert.deepEqual(a.content, b.content, at);
  assert.deepEqual(a.children.map((c) => c.id), b.children.map((c) => c.id), at);
  const sum = (n) => n.children.reduce((x, c) => x + weight(c), 0);
  a.children.forEach((c, i) => {
    assert.ok(Math.abs(weight(c) / sum(a) - weight(b.children[i]) / sum(b)) < 1e-9, `${at}/${c.id} share`);
    same(c, b.children[i], `${at}/${c.id}`);
  });
}

test('any panes closed one after another come back to the very same splits', () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const rnd = random(seed), n = 2 + Math.floor(rnd() * 7);
    let doc = docOf(randomTab(rnd, n));
    const before = clone(doc);
    const order = blocks(doc.spaces[0].tabs[0].root).map((b) => b.content.terminal).sort(() => rnd() - 0.5);
    const closed = closing(doc, ...order.slice(0, 1 + Math.floor(rnd() * (n - 1))));
    for (const { t, was } of closed.reverse()) doc = restoreLayout(doc, was, back(t));
    same(doc.spaces[0].tabs[0].root, before.spaces[0].tabs[0].root, `seed ${seed}`);
  }
});

test('whatever changed meanwhile, every pane shows once, and the others keep their order', () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const rnd = random(seed), n = 3 + Math.floor(rnd() * 5);
    let doc = docOf(randomTab(rnd, n));
    const live = () => blocks(doc.spaces[0].tabs[0].root).map((b) => b.content.terminal);
    const closed = [];
    let next = n + 1;
    for (let i = 0; i < 8; i++) {
      const ts = live(), t = ts[Math.floor(rnd() * ts.length)], what = rnd();
      if (what < 0.4 && ts.length > 1) closed.push(...closing(doc, t));
      else if (what < 0.55 && ts.length > 1) close(doc.spaces[0].tabs[0], `p${t}`); // gone for good
      else if (what < 0.8) splitPane(doc.spaces[0].tabs[0].root, `p${t}`, rnd() < 0.5 ? 'row' : 'column', pane(`t${next}`), `s${next++}`);
      else if (closed.length) {
        const { t: c, was } = closed.pop(), others = live();
        doc = restoreLayout(doc, was, back(c));
        assert.deepEqual(live().filter((x) => x !== c), others, `seed ${seed}`);
        assert.equal(live().filter((x) => x === c).length, 1, `seed ${seed}`);
        const ids = [];
        const walk = (node, top) => { ids.push(node.id); if (isSplit(node)) { assert.ok(top || node.children.length > 1); node.children.forEach((k) => { assert.ok(weight(k) > 0); walk(k); }); } };
        walk(doc.spaces[0].tabs[0].root, true);
        assert.equal(new Set(ids).size, ids.length, `seed ${seed}: an id twice`);
      }
    }
  }
});

test('a neighbour that moved or ended: beside the nearest one left', () => {
  const doc = docOf(tab('tb1', split('column', 's1', 1, pane('a', 1), pane('b', 1), pane('c', 2)), pane('d', 1)));
  const [{ was }] = closing(doc, 'b');
  // The one above ended: above the one that was below.
  let now = clone(doc);
  close(now.spaces[0].tabs[0], 'pa');
  assert.equal(shown(restoreLayout(now, was, back('b'))), 'row[column[b:33 c:67]:50 d:50]');
  // The whole column ended: where the column was.
  now = clone(doc);
  close(now.spaces[0].tabs[0], 'pa');
  close(now.spaces[0].tabs[0], 'pc');
  assert.equal(shown(restoreLayout(now, was, back('b'))), 'row[b:50 d:50]');
  // Everything ended, and something else runs in the tab: its old side of it.
  now = docOf(tab('tb1', pane('x')));
  assert.equal(shown(restoreLayout(now, was, back('b'))), 'row[b:50 x:50]');
});

test('a viewer beside it counts as a neighbour', () => {
  const doc = docOf(tab('tb1', { type: 'block', id: 'pm', content: { mod: 'files', props: { file: '/w/a.md' } }, size: { weight: 1 } }, split('column', 's1', 3, pane('a'), pane('b'))));
  const before = shown(doc);
  const closed = closing(doc, 'a', 'b');
  let now = doc;
  for (const { t, was } of closed.reverse()) now = restoreLayout(now, was, back(t));
  assert.equal(shown(now), before);
});

test('a tab that went with its panes comes back whole, in its place, and so does its space', () => {
  const split3 = () => tab('tb2', pane('a', 1), split('column', 's1', 2, pane('b', 3), { type: 'block', id: 'pm', content: { mod: 'files' } }, pane('c', 1)));
  const doc = { spaces: [{ id: 'sp1', name: '', folder: '/w', tabs: [tab('tb1', pane('x')), { ...split3(), name: 'fix login', extra: 1 }, tab('tb3', pane('y'))] }] };
  const was = tabLayout(doc, 'tb2');
  assert.deepEqual(was.at, [0, 1]);
  assert.equal(was.space.tabs, undefined);
  doc.spaces[0].tabs.splice(1, 1);
  let now = restoreLayout(doc, was, back('a', 'b', ['c', 't9']));
  assert.deepEqual(now.spaces[0].tabs.map((t) => [t.id, t.name, t.extra]), [['tb1', '', undefined], ['tb2', 'fix login', 1], ['tb3', '', undefined]]);
  assert.equal(shown(now, 'tb2'), 'row[a:33 column[b:75 t9:25]:67]', 'the viewer stays closed');
  // Only one of them can come back.
  now = restoreLayout(doc, was, back('b'));
  assert.equal(shown(now, 'tb2'), 'row[b:100]');
  // Its space went too: back in its place among the machine's spaces.
  const empty = { spaces: [{ id: 'sp0', name: '', folder: '/v', tabs: [tab('tb0', pane('z'))] }] };
  now = restoreLayout(empty, { ...was, space: { id: 'sp1', name: 'shop', folder: '/w' }, at: [0, 1] }, back('a'));
  assert.deepEqual(now.spaces.map((s) => [s.id, s.name, s.folder, s.tabs.length]), [['sp1', 'shop', '/w', 1], ['sp0', '', '/v', 1]]);
});

test('nothing is written when there is nothing to put back, or the document is another shape', () => {
  const doc = docOf(tab('tb1', pane('a'), pane('b')));
  const was = tabLayout(doc, 'tb1');
  assert.equal(restoreLayout(doc, was, back('a')), null, 'it shows already');
  close(doc.spaces[0].tabs[0], 'pa');
  assert.equal(restoreLayout(doc, was, back('zz')), null, 'a pane that was not in it');
  assert.equal(restoreLayout(doc, null, back('a')), null);
  assert.equal(restoreLayout(null, was, back('a')), null);
  assert.equal(restoreLayout({ spaces: [{ id: 'sp1', tabs: [{ id: 'tb1', root: { type: 'stack', id: 'tb1', children: [] } }] }] }, was, back('a')), null);
  assert.equal(tabLayout(doc, 'nope'), null);
  assert.equal(tabLayout(undefined, 'tb1'), null);
  const copy = clone(doc);
  restoreLayout(doc, was, back('a'));
  assert.deepEqual(doc, copy, 'the document read stays as it was');
});

test('ids taken elsewhere meanwhile are not used twice', () => {
  const doc = docOf(tab('tb1', split('column', 's1', 1, pane('a'), pane('b')), pane('c')));
  const [{ was }] = closing(doc, 'a');
  doc.spaces[0].tabs.push(tab('tb2', split('column', 's1', 1, { ...pane('q'), id: 'pa' }, pane('r'))));
  let n = 0;
  const now = restoreLayout(doc, was, back('a'), (kind) => `${kind}new${++n}`);
  assert.equal(shown(now), 'row[column[a:50 b:50]:50 c:50]');
  assert.deepEqual(blocks(now.spaces[0].tabs[0].root).map((b) => b.id), ['pnew1', 'pb', 'pc']);
  assert.equal(now.spaces[0].tabs[0].root.children[0].id, 'snew2');
});

test('a neighbour that runs in a new terminal is found by it', () => {
  const doc = docOf(tab('tb1', split('column', 's1', 1, pane('a'), pane('b')), pane('c')));
  const [{ was }] = closing(doc, 'a');
  // b ended and came back as t9, in a pane Herdr made.
  doc.spaces[0].tabs[0].root.children[0] = { type: 'block', id: 'adopt:p:t9', content: { terminal: 't9' } };
  renameTerminal(was, 'b', 't9');
  assert.equal(shown(restoreLayout(doc, was, back('a'))), 'row[column[a:50 t9:50]:50 c:50]');
});

// ---- reopen.js, with a Herdr and an hc that answer a little later, as the real ones do. Herdr
// shows its own copy of the document (model): it writes its changes to the core's (doc) and reads
// someone else's write a moment later. A change of its own made before it has read that one gives
// way to it, with a notice ("Layout changed elsewhere"; window.rs documents_updated).

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const cx = { sleep: (ms) => wait(ms / 20), spawn: (body) => { body(cx); return {}; } };
const SESSION = '11111111-2222-4333-8444-555555555555';

class Fake {
  constructor(doc, { machine = null, agents = [] } = {}) {
    Object.assign(this, { doc, model: clone(doc), version: 7, has: 7, machine, calls: [], runs: [], notes: [], notices: 0, reads: 0, readMs: 1, zoomed: null, next: 50 });
    this.terms = new Map(doc.spaces.flatMap((s) => s.tabs).flatMap((t) => blocks(t.root)).filter((b) => b.content.terminal)
      .map((b) => [b.content.terminal, { state: 'live', agent: agents.includes(b.content.terminal), labels: { 'herdr.space': 'sp1' } }]));
    this.focus = blocks(doc.spaces[0].tabs[0].root)[0].id;
    const store = new Map();
    this.r = new Reopener(this.api(), { get: (k) => store.get(k) ?? null, set: (k, v) => store.set(k, v) });
  }
  full(id) { return this.machine ? `${this.machine}/${id}` : id; }
  local(id) { return String(id).split('/').pop(); }
  tabs() { return this.model.spaces.flatMap((s) => s.tabs.map((t) => ({ s, t }))); }
  write(change) {
    change(this.model);
    if (this.has !== this.version) { this.notices++; this.look(); return; }
    this.doc = clone(this.model);
    this.has = ++this.version;
  }
  look() { this.model = clone(this.doc); this.has = this.version; }
  // Herdr drops tabs and spaces with nothing left in them.
  drop(id) {
    this.write((doc) => {
      for (const s of doc.spaces) {
        for (const t of s.tabs) if (blocks(t.root).some((b) => b.id === id)) close(t, id);
        s.tabs = s.tabs.filter((t) => t.root.children.length);
      }
      doc.spaces = doc.spaces.filter((s) => s.tabs.length);
    });
    if (this.focus === id) this.focus = this.tabs().flatMap(({ t }) => blocks(t.root))[0]?.id ?? null;
  }
  // A labelled terminal the layout doesn't have: right of its tab's last pane, else in a new tab.
  adopt(t) {
    const term = this.terms.get(t), space = term.labels['herdr.space'], id = term.labels['herdr.tab'];
    if (!space || this.tabs().some(({ t: x }) => blocks(x.root).some((b) => b.content.terminal === t))) return;
    this.write((doc) => {
      let s = doc.spaces.find((x) => x.id === space);
      if (!s) doc.spaces.push(s = { id: space, name: '', folder: '/w', tabs: [] });
      const at = s.tabs.find((x) => x.id === id), block = { type: 'block', id: `adopt:p:${t}`, content: { terminal: t } };
      if (at) splitPane(at.root, blocks(at.root).at(-1).id, 'row', block, `adopt:s:${t}`);
      else s.tabs.push({ id, name: '', root: { type: 'row', id, children: [block] } });
    });
    this.adopted = [...(this.adopted ?? []), t];
  }
  api() {
    return {
      home: () => '/home/me',
      machines: () => (this.machine ? [{ name: this.machine, layout: 'ready' }] : []),
      spaces: () => this.model.spaces.map((s, i) => ({ id: this.full(s.id), name: s.name || 'w', named: Boolean(s.name), index: i + 1, machine: this.machine,
        tabs: s.tabs.map((t, j) => ({ id: this.full(t.id), name: t.name || String(j + 1), named: Boolean(t.name), index: j + 1 })) })),
      panes: () => this.tabs().flatMap(({ t }) => blocks(t.root).map((b) => ({ pane: this.full(b.id), tab: this.full(t.id), mod: b.content.mod,
        terminal: b.content.terminal ? this.full(b.content.terminal) : null, title: b.content.terminal ?? 'files', cwd: '/w', focused: b.id === this.focus, zoomed: b.id === (this.drawn ?? this).zoomed,
        app: this.terms.get(b.content.terminal)?.agent ? 'claude-code' : null, program: null }))),
      terminals: () => [...this.terms].map(([t, x]) => ({ address: this.full(t), state: x.state, labels: x.labels, program: { agent: x.agent } })),
      focused: () => {
        const at = this.tabs().find(({ t }) => blocks(t.root).some((b) => b.id === this.focus));
        return at ? { tab: this.full(at.t.id), pane: this.full(this.focus) } : null;
      },
      notify: (n) => this.notes.push(n),
      run: (name, args) => {
        this.runs.push([name, args]);
        // panes() says what was drawn last: a command shows there a moment later.
        this.drawn ??= { zoomed: this.zoomed };
        setTimeout(() => { this.drawn = null; }, 2);
        const id = this.local(args.terminal ?? args.pane ?? args.id ?? '');
        const block = () => this.tabs().flatMap(({ t }) => blocks(t.root)).find((b) => b.id === id || b.content.terminal === id);
        if (name === 'terminal.park') setTimeout(() => { this.terms.get(id).labels = {}; if (block()) this.drop(block().id); }, 3);
        if (name === 'pane.focus' && block()) { this.focus = block().id; if (this.zoomed) this.zoomed = this.focus; }
        if (name === 'pane.zoom') this.focus = this.zoomed === id ? this.focus : id, this.zoomed = this.zoomed === id ? null : id;
      },
      hc: async (args) => {
        this.calls.push(args.join(' '));
        await wait(1);
        const t = this.local(args[1]), term = this.terms.get(t);
        if (args[0] === 'get') return { code: 0, stdout: JSON.stringify({ state: term?.state ?? 'gone', argv: ['/bin/zsh', '-l'], labels: term?.labels, cwd: '/w' }) };
        if (args[0] === 'run') {
          const made = `t${this.next++}`;
          this.terms.set(made, { state: 'live', labels: {} });
          return { code: 0, stdout: JSON.stringify({ address: this.full(made) }) };
        }
        if (args[0] === 'label') {
          for (const kv of args.slice(2)) { const [k, v] = kv.split('='); term.labels = { ...term.labels, [k]: v }; }
          setTimeout(() => this.adopt(t), 1);
        }
        if (args[0] === 'keep') term.kept = true;
        if (args[0] === 'kill') term.state = 'finished';
        return { code: 0, stdout: '{}' };
      },
      exec: async () => ({ code: 0, stdout: '' }),
      core: async (method, params) => {
        assert.equal(params.name, 'herdr-app');
        assert.equal(params.on ?? null, this.machine);
        if (method === 'doc.get') {
          this.reads++;
          const value = clone(this.doc), version = this.version;
          await wait(this.readMs);
          return this.unreadable ? { error: { data: { kind: 'unavailable' } } } : { result: { value, version } };
        }
        await wait(1);
        this.beforeWrite?.();
        this.beforeWrite = null;
        if (params.version !== this.version) return { error: { data: { kind: 'conflict' } } };
        this.doc = clone(params.value);
        setTimeout(() => this.look(), 8);
        return { result: { version: ++this.version } };
      },
    };
  }
  async closed(id) { await this.r.close(cx, id && this.full(id)); }
  async reopened() { await this.r.reopen(cx); await wait(12); } // past any adoption
  shown(id) { return shown(this.doc, id); }
}
const three = () => docOf(tab('tb0', pane('x')), tab('tb1', pane('a', 0.45), split('column', 's1', 0.55, pane('b', 1.1), pane('c', 0.9))));

for (const machine of [null, 'gpu1']) {
  test(`⌘W, then ⌘⇧T: the pane is where it was${machine ? ', on another machine' : ''}`, async () => {
    const f = new Fake(three(), { machine });
    const before = f.shown('tb1');
    f.focus = 'pb';
    await f.closed();
    assert.equal(f.shown('tb1'), 'row[a:45 c:55]', 'it has gone by the time ⌘W is done');
    await f.reopened();
    assert.equal(f.shown('tb1'), before);
    assert.equal(f.adopted, undefined, 'Herdr never had to place it');
    assert.equal(f.notices, 0, 'nor found the layout changed under it');
    assert.equal(f.focus, 'pb');
    // It is in the tab for good: labelled, and kept as Herdr keeps its panes.
    assert.deepEqual([f.terms.get('b').labels['herdr.space'], f.terms.get('b').labels['herdr.tab'], f.terms.get('b').kept], ['sp1', 'tb1', true]);
    assert.equal(f.r.closed.length, 0);
  });
}

test('⌘W twice at once closes two panes, and ⌘⇧T at once brings them back one by one', async () => {
  const f = new Fake(three());
  const before = f.shown('tb1');
  f.focus = 'pc';
  await f.closed();
  f.focus = 'pb';
  await f.closed();
  assert.equal(f.shown('tb1'), 'row[a:100]');
  await f.r.reopen(cx);
  assert.equal(f.focus, 'pb');
  await f.r.reopen(cx);
  assert.equal(f.shown('tb1'), before);
  assert.equal(f.focus, 'pc');
  assert.equal(f.notices, 0);
});

test('after its grace, a new terminal takes its place, and an earlier one goes back beside it', async () => {
  const f = new Fake(three());
  await f.closed('pc');
  await f.closed('pb');
  await wait(5);
  for (const rec of f.r.closed) rec.until = 0;
  f.focus = 'pa';
  f.r.sweep();
  await wait(5);
  assert.equal(f.terms.get('b').state, 'finished');
  await f.reopened();
  assert.equal(f.shown('tb1'), 'row[a:45 t50:55]');
  await f.reopened();
  assert.equal(f.shown('tb1'), 'row[a:45 column[t50:55 t51:45]:55]');
  assert.equal(f.adopted, undefined);
  assert.ok(f.terms.get('t51').kept);
});

test('a pane is closed by its id, also one Herdr made for a labelled terminal; one just gone closes nothing', async () => {
  const f = new Fake(docOf(tab('tb1', pane('a'), { type: 'block', id: 'adopt:p:b', content: { terminal: 'b' } })));
  await f.closed('adopt:p:b');
  assert.equal(f.shown('tb1'), 'row[a:100]');
  f.runs = [];
  await f.closed('adopt:p:b');
  assert.deepEqual(f.runs, [['tab.close', { id: 'adopt:p:b' }]], 'not the tab on screen');
  assert.equal(f.r.closed.length, 1);
});

test("a tab's ×: its splits come back, in the tab's place", async () => {
  const f = new Fake(three());
  f.write((doc) => doc.spaces[0].tabs.push(tab('tb2', pane('y'))));
  const before = f.shown('tb1');
  await f.closed('tb1');
  assert.deepEqual(f.doc.spaces[0].tabs.map((t) => t.id), ['tb0', 'tb2']);
  await f.reopened();
  assert.deepEqual(f.doc.spaces[0].tabs.map((t) => t.id), ['tb0', 'tb1', 'tb2']);
  assert.equal(f.shown('tb1'), before);
  assert.equal(f.adopted, undefined);
});

test('the last pane of a tab, then the one before it: Herdr shows the tab, the other goes beside it', async () => {
  const f = new Fake(docOf(tab('tb0', pane('x')), tab('tb1', split('column', 's1', 1, pane('a', 1), pane('b', 3)))));
  await f.closed('pa');
  await f.closed('pb');
  await wait(8);
  assert.deepEqual(f.doc.spaces[0].tabs.map((t) => t.id), ['tb0']);
  await f.reopened();
  assert.deepEqual(f.adopted, ['b'], 'a lone pane needs no place');
  await f.reopened();
  assert.equal(f.shown('tb1'), 'row[column[a:25 b:75]:100]');
  // Also when both ended meanwhile, and each comes back in a new terminal.
  await f.closed('pa');
  await f.closed(blocks(f.doc.spaces[0].tabs[1].root)[0].id);
  await wait(8);
  for (const rec of f.r.closed) rec.until = 0;
  f.r.sweep();
  await wait(5);
  await f.reopened();
  await f.reopened();
  assert.equal(f.shown('tb1'), 'row[column[t51:25 t50:75]:100]');
});

test('the layout written by someone else meanwhile: worked out again from that', async () => {
  const f = new Fake(three());
  await f.closed('pb');
  f.beforeWrite = () => f.write((doc) => splitPane(doc.spaces[0].tabs[1].root, 'pa', 'column', pane('n'), 's9'));
  await f.reopened();
  assert.equal(f.shown('tb1'), 'row[column[a:50 n:50]:45 column[b:55 c:45]:55]');
  assert.equal(f.adopted, undefined);
});

test("a layout that can't be read or written: Herdr picks the place, as it did before", async () => {
  const f = new Fake(three());
  await f.closed('pb');
  f.unreadable = true;
  await f.reopened();
  assert.deepEqual(f.adopted, ['b']);
  assert.equal(f.shown('tb1'), 'row[a:45 c:28 b:28]');
  assert.equal(f.focus, 'adopt:p:b');
});

test("a machine slow to answer doesn't hold ⌘W up; the place last read does", async () => {
  const f = new Fake(three(), { agents: ['b'] });
  const before = f.shown('tb1');
  f.r.look(cx);
  await wait(30);
  assert.equal(f.reads, 1, 'read once the splits were seen');
  f.readMs = 400;
  const from = Date.now();
  await f.closed('pb');
  assert.ok(Date.now() - from < 300, `closed in ${Date.now() - from} ms`);
  f.readMs = 1;
  await f.reopened();
  assert.equal(f.shown('tb1'), before);
});

test('the splits are read again when an agent’s split changes or focus moves in it, not on every render', async () => {
  const f = new Fake(three(), { agents: ['b'] });
  const render = async () => { f.r.look(cx); await wait(30); return f.reads; };
  assert.equal(await render(), 1);
  assert.equal(await render(), 1);
  f.focus = 'pc';
  assert.equal(await render(), 2);
  f.write((doc) => splitPane(doc.spaces[0].tabs[1].root, 'pa', 'column', pane('n'), 's9'));
  f.terms.set('n', { state: 'live', labels: {} });
  assert.equal(await render(), 3);
  f.focus = 'px'; // a tab with no split
  assert.equal(await render(), 4);
  assert.equal(await render(), 4);
  // Tabs without an agent have nothing that comes back by itself.
  const g = new Fake(three());
  g.r.look(cx);
  await wait(30);
  assert.equal(g.reads, 0);
});

test('an agent that ended by itself comes back in its pane’s place', async () => {
  const f = new Fake(three(), { agents: ['b'] });
  const before = f.shown('tb1').replace('b:', 't50:');
  f.r.look(cx);
  await wait(30);
  const h = f.api(), s = h.spaces()[0], t = s.tabs[1], p = h.panes().find((x) => x.pane === 'pb');
  const snap = { ...paneSnap(p, s, t), layout: f.r.lastLayout(null, 'tb1') };
  f.terms.get('b').state = 'finished';
  f.drop('pb');
  const d = { state: 'finished', reason: 'exited', argv: ['claude'], labels: { 'note.session': SESSION, 'note.cwd': '/w' }, cwd: '/w' };
  f.r.exited(exitRecord(snap, d));
  await f.reopened();
  assert.equal(f.shown('tb1'), before);
  assert.equal(f.adopted, undefined);
  // Its tab went with it: a new tab needs no place.
  assert.equal(exitRecord(snap, d, 0, true).layout, null);
});

test('a tab moved to another space meanwhile: back in it, and labelled as there', async () => {
  const f = new Fake(three());
  const before = f.shown('tb1');
  await f.closed('pb');
  f.write((doc) => doc.spaces.push({ id: 'sp2', name: 'other', folder: '/v', tabs: doc.spaces[0].tabs.splice(1, 1) }));
  await f.reopened();
  assert.equal(f.shown('tb1'), before);
  assert.deepEqual(f.doc.spaces.map((s) => [s.id, s.tabs.map((t) => t.id)]), [['sp1', ['tb0']], ['sp2', ['tb1']]]);
  assert.equal(f.terms.get('b').labels['herdr.space'], 'sp2');
});

test("a tab with a viewer, closed and at once reopened: what was left to close of it isn't", async () => {
  const viewer = { type: 'block', id: 'pm', content: { mod: 'files' } };
  const f = new Fake(docOf(tab('tb0', pane('x')), tab('tb1', pane('a'), viewer, pane('b'))));
  await f.closed('tb1');
  assert.equal(f.shown('tb1'), 'row[files:100]');
  await f.reopened();
  await wait(30);
  assert.deepEqual(blocks(f.doc.spaces[0].tabs[1].root).map((b) => b.id), ['pa', 'pm', 'pb']);
  assert.ok(!f.runs.some(([name]) => name === 'tab.close'));
  // Left alone, the viewer goes too, and its tab with it.
  await f.closed('tb1');
  await wait(30);
  assert.ok(f.runs.some(([name, args]) => name === 'tab.close' && args.id === 'tb1'));
});

test('a zoomed pane there gives way to the splits', async () => {
  const f = new Fake(three());
  await f.closed('pb');
  f.zoomed = f.focus = 'pc';
  await f.reopened();
  assert.equal(f.zoomed, null);
  assert.equal(f.focus, 'pb');
});

test('one that ended a moment ago is started again, not shown dead', async () => {
  const f = new Fake(three());
  const before = f.shown('tb1').replace('b:', 't50:');
  await f.closed('pb');
  await wait(5);
  const list = f.r.h.terminals;
  f.r.h.terminals = () => list().map((t) => (t.address === 'b' ? { ...t, state: 'live' } : t)); // Herdr hasn't heard yet
  f.terms.get('b').state = 'finished';
  await f.reopened();
  assert.equal(f.shown('tb1'), before);
});
