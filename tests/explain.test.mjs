// The pane menu's Explain in codex / Explain in agy: what counts as selected in a Claude pane
// (mods/my-menu/selected.js), the new session's message, names and command (mods/my-tabs/explain.js),
// and its pane, a quarter of the height below (layoutdoc.js insertBelow).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const mod = (path) => import(pathToFileURL(`${root}/herdr-app/mods/${path}`));
const { onScreen, selectionText } = await mod('my-menu/selected.js');
const { promptFor, namesFor, AGENTS, loginArgv, nodeOf, nodeArgv } = await mod('my-tabs/explain.js');
const { insertBelow } = await mod('my-tabs/layoutdoc.js');

// Rows as terminalRows gives them: a wide character is one cell of two columns, a blank cell "".
const row = (s, wrapped = false) => ({ wrapped, cells: [...s].map((c) => ({ text: c === ' ' ? '' : c, wide: /[\u2e80-\uffef]/.test(c) })) });
const screen = [
  '❯ 解释一下 CAS',
  '',
  '⏺ CAS 是一种乐观锁：先读出版本号，写回时再核',
  '  对，版本变了就重试。The writer that loses the',
  '  race reads again and retries.',
  '',
  '    const set = await write(doc, version);',
  '    if (!set) retry();',
  '  │ 字段 │ 含义 │',
  '────────────────────────',
].map((s) => row(s));

test('a copy is on the screen however Claude joined the lines the screen wrapped', () => {
  for (const text of [
    '先读出版本号，写回时再核对，版本变了就重试',
    'The writer that loses the race reads again and retries.',
    'const set = await write(doc, version);\nif (!set) retry();',
    '│ 字段 │ 含义 │',
    'CAS',
  ]) assert.equal(onScreen(text, screen), true, text);
});

test('what was copied elsewhere is not, nor is next to nothing', () => {
  for (const text of ['先读出版本号，然后提交', 'an API key from another window', '', ' \n', '─', 'C', 'x'.repeat(30001)]) assert.equal(onScreen(text, screen), false, text.slice(0, 40));
});

test('a selection longer than the screen counts by the end that shows', () => {
  const lines = Array.from({ length: 60 }, (_, i) => `line ${i} says something of its own`);
  const all = lines.join('\n');
  assert.equal(onScreen(all, lines.slice(40).map((s) => row(s))), true);
  assert.equal(onScreen(all, lines.slice(0, 20).map((s) => row(s))), true);
  assert.equal(onScreen(all, lines.slice(20, 40).map((s) => row(s))), false);
});

test("Herdr's own selection: the cells between its ends, whichever came first", () => {
  const rows = [row('先读出 version first,', true), row('then write'), row('  and retry')];
  const sel = (a, b) => ({ start: { row: 5 + a[0], col: a[1] }, end: { row: 5 + b[0], col: b[1] } });
  assert.equal(selectionText(sel([0, 7], [2, 4]), rows), 'version first,then write\n  and');
  assert.equal(selectionText(sel([2, 4], [0, 7]), rows), 'version first,then write\n  and');
  assert.equal(selectionText(sel([0, 1], [0, 5]), rows.slice(0, 1)), '先读出'); // from a wide character's second column
  assert.equal(selectionText(sel([0, 13], [0, 9]), rows.slice(0, 1)), 'rsion');
});

test('the message names the session and quotes the text as it is', () => {
  assert.equal(promptFor('gpu1/t5', 'api-fix', 'a "b"\nc'), 'Read gpu1/t5 session, named api-fix. explain "a "b"\nc"');
  assert.equal(promptFor('gpu1/t5', null, 'x'), 'Read gpu1/t5 session. explain "x"');
});

test('explain-<name>, and an hc name hc takes and no live terminal has', () => {
  const none = new Set();
  assert.deepEqual(namesFor('api-fix', none), { session: 'explain-api-fix', hc: 'explain-api-fix' });
  assert.deepEqual(namesFor('api-fix', new Set(['explain-api-fix'])), { session: 'explain-api-fix-2', hc: 'explain-api-fix-2' });
  assert.deepEqual(namesFor('订单导出', none), { session: 'explain-订单导出', hc: 'explain' });
  assert.deepEqual(namesFor('Fix the CSV (fork)', none), { session: 'explain-Fix the CSV (fork)', hc: 'explain-fix-the-csv-fork' });
  const long = 'antigravity-agy-edit-defects';
  assert.deepEqual(namesFor(long, none), { session: `explain-${long}`, hc: 'explain-antigravity-agy-edit' });
  for (const s of [long, 'x'.repeat(50), '_a', 'a'.repeat(24), 'python-3.13-release-notes-and-more', 't7', '--']) {
    for (const taken of [none, new Set([namesFor(s, none).hc])]) {
      const { hc } = namesFor(s, taken);
      assert.match(hc, /^[a-z0-9][a-z0-9_.-]{0,31}$/, s);
      assert.equal(taken.has(hc), false);
    }
  }
});

test('the message reaches the agent as one argument, through the login shell and on a compute node', () => {
  const text = 'it\'s `x` $HOME "q"\n  第二行 \\';
  const [prompt] = AGENTS.codex(promptFor('gpu1/t4', 'n', text)).slice(-1);
  const print = [process.execPath, '-e', 'process.stdout.write(JSON.stringify(process.argv.slice(1)))', prompt];
  const env = { ...process.env, SHELL: '/bin/sh', HOME: '/nonexistent' };
  const [sh, ...rest] = loginArgv(print);
  assert.deepEqual(JSON.parse(spawnSync(sh, rest, { env, input: '' }).stdout), [prompt]); // the shell that stays then ends with its input

  const node = nodeOf({ 'note.host': 'c123-456', 'note.cwd': "/work/it's here" });
  assert.deepEqual(node, { host: 'c123-456', cwd: "/work/it's here" });
  const argv = nodeArgv(node, print);
  assert.deepEqual(argv.slice(3, 5), ['sh', 'c123-456']);
  const start = execFileSync('/bin/sh', ['-c', `printf %s ${argv[5]}`]).toString();
  assert.ok(start.startsWith("cd '/work/it'\\''s here' && exec "));
  assert.deepEqual(JSON.parse(execFileSync('/bin/sh', ['-c', start.slice(start.indexOf('exec '))])), [prompt]);
  assert.equal(nodeOf({ 'note.session': 'x' }), null);
  assert.equal(nodeOf({ 'note.host': 'a; rm -rf' }), null);
  assert.equal(nodeOf(undefined), null);
});

test('agy takes its first message after -i', () => {
  assert.deepEqual(AGENTS.agy('p'), ['agy', '--mode', 'auto', '-i', 'p']);
});

const blk = (t, w) => ({ type: 'block', id: `p${t}`, content: { terminal: t }, ...(w ? { size: { weight: w } } : {}) });
const tab = (id, ...children) => ({ id, name: '', root: { type: 'row', id, children } });
const doc = (...tabs) => ({ spaces: [{ id: 'S', name: '', folder: '/x', tabs }] });
const show = (n) => {
  const w = n.size?.weight ? `:${Math.round(n.size.weight * 1000) / 1000}` : '';
  return (n.type === 'block' ? n.content.terminal ?? n.content.mod : `${n.type}[${n.children.map(show).join(' ')}]`) + w;
};
const below = (d, t, at = 'T') => insertBelow(d, { tab: at, pane: `p${t}`, terminal: 'new', share: 1 / 4 });

test('a pane alone in its tab: three quarters above, a quarter below', () => {
  const d = doc(tab('A', blk('z')), tab('T', blk('a'))), was = JSON.stringify(d);
  const r = below(d, 'a');
  assert.equal(show(r.doc.spaces[0].tabs[1].root), 'row[column[a:0.75 new:0.25]]');
  assert.deepEqual([r.space, r.tab], ['S', 'T']);
  assert.equal(JSON.stringify(d), was);
  const col = r.doc.spaces[0].tabs[1].root.children[0];
  assert.match(col.id, /^s[0-9a-f]{32}$/);
  assert.match(col.children[1].id, /^p[0-9a-f]{32}$/);
});

test('beside others: its column keeps the width it had', () => {
  assert.equal(show(below(doc(tab('T', blk('a', 0.6), blk('b', 0.4))), 'b').doc.spaces[0].tabs[0].root), 'row[a:0.6 column[b:0.75 new:0.25]:0.4]');
});

test('in a column: only its own height is shared, 3 to 1', () => {
  const column = { type: 'column', id: 's1', children: [blk('a', 0.5), blk('b', 1), blk('c', 0.5)], size: { weight: 0.5 } };
  const r = below(doc(tab('T', column, blk('d', 0.5))), 'b');
  assert.equal(show(r.doc.spaces[0].tabs[0].root), 'row[column[a:0.25 b:0.375 new:0.125 c:0.25]:0.5 d:0.5]');
  // Again from the same pane: the newest is right below it.
  const again = insertBelow(r.doc, { tab: 'T', pane: 'pb', terminal: 'new2', share: 1 / 4 });
  assert.equal(show(again.doc.spaces[0].tabs[0].root), 'row[column[a:0.25 b:0.281 new2:0.094 new:0.125 c:0.25]:0.5 d:0.5]');
});

test('nothing is written for a pane or tab that is gone, or a document it does not know', () => {
  assert.equal(below(doc(tab('T', blk('a'))), 'gone'), null);
  assert.equal(below(doc(tab('T', blk('a'))), 'a', 'gone'), null);
  for (const odd of [null, {}, { spaces: [{ id: 'S', tabs: [{ id: 'T', root: { type: 'grid', id: 'T', children: [blk('a')] } }] }] }]) assert.equal(below(odd, 'a'), null);
});
