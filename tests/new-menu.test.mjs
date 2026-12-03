// my-new-menu (the tab bar's +) opens a tab without a name, as Herdr's own menu does since 0.1.19:
// the tab's label follows its program, and its shell's once the agent exits. From an hcs pane it
// opens the agent on the machine that pane shows (hcs-open). Herdr is stubbed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const src = readFileSync(`${root}/herdr-app/mods/my-new-menu/main.js`, 'utf8');

// A chainable element that records each call; children are kept so ids can be found.
function element() {
  const calls = {}, kids = [];
  const self = new Proxy({}, {
    get(_, key) {
      if (key === 'calls') return calls;
      if (key === 'find') return (id) => (calls.id?.[0] === id ? self : kids.map((k) => k?.find?.(id)).find(Boolean));
      return (...args) => {
        (calls[key] ??= []).push(...args);
        if (key === 'child') kids.push(args[0]);
        if (key === 'children') kids.push(...args[0]);
        if (key === 'when' && args[0]) args[1](self);
        return self;
      };
    },
  });
  return self;
}

function menu(shows) {
  const launches = [];
  const herdr = {
    View: class {}, div: element, svg: element, image: element, h_flex: element, v_flex: element,
    theme: () => ({}), spaces: () => [{ id: 's1', active: true, machine: null }],
    panes: () => [{ pane: 'p1', terminal: 't1', focused: true, cwd: '/Users/me/proj' }],
    knownAgents: () => new Promise(() => {}), run: (cmd, args) => launches.push([cmd, args]),
    openOverlay() {}, closeOverlay() {}, props: () => ({}), window: () => ({ platform: 'macos' }),
    keys: () => [{ section: 'global', action: 'tab.new', keys: 'cmd-t' }], shared: () => null, setShared() {},
    terminals: () => [], home: () => '/Users/me',
    attachedOf: () => shows, hcsOpen: (h, m, c, argv) => ['hcs-open', m, c, ...argv],
  };
  const body = src.replace(/^import .*;\n/gm, '').replace('export default class NewMenu', 'return class NewMenu');
  const Menu = new Function(...Object.keys(herdr), body)(...Object.values(herdr));
  const m = new Menu();
  m.init({}, { focus_handle: () => ({ focus() {} }), spawn() {}, notify() {} });
  m.agents = [{ key: 'claude', name: 'Claude Code', run: ['claude'], installed: true, tint: true, icon: 'x' }];
  const view = m.render();
  view.find('claude').calls.on_click[0]();
  view.calls.on_key_down[0]({ key: '1', modifiers: {} });
  view.find('terminal').calls.on_click[0]();
  return launches;
}

test('an agent or a terminal from the +: a tab without a name', () => {
  assert.deepEqual(menu(null), [
    ['tab.new', { space: 's1', argv: ['claude'] }],
    ['tab.new', { space: 's1', argv: ['claude'] }],
    ['tab.new', { space: 's1' }],
  ]);
});

test('from an hcs pane: on the machine it shows, through hcs-open, still without a name', () => {
  const at = ['hcs-open', 'gpu1', '/home/me/proj'];
  assert.deepEqual(menu({ machine: 'gpu1', cwd: '/home/me/proj' }), [
    ['tab.new', { space: 's1', folder: '/Users/me/proj', argv: [...at, 'claude'] }],
    ['tab.new', { space: 's1', folder: '/Users/me/proj', argv: [...at, 'claude'] }],
    ['tab.new', { space: 's1', folder: '/Users/me/proj', argv: at }],
  ]);
});
