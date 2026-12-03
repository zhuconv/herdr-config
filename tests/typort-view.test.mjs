// my-typort/link.js reads what a clicked terminal shows from its pane's view (terminalRows,
// Herdr 0.1.19): the rows, with the ones the terminal wrapped itself joined, as `hc read` gives
// them, and the width. hc only when there is no pane or view. Herdr is stubbed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const dir = `${root}/herdr-app/mods/my-typort`;
const open = await import(pathToFileURL(`${dir}/open.js`));
const src = readFileSync(`${dir}/link.js`, 'utf8').replace(/^import .*;\n/gm, '').replace(/^export /gm, '');

function load(world) {
  const execs = [];
  const herdr = {
    exec: async (...a) => { execs.push(a); return { code: 1, stdout: '', stderr: '' }; },
    notify() {}, terminals: () => [], panes: () => world.panes, terminalRows: world.terminalRows,
    ...open,
  };
  const f = new Function(...Object.keys(herdr), `${src}\nreturn { viewText, shownText };`);
  return { ...f(...Object.values(herdr)), execs };
}

// A screen `cols` wide from lines; a longer line wraps onto the next row (wrapped: true).
function screen(lines, cols) {
  const rows = [];
  for (const l of lines) {
    const chars = [...l];
    for (let i = 0; i === 0 || i < chars.length; i += cols) {
      const cells = chars.slice(i, i + cols).map((ch) => ({ text: ch, wide: false }));
      while (cells.length < cols) cells.push({ text: '', wide: false });
      rows.push({ cells, wrapped: i + cols < chars.length });
    }
  }
  return rows;
}
const rowsOf = (rows, calls) => (t, from, count) => { calls?.push([from, count]); return { total: rows.length, rows: rows.slice(from, from + count) }; };

test('the alternate screen (Claude Code): its rows, a path it broke found, no process', () => {
  const shown = ['● Wrote the plan to', '  /home/me/research/a-long-folder/pla', '  n-notes.md', 'an unbroken line that is long enough to wrap onto the next row', '$ '];
  const calls = [];
  const { viewText, execs } = load({ panes: [{ pane: 'p1', terminal: 't1', scroll: null }], terminalRows: rowsOf(screen(shown, 40), calls) });
  const v = viewText({ pane: 'p1', terminal: 't1' });
  assert.equal(v.cols, 40);
  assert.deepEqual(v.text.split('\n').map((l) => l.trimEnd()), shown.map((l) => l.trimEnd()));
  assert.deepEqual(open.brokenPaths(v.text, v.cols, '/home/me/research/a-long-folder/pla'), ['/home/me/research/a-long-folder/plan-notes.md']);
  assert.deepEqual(calls, [[0, 0], [0, 6]]);
  assert.equal(execs.length, 0);
});

test('a scrolled normal screen: the rows the view shows and 8 below', () => {
  const calls = [];
  const rows = screen(Array.from({ length: 300 }, (_, i) => `line ${i}`), 40);
  const { viewText } = load({ panes: [{ pane: 'p1', terminal: 't1', scroll: { total: 300, offset: 200, len: 41, from_bottom: 59 } }], terminalRows: rowsOf(rows, calls) });
  const got = viewText({ pane: 'p1', terminal: 't1' }).text.split('\n').map((l) => l.trimEnd());
  assert.equal(got[0], 'line 200');
  assert.equal(got.at(-1), 'line 248');
  assert.deepEqual(calls, [[0, 0], [200, 49]]);
});

test('a wide character takes two columns', () => {
  const cells = [{ text: '中', wide: true }, ...Array.from({ length: 38 }, () => ({ text: '', wide: false }))];
  const { viewText } = load({ panes: [{ pane: 'p1', terminal: 't1', scroll: null }], terminalRows: rowsOf([{ cells, wrapped: false }]) });
  assert.equal(viewText({ pane: 'p1', terminal: 't1' }).cols, 40);
});

test('no pane, or no view: hc read and hc get, as before', async () => {
  const a = load({ panes: [], terminalRows: () => null });
  assert.equal(await a.shownText({ pane: null, terminal: 't1' }), null);
  assert.equal(a.execs.length, 2);
  const b = load({ panes: [{ pane: 'p1', terminal: 't1', scroll: null }], terminalRows: () => null });
  await b.shownText({ pane: 'p1', terminal: 't1' });
  assert.equal(b.execs.length, 2);
});
