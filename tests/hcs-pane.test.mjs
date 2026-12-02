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
    assert.deepEqual(mod.shown('t5', '/Users/me/web-app', all()), { address: 'gpu1/t44', cwd: '/home/me/shop-api', attached: true });
    assert.deepEqual(mod.shown('t6', '/Users/me/notes', all()), { address: 't6', cwd: '/Users/me/notes', attached: false });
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
