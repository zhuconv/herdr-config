import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const mods = `${root}/herdr-app/mods`;
const { Sortable, DUR, liftColors } = await import(pathToFileURL(`${mods}/my-projects/sortable.js`));

// A stand-in for a handler's cx: notify counts, timers wait in a queue until run().
function fakeCx() {
  const cx = { notes: 0, queue: [], commits: [] };
  cx.notify = () => { cx.notes++; };
  cx.timer = { after: (ms, fn) => { cx.queue.push({ ms, fn }); } };
  cx.run = () => { const q = cx.queue.shift(); assert.ok(q, 'a timer was waiting'); q.fn(cx); return q.ms; };
  cx.runAll = () => { let n = 0; while (cx.queue.length) { cx.run(); n++; } return n; };
  return cx;
}

// Three blocks in a list whose top is at y 100: a (one row, 33 px at zoom 1.1), b (open: 99 px)
// and c (one row). The view (root) spans y 50..650, x 0..300.
const G = 33, TOP = 100;
function list() {
  const s = new Sortable('t');
  s.size('a', G); s.size('b', 3 * G); s.size('c', G);
  s.items(['a', 'b', 'c']);
  return s;
}
const view = { x: 0, y: 50, width: 300, height: 600 };
const at = (x, y, held = 'left') => ({ position: { x, y }, local_position: { x: x - view.x, y: y - view.y }, bounds: view, pressed_button: held });
// A press 10 px into a block's row whose top is at rowTop.
const press = (rowTop) => ({ position: { x: 60, y: rowTop + 10 }, local_position: { x: 52, y: 10 }, bounds: { x: 8, y: rowTop, width: 284, height: G } });

test('a press that stays within 4 px is a click: nothing moves', () => {
  const s = list(), cx = fakeCx();
  s.press('a', ['a', 'b', 'c'], press(TOP), cx);
  assert.ok(s.active());
  assert.ok(!s.moving());
  s.move(at(62, TOP + 11), cx);
  assert.deepEqual(s.items(['a', 'b', 'c']).map((i) => i.key), ['a', 'b', 'c']);
  assert.equal(s.lifted(), null);
  s.up(cx, () => assert.fail('no commit'));
  assert.ok(!s.active());
  assert.ok(!s.swallow(), 'the release is a click');
});

test('lifted, the block leaves the list and a gap its height holds its place, then closes to a row', () => {
  const s = list(), cx = fakeCx();
  s.press('b', ['a', 'b', 'c'], press(TOP + G), cx);
  s.move(at(60, TOP + G + 20), cx);
  assert.ok(s.moving());
  // First draw: the same layout, the open block swapped for a gap of its height.
  assert.deepEqual(s.items(['a', 'b', 'c']), [
    { gap: 't-gap-0', h: 0 }, { key: 'a', h: null },
    { gap: 't-gap-1', h: 3 * G }, { key: 'c', h: null },
    { gap: 't-gap-end', h: 0 },
  ]);
  // The copy sits under the pointer, as far into its row as the press was.
  assert.deepEqual(s.lifted(), { key: 'b', top: TOP + G + 10 - view.y, id: 't-lift', glide: false });
  // A moment later the gap closes to one row.
  cx.run();
  assert.deepEqual(s.items(['a', 'b', 'c']).filter((i) => i.gap).map((i) => i.h), [0, G, 0]);
});

test('the others make room where it would land; let go, it glides there and the order is new', () => {
  const s = list(), cx = fakeCx();
  s.press('a', ['a', 'b', 'c'], press(TOP), cx);
  s.move(at(60, TOP + 20), cx);
  cx.run();
  // Its top (pointer - 10) past b's middle (149.5) but not c's (215.5): it would go after b.
  s.move(at(60, TOP + 80), cx);
  assert.deepEqual(s.items(['a', 'b', 'c']).filter((i) => i.gap).map((i) => i.h), [0, G, 0]);
  // Past c's middle too: the end.
  s.move(at(60, TOP + 4 * G), cx);
  assert.deepEqual(s.items(['a', 'b', 'c']).filter((i) => i.gap).map((i) => i.h), [0, 0, G]);
  const orders = [];
  s.up(cx, (order) => orders.push(order));
  assert.ok(s.swallow(), 'the release is not a click');
  // Settling: a new copy, where the old one was, that the next draw sends to the gap.
  assert.equal(s.lifted().id, 't-settle');
  assert.equal(s.lifted().top, Math.min(TOP + 4 * G - 10, TOP + 4 * G + 6) - view.y);
  cx.run();
  assert.equal(s.lifted().top, TOP + 4 * G - view.y, 'the gap: after b (99) and c (33)');
  assert.equal(cx.run(), DUR + 20);
  assert.deepEqual(orders, [['b', 'c', 'a']]);
  // A one-row block is done when it lands.
  assert.ok(!s.active());
  assert.equal(s.lifted(), null);
});

test('an open block opens again where it lands', () => {
  const s = list(), cx = fakeCx();
  s.press('b', ['a', 'b', 'c'], press(TOP + G), cx);
  s.move(at(60, TOP + G + 20), cx);
  cx.run();
  s.move(at(60, TOP + 5), cx); // up past a's middle
  const orders = [];
  s.up(cx, (order) => orders.push(order));
  cx.run(); cx.run();
  assert.deepEqual(orders, [['b', 'a', 'c']]);
  // Drawn in the new order: first a row high, then its own height, both with the motion.
  assert.deepEqual(s.items(['b', 'a', 'c']), [{ key: 'b', h: G }, { key: 'a', h: null }, { key: 'c', h: null }]);
  cx.run();
  assert.deepEqual(s.items(['b', 'a', 'c'])[0], { key: 'b', h: 3 * G });
  cx.run();
  assert.ok(!s.active());
  assert.deepEqual(s.items(['b', 'a', 'c'])[0], { key: 'b', h: null });
});

test('let go outside the view, it goes back where it was and nothing is written', () => {
  const s = list(), cx = fakeCx();
  s.press('a', ['a', 'b', 'c'], press(TOP), cx);
  s.move(at(60, TOP + 20), cx);
  cx.run();
  s.move(at(60, TOP + 150), cx);
  s.move({ position: { x: 420, y: TOP + 150 }, local_position: { x: 420, y: TOP + 100 }, bounds: view, pressed_button: 'left' }, cx);
  assert.deepEqual(s.items(['a', 'b', 'c']).filter((i) => i.gap).map((i) => i.h), [G, 0, 0]);
  s.up(cx, () => assert.fail('no commit'));
  cx.runAll();
  assert.ok(!s.active());
});

test('a lifted row starts halfway between two turns: half a row up or down takes one', () => {
  // a, b, c one row each; b lifted at its place (its top 133). The others closed up: a 100..133,
  // c 133..166, middles 116.5 and 149.5.
  const s = new Sortable('t'), cx = fakeCx();
  for (const k of ['a', 'b', 'c']) s.size(k, G);
  s.press('b', ['a', 'b', 'c'], press(TOP + G), cx);
  const gaps = () => s.items(['a', 'b', 'c']).filter((i) => i.gap).map((i) => i.h);
  s.move(at(60, TOP + G + 10 + 5), cx);
  cx.run();
  assert.deepEqual(gaps(), [0, G, 0], '5 px down: still its own place');
  s.move(at(60, TOP + G + 10 - 15), cx);
  assert.deepEqual(gaps(), [0, G, 0], '15 px up: still its own place');
  s.move(at(60, TOP + G + 10 + 17), cx);
  assert.deepEqual(gaps(), [0, 0, G], '17 px down: past c');
  s.move(at(60, TOP + G + 10 - 17), cx);
  assert.deepEqual(gaps(), [G, 0, 0], '17 px up: past a');
});

test('a release this view never heard: the next move without the button ends the drag in place', () => {
  const s = list(), cx = fakeCx();
  s.press('a', ['a', 'b', 'c'], press(TOP), cx);
  s.move(at(60, TOP + 20), cx);
  cx.run();
  s.move(at(60, TOP + 150), cx);
  s.move(at(60, TOP + 160, null), cx);
  assert.equal(s.lifted().id, 't-settle');
  cx.runAll();
  assert.ok(!s.active());
  // A press whose release went elsewhere is forgotten at the next move.
  s.press('a', ['a', 'b', 'c'], press(TOP), cx);
  s.move(at(60, TOP + 40, null), cx);
  assert.ok(!s.active());
});

test('the copy stays near the list, above and below', () => {
  const s = list(), cx = fakeCx();
  s.press('c', ['a', 'b', 'c'], press(TOP + 4 * G), cx);
  s.move(at(60, TOP + 900), cx);
  assert.equal(s.lifted().top, TOP + 4 * G + 6 - view.y, 'the others are 4 rows high');
  s.move(at(60, 0), cx);
  assert.equal(s.lifted().top, TOP - 6 - view.y);
});

test('a block whose height is not known yet does not start a drag', () => {
  const s = new Sortable('t'), cx = fakeCx();
  s.size('a', G);
  s.press('a', ['a', 'b'], press(TOP), cx);
  s.move(at(60, TOP + 40), cx);
  assert.ok(!s.active());
});

test('a block that goes away mid-drag ends it; one that comes is drawn at the end', () => {
  const s = list(), cx = fakeCx();
  s.press('a', ['a', 'b', 'c'], press(TOP), cx);
  s.move(at(60, TOP + 20), cx);
  cx.run();
  assert.deepEqual(s.items(['a', 'b', 'c', 'n']).filter((i) => i.key).map((i) => i.key), ['b', 'c', 'n']);
  assert.deepEqual(s.items(['b', 'c']).map((i) => i.key), ['b', 'c']);
  assert.ok(!s.active());
});

test('blocks that went or came while it was dragged: the order written leaves them out, or at the end', () => {
  const s = list(), cx = fakeCx();
  s.press('a', ['a', 'b', 'c'], press(TOP), cx);
  s.move(at(60, TOP + 20), cx);
  cx.run();
  s.move(at(60, TOP + 150), cx);
  s.items(['a', 'c', 'n']); // b went, n came
  const orders = [];
  s.up(cx, (order) => orders.push(order));
  cx.runAll();
  assert.deepEqual(orders, [['c', 'a', 'n']]);
});

test('the lifted row is a step lighter than a selected one, edged in the selection color', () => {
  const t = { chrome: '#1b1d25', selected: '#2a2c37', foreground: '#f8f8f2', selection: '#44475a', input: '#3b3d48' };
  assert.deepEqual(liftColors(t), { bg: '#2f313c', edge: '#44475a' });
  // A see-through selected color (Herdr's: white at 9%) is taken as it looks on the sidebar,
  // not as white.
  assert.deepEqual(liftColors({ ...t, selected: '#ffffff17' }), { bg: '#35363d', edge: '#44475a' });
  // Colors it can't read: the selected color as it is, and the input border for an edge.
  assert.deepEqual(liftColors({ selected: 'rgba(1,2,3,.1)', input: '#3b3d48' }), { bg: 'rgba(1,2,3,.1)', edge: '#3b3d48' });
});

test('my-agents keeps an exact copy of my-projects/sortable.js', () => {
  const own = readFileSync(`${mods}/my-projects/sortable.js`, 'utf8');
  const copy = readFileSync(`${mods}/my-agents/sortable.js`, 'utf8');
  assert.equal(copy.slice(copy.indexOf('\n') + 1), own);
});
