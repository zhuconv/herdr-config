import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const codex = { key: 'codex', name: 'Codex', agent: true };
const claude = { key: 'claude', name: 'Claude Code', agent: true };
const automatic = { name: '6', named: false };

for (const file of ['my-projects/model.js', 'my-tabs/projects.js', 'my-agents/projects.js']) {
  const { nameOf, tabsOf } = await import(pathToFileURL(`${root}/herdr-app/mods/${file}`));
  const agent = (title, program = codex) => ({ title, program, address: 't43' });
  test(`${file}: Codex session name excludes its workspace suffix`, () => {
    assert.equal(nameOf(agent('⠧ c-logo | web-app'), automatic), 'c-logo');
    assert.equal(nameOf(agent('c-logo | web-app'), automatic), 'c-logo');
    assert.equal(nameOf(agent('c-logo'), automatic), 'c-logo');
    assert.equal(nameOf(agent('⠴ parser | renderer | my-repo'), automatic), 'parser | renderer');
    assert.equal(nameOf(agent('⠴ 修复图标 | 中文目录'), automatic), '修复图标');
  });
  test(`${file}: manual tab names and other agents stay intact`, () => {
    assert.equal(nameOf(agent('⠧ c-logo | my-repo'), { name: 'custom | label', named: true }), 'custom | label');
    assert.equal(nameOf(agent('✳ parser | renderer', claude), automatic), 'parser | renderer');
    assert.equal(nameOf(agent('Codex'), automatic), 'Codex');
  });
  test(`${file}: an Antigravity (agy) conversation's name is its title as is`, () => {
    const agy = { key: 'antigravity', name: 'Antigravity', agent: true };
    assert.equal(nameOf(agent('planets', agy), automatic), 'planets');
    assert.equal(nameOf(agent('Largest Planet In Solar System', agy), automatic), 'Largest Planet In Solar System');
    assert.equal(nameOf(agent('parser | renderer', agy), automatic), 'parser | renderer', 'no Codex suffix to drop');
    assert.equal(nameOf(agent('', agy), automatic), 'Antigravity', 'no name yet: the program');
  });
  test(`${file}: an oh-my-pi (omp) session's name leaves out omp's π, state and card`, () => {
    const omp = { key: 'omp', name: 'oh-my-pi', agent: true };
    assert.equal(nameOf(agent('π ⡆ 󰈉 PARSER: parser-cleanup', omp), automatic), 'parser-cleanup', 'working, carded after /rename');
    assert.equal(nameOf(agent('π 󰍂 LOGIN: oauth-flow', omp), automatic), 'oauth-flow', 'working after Herdr shown_title dropped braille');
    assert.equal(nameOf(agent('π parser-cleanup', omp), automatic), 'parser-cleanup', 'working without card after shown_title dropped braille');
    assert.equal(nameOf(agent('π a quick fix', omp), automatic), 'a quick fix', 'one-letter word after shown_title dropped braille');
    assert.equal(nameOf(agent('π > 🧪 FLAKY: Fix flaky park tests', omp), automatic), 'Fix flaky park tests', 'your turn');
    assert.equal(nameOf(agent('π ! parser-cleanup', omp), automatic), 'parser-cleanup', 'needs you, no card');
    assert.equal(nameOf(agent('π : parser-cleanup', omp), automatic), 'parser-cleanup', 'static working mark');
    assert.equal(nameOf(agent('π: parser-cleanup', omp), automatic), 'parser-cleanup', 'state turned off');
    assert.equal(nameOf(agent('🔵 π > parser-cleanup', omp), automatic), 'parser-cleanup', 'a tui.titlePrefix marker');
    assert.equal(nameOf(agent('π ○ 👨‍💻 Z3: pair session', omp), automatic), 'pair session', 'an emoji sequence as the icon');
    assert.equal(nameOf(agent('π > πr² area', omp), automatic), 'πr² area', 'a name that starts with π keeps it');
    assert.equal(nameOf(agent('π πr² area', omp), automatic), 'πr² area', 'a name starting with π after shown_title');
    assert.equal(nameOf(agent('Fix: the parser', omp), automatic), 'Fix: the parser', 'no icon: not a card');
    assert.equal(nameOf(agent('π >', omp), automatic), 'oh-my-pi', 'no name yet: the program');
    assert.equal(nameOf(agent('π', omp), automatic), 'oh-my-pi', 'no name yet after shown_title');
    assert.equal(nameOf(agent('omp', omp), automatic), 'oh-my-pi');
    assert.equal(nameOf(agent('π > 🧪 FLAKY: Fix', claude), automatic), 'π > 🧪 FLAKY: Fix', 'only omp titles change');
  });
  test(`${file}: a pi session's name leaves out pi's π and folder`, () => {
    const pi = { key: 'pi', name: 'Pi', agent: true };
    assert.equal(nameOf(agent('π - parser-cleanup - web-app', pi), automatic), 'parser-cleanup');
    assert.equal(nameOf(agent('π - fix - the parser - web-app', pi), automatic), 'fix - the parser', 'a name with " - " keeps it');
    assert.equal(nameOf(agent('π - web-app', pi), automatic), 'Pi', 'no name yet: the program, not the folder');
    assert.equal(nameOf(agent('π - web-app', pi), { name: 'review', named: true }), 'review', 'a tab someone named');
    assert.equal(nameOf(agent('pi', pi), automatic), 'Pi');
    assert.equal(nameOf(agent('π - parser - web-app', claude), automatic), 'π - parser - web-app', 'only pi titles change');
  });
  test(`${file}: tab and project rows use the session name`, () => {
    const spaces = [{ id: 's1', index: 1, machine: null, tabs: [{ ...automatic, id: 'tb1', index: 1 }] }];
    const panes = [{ pane: 'p1', tab: 'tb1', terminal: 't43', title: '⠧ c-logo | web-app', program: codex, cwd: '/work/web-app' }];
    assert.equal(tabsOf(spaces, panes, [])[0].listed[0].name, 'c-logo');
  });
}
