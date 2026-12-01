import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const { PIN_ORDER, placeOf, byPlace, newPlaces } = await import(pathToFileURL(`${root}/herdr-app/mods/my-agents/pins.js`));

test('the label is my-agents.pinorder', () => {
  assert.equal(PIN_ORDER, 'my-agents.pinorder');
});

test('a place is a whole number from 1; anything else is none', () => {
  assert.equal(placeOf('3'), 3);
  assert.equal(placeOf(2), 2);
  for (const v of [undefined, null, '', '0', '-1', '1.5', 'x', 0]) assert.equal(placeOf(v), Infinity, String(v));
});

test('placed pins come first, by place; the rest after them, as they came', () => {
  const places = { a: Infinity, b: 2, c: Infinity, d: 1 };
  const list = ['a', 'b', 'c', 'd'];
  assert.deepEqual(byPlace(list, (x) => places[x]), ['d', 'b', 'a', 'c']);
  // Two with the same place (one came back from a machine that was away) keep the list's order.
  assert.deepEqual(byPlace(['x', 'y'], () => 1), ['x', 'y']);
  assert.deepEqual(byPlace([], () => 1), []);
});

test('a new order gives each pin its place, 1 up, writing only the ones that change', () => {
  const at = { a: 1, b: 2, c: 3 };
  const current = (x) => at[x] ?? Infinity;
  assert.deepEqual(newPlaces(['c', 'a', 'b'], current), [['c', 1], ['a', 2], ['b', 3]]);
  // Neighbours swap; the third keeps its label.
  assert.deepEqual(newPlaces(['b', 'a', 'c'], current), [['b', 1], ['a', 2]]);
  // The same order writes nothing.
  assert.deepEqual(newPlaces(['a', 'b', 'c'], current), []);
});

test('the first drag gives every pin a place; a pin with none gets one when it moves', () => {
  assert.deepEqual(newPlaces(['b', 'a'], () => Infinity), [['b', 1], ['a', 2]]);
  // A pin added since (no place) sits at the bottom; dragged up, it's placed and the rest move down.
  const at = { a: 1, b: 2 };
  assert.deepEqual(newPlaces(['a', 'n', 'b'], (x) => at[x] ?? Infinity), [['n', 2], ['b', 3]]);
});
