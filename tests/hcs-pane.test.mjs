// A pane hcs attached a shell on another machine to: this Mac's terminal runs `hc attach`, and its
// header (my-pane) and ⌘-click (my-typort) go by the attached terminal. Both mods carry the same
// shown(); the same cases run against each copy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const pane = await import(pathToFileURL(`${root}/herdr-app/mods/my-pane/fork.js`));
const typort = await import(pathToFileURL(`${root}/herdr-app/mods/my-typort/open.js`));

// Herdr's terminals(): the Mac's t5 runs `hc attach gpu1/t44`, an hcs shell whose Claude runs in
// ~/shop-api there.
const all = () => [
  { address: 't5', state: 'live', cwd: '/Users/me/web-app', foreground: { argv: ['hc', 'attach', 'gpu1/t44'], cwd: '/Users/me/web-app' } },
  { address: 'gpu1/t44', parent: 't5', state: 'live', cwd: '/home/me', labels: { hcs: '1', 'note.cwd': '/home/me/shop-api' },
    foreground: { argv: ['claude', '--resume'], cwd: '/home/me/shop-api' } },
  { address: 't6', state: 'live', cwd: '/Users/me/notes', foreground: { argv: ['zsh'], cwd: '/Users/me/notes' } },
];

for (const [name, mod] of [['my-pane', pane], ['my-typort', typort]]) {
  test(`${name}: an attach pane shows the attached terminal, in the folder its program runs in`, () => {
    const pick = ({ address, cwd, attached }) => ({ address, cwd, attached });
    assert.deepEqual(pick(mod.shown('t5', '/Users/me/web-app', all())), { address: 'gpu1/t44', cwd: '/home/me/shop-api', attached: true });
    assert.deepEqual(pick(mod.shown('t6', '/Users/me/notes', all())), { address: 't6', cwd: '/Users/me/notes', attached: false });
    // No foreground program known there: the hook's folder, else the terminal's.
    let ts = all();
    delete ts[1].foreground;
    assert.equal(mod.shown('t5', null, ts).cwd, '/home/me/shop-api');
    delete ts[1].labels['note.cwd'];
    assert.equal(mod.shown('t5', null, ts).cwd, '/home/me');
    // Nothing known about the pane's own program: its live hcs shell counts as attached.
    ts = all();
    delete ts[0].foreground;
    assert.equal(mod.shown('t5', null, ts).address, 'gpu1/t44');
    ts[1].state = 'finished';
    assert.equal(mod.shown('t5', '/Users/me/web-app', ts).attached, false);
    // Back at the pane's own shell (the attach detached), the hcs shell still lives: not shown.
    ts = all();
    ts[0].foreground = { argv: ['zsh'], cwd: '/Users/me/web-app' };
    assert.equal(mod.shown('t5', '/Users/me/web-app', ts).attached, false);
  });

  test(`${name}: only hc's attach counts`, () => {
    assert.equal(mod.hcAttached(['hc', 'attach', 'gpu1/t44']), 'gpu1/t44');
    assert.equal(mod.hcAttached(['/opt/homebrew/bin/hc', 'attach', '--quiet', 'gpu1/t44']), 'gpu1/t44');
    assert.equal(mod.hcAttached(['herdr-core', 'attach', 't9']), 't9');
    assert.equal(mod.hcAttached(['claude', 'attach', 'b83eccb9']), null);
    assert.equal(mod.hcAttached(['hc', 'ls']), null);
    assert.equal(mod.hcAttached(['hc', 'attach']), null);
    assert.equal(mod.hcAttached(null), null);
  });
}

test('my-typort: a click goes to the attached machine and folder; other terminals as Herdr gives them', () => {
  const src = (terminal, machine, cwd) => ({ terminal, machine, cwd, pane: 'p1', tab: 'tb1', space: 'sp1' });
  assert.deepEqual(typort.placeOf(src('t5', null, '/Users/me/web-app'), all()), { machine: 'gpu1', cwd: '/home/me/shop-api', attached: true });
  assert.deepEqual(typort.placeOf(src('t6', null, '/Users/me/notes'), all()), { machine: null, cwd: '/Users/me/notes', attached: false });
  assert.deepEqual(typort.placeOf(src('gpu1/t44', 'gpu1', '/home/me/shop-api'), all()), { machine: 'gpu1', cwd: '/home/me/shop-api', attached: false });
  assert.equal(typort.machineOf('gpu1/t44'), 'gpu1');
  assert.equal(typort.machineOf('t5'), null);
});

// The left panel, the tab bar, the Agents list and ⌃Tab (my-projects/model.js, copied into each)
// file such a pane by what it shows, as if it had been opened there.
const model = await import(pathToFileURL(`${root}/herdr-app/mods/my-projects/model.js`));
const { windowTitle } = await import(pathToFileURL(`${root}/herdr-app/mods/my-projects/title.js`));
const claude = { key: 'claude', name: 'Claude Code', agent: true };
const zsh = { key: 'shell', name: 'zsh', shell: true };
const hcProg = { key: 'program', name: 'hc' };
const state = { projects: [{ name: 'shop', dirs: ['gpu1|/home/me/shop-api'] }, { name: 'web', dirs: ['|/Users/me/web-app'] }], loose: [] };
const withProgs = (prog) => all().map((t) => (t.address === 'gpu1/t44' ? { ...t, program: prog } : t));

test('model.js attachedOf: the attached terminal, its machine and its program\'s folder', () => {
  assert.deepEqual(
    (({ address, machine, cwd }) => ({ address, machine, cwd }))(model.attachedOf('t5', all())),
    { address: 'gpu1/t44', machine: 'gpu1', cwd: '/home/me/shop-api' });
  assert.equal(model.attachedOf('t6', all()), null);
  assert.equal(model.attachedOf('gpu1/t44', all()), null);
  // An attach to a terminal of this computer: machine null.
  assert.equal(model.attachedOf('t9', [{ address: 't9', foreground: { argv: ['hc', 'attach', 't6'] } }, ...all()]).machine, null);
  assert.equal(model.hcAttached(['hc', 'attach', 'gpu1/t44']), 'gpu1/t44');
});

test('model.js tabsOf: a Mac tab holding an hcs pane files by the attached machine and folder; the tab stays the space\'s', () => {
  const spaces = [{ id: 'sp1', machine: null, folder: '/Users/me', tabs: [{ id: 'tb1', index: 0 }, { id: 'tb2', index: 1 }] }];
  const panes = [
    { pane: 'p1', tab: 'tb1', terminal: 't5', cwd: '/Users/me/web-app', title: 'shop-fix', program: hcProg, status: 'working', app: 'claude-code' },
    { pane: 'p2', tab: 'tb2', terminal: 't6', cwd: '/Users/me/web-app', title: 'zsh', program: zsh },
  ];
  const agents = [{ pane: 'p1', address: 't5', status: 'working', title: 'shop-fix', program: hcProg }];
  const ts = withProgs(claude);
  const [hcs, plain] = model.tabsOf(spaces, panes, agents, model.agentKeys(), new Map(), new Map(), ts);
  assert.equal(hcs.key, 'gpu1|/home/me/shop-api');
  assert.equal(hcs.machine, null); // where the tab is: dropZone and merges go by it
  assert.equal(hcs.listed[0].program, claude);
  assert.equal(plain.key, '|/Users/me/web-app');
  assert.equal(model.tabProject(hcs, state), 'shop');
  // Without the terminals (an old caller), as before.
  assert.equal(model.tabsOf(spaces, panes, agents)[0].key, '|/Users/me/web-app');
});

test('model.js projectOf, asShown and withBackground go by what an hcs pane shows', () => {
  const p = { pane: 'p1', tab: 'tb1', terminal: 't5', cwd: '/Users/me/web-app', program: hcProg };
  const space = { id: 'sp1', machine: null, folder: '/Users/me' };
  assert.equal(model.projectOf(p, all()[0], space, state, all()), 'shop');
  assert.equal(model.projectOf(p, all()[0], space, state), 'web');
  assert.equal(model.asShown(p, withProgs(zsh)).program, zsh);
  // `claude attach` (a background session, no status) in the hcs shell: listed, by its labels.
  const ts = withProgs(claude).map((t) => (t.address === 'gpu1/t44' ? { ...t, labels: { ...t.labels, 'note.state': 'working' } } : t));
  const list = model.withBackground([], { panes: [p], spaces: [{ ...space, tabs: [{ id: 'tb1', index: 0 }] }], terminals: ts });
  assert.equal(list.length, 1);
  assert.equal(list[0].program, claude);
  assert.equal(list[0].status, 'working');
});

test('title.js: the window title names the project and program an hcs pane shows', () => {
  const panes = [{ pane: 'p1', tab: 'tb1', terminal: 't5', cwd: '/Users/me/web-app', title: '~', program: hcProg }];
  assert.equal(windowTitle({ pane: 'p1', terminal: 't5' }, { panes, terminals: withProgs(zsh), tabs: [], state }), 'Herdr — shop · zsh');
});
