// A Claude session that runs as another account (/auth reopens it with `cswap run <slot>`) keeps
// its entry in that account's own config folder, not in ~/.claude. The pane's Fork (my-pane
// fork.js), ⌘⇧T (my-tabs reopen.js) and Copy link (agent-deck-overview resume.js) find it there,
// and what they start runs as that account too.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve, join, dirname } from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync, spawn } from 'node:child_process';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const load = (f) => import(pathToFileURL(`${root}/herdr-app/mods/${f}`));
const fork = await load('my-pane/fork.js');
const reopen = await load('my-tabs/reopen.js');
const link = await load('agent-deck-overview/resume.js');

const ID = '0a1b2c3d-0000-4000-8000-000000000001';
const OLD = '0e1f2a3b-0000-4000-8000-000000000002';
const MAC = '.claude-swap-backup/sessions/6-me_example.com';
const LINUX = '.local/share/claude-swap/sessions/2-me_example.com';
const AS6 = ['cswap', 'run', '6', '--share-history', '--'];

/** A home folder with these files; { path: [record, how old (s)] }. */
function home(files) {
  const h = mkdtempSync(join(tmpdir(), 'accounts-'));
  for (const [f, [rec, age]] of Object.entries(files)) {
    const p = join(h, f);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, typeof rec === 'string' ? rec : JSON.stringify(rec));
    const at = Date.now() / 1000 - age;
    utimesSync(p, at, at);
  }
  return h;
}
const entry = (pid, sessionId, age = 0) => [{ pid, sessionId, cwd: '/w/shop api', name: 'shop-api', updatedAt: Date.now() - age * 1000 }, age];
const sh = (h, script, args, env = {}) => execFileSync('/bin/sh', ['-c', script, 'sh', ...args.map(String)], { env: { HOME: h, PATH: process.env.PATH, ...env } }).toString();

for (const [where, dir, account] of [['macOS', MAC, '6'], ['Linux', LINUX, '2']]) {
  test(`Fork: a session under an account's folder (${where}), copied as that account`, () => {
    const h = home({ [`${dir}/sessions/4242.json`]: entry(4242, ID) });
    const found = fork.pick(sh(h, fork.FIND, [4242, '']), null);
    assert.deepEqual(found, { session: ID, cwd: '/w/shop api', name: 'shop-api', account });
    assert.deepEqual(fork.forkArgv({ ...found, flags: ['--model', 'opus'] }),
      ['cswap', 'run', account, '--share-history', '--', '--resume', ID, '--fork-session', '-n', 'shop-api (fork)', '--model', 'opus']);
  });
  test(`Copy link: a session under an account's folder (${where})`, () => {
    const h = home({ [`${dir}/sessions/4242.json`]: entry(4242, ID), [`.claude/projects/-w/${ID}.jsonl`]: ['{}', 0] });
    assert.equal(link.sessionFrom(sh(h, link.SESSION_OF, [4242]), 4242), ID);
    // Nothing said yet: a link would reach nothing.
    assert.equal(link.sessionFrom(sh(home({ [`${dir}/sessions/4242.json`]: entry(4242, ID) }), link.SESSION_OF, [4242]), 4242), null);
  });
}

test("Fork: the machine's own login, as before; $XDG_DATA_HOME where it's set", () => {
  const found = fork.pick(sh(home({ '.claude/sessions/4242.json': entry(4242, ID) }), fork.FIND, [4242, '']), null);
  assert.deepEqual(found, { session: ID, cwd: '/w/shop api', name: 'shop-api' });
  assert.deepEqual(fork.forkArgv(found), ['claude', '--resume', ID, '--fork-session', '-n', 'shop-api (fork)']);
  const h = home({ 'data/claude-swap/sessions/12-me_example.com/sessions/4242.json': entry(4242, ID) });
  assert.equal(fork.pick(sh(h, fork.FIND, [4242, ''], { XDG_DATA_HOME: join(h, 'data') }), null).account, '12');
  assert.equal(fork.pick(sh(h, fork.FIND, [4242, '']), null), null);
});

test('a crashed session\'s entry, left under the same process number, gives way to the running one\'s', () => {
  for (const [stale, live, account] of [['.claude', MAC, '6'], [MAC, '.claude', undefined]]) {
    const h = home({
      [`${stale}/sessions/4242.json`]: entry(4242, OLD, 90000), [`${live}/sessions/4242.json`]: entry(4242, ID),
      [`.claude/projects/-w/${ID}.jsonl`]: ['{}', 0], [`.claude/projects/-w/${OLD}.jsonl`]: ['{}', 0],
    });
    const found = fork.pick(sh(h, fork.FIND, [4242, '']), null);
    assert.deepEqual([found.session, found.account], [ID, account]);
    assert.equal(link.sessionFrom(sh(h, link.SESSION_OF, [4242]), 4242), ID);
  }
});

test('Fork: a background session and one looked up by its id, under an account\'s folder', () => {
  const h = home({
    [`${MAC}/jobs/0a1b2c3d/state.json`]: [JSON.stringify({ sessionId: ID, name: 'nightly', cwd: '/w' }, null, 2), 0],
    '.claude/jobs/0e1f2a3b/state.json': [{ sessionId: OLD, name: 'other', cwd: '/w' }, 0],
    [`${MAC}/sessions/77.json`]: entry(77, ID),
    '.claude/sessions/78.json': entry(78, OLD),
  });
  for (const at of ['0a1b2c3d', ID, 'nightly']) {
    const found = fork.pick(sh(h, fork.FIND, [1, at]), at);
    assert.deepEqual([found.session, found.account], [ID, '6'], at);
  }
  assert.equal(fork.pick(sh(h, fork.FIND, [1, 'other']), 'other').account, undefined);
  const byId = fork.pick(sh(h, fork.FIND, ['', '', ID]), ID);
  assert.deepEqual([byId.session, byId.account], [ID, '6']);
});

test('⌘⇧T: what ⌘W notes of a real process under an account\'s folder, and how it starts again', async () => {
  // A program named claude, under a shell, as the terminal's processes are.
  const bin = mkdtempSync(join(tmpdir(), 'claude-'));
  symlinkSync('/bin/sleep', join(bin, 'claude'));
  const shell = spawn('/bin/sh', ['-c', `"${bin}/claude" 30 & echo $!; wait`], { stdio: ['ignore', 'pipe', 'ignore'], detached: true });
  try {
    const pid = Number(await new Promise((r) => shell.stdout.once('data', (d) => r(String(d).trim()))));
    const note = (h) => reopen.parseCapture(sh(h, reopen.CAPTURE, [shell.pid]));
    let r = note(home({ [`${MAC}/sessions/${pid}.json`]: entry(pid, ID), [`.claude/sessions/${pid}.json`]: entry(pid, OLD, 90000) }));
    assert.deepEqual([r.agent.kind, r.agent.depth, r.agent.session, r.agent.cwd, r.agent.account], ['claude', 1, ID, '/w/shop api', '6']);
    assert.equal(r.agent.args, `${bin}/claude 30`);
    assert.deepEqual(reopen.resumeArgv(r.agent), [...AS6, '--resume', ID]);
    r = note(home({ [`.claude/sessions/${pid}.json`]: entry(pid, ID) }));
    assert.deepEqual([r.agent.session, r.agent.account], [ID, undefined]);
    assert.deepEqual(reopen.resumeArgv(r.agent), ['claude', '--resume', ID]);
    // No entry at all: still a Claude, with no session to go back to.
    r = note(home({}));
    assert.deepEqual([r.agent.kind, r.agent.session, r.agent.account, r.agent.args], ['claude', null, undefined, `${bin}/claude 30`]);
  } finally {
    try { process.kill(-shell.pid); } catch {}
  }
});

test('⌘⇧T: an account\'s session comes back in its shell, or as the terminal\'s own program', () => {
  const agent = { kind: 'claude', depth: 1, args: 'claude -n x --permission-mode plan', session: ID, cwd: '/w', account: '6' };
  const line = `cswap run 6 --share-history -- --resume ${ID} --permission-mode plan`;
  assert.deepEqual(reopen.plan({ cwd: '/w' }, { root: '-zsh', agent }), { argv: ['zsh', '-lic', `${line}; exec zsh -l`], cwd: '/w', note: null });
  assert.equal(reopen.plan({ cwd: '/w' }, { root: 'claude', agent: { ...agent, depth: 0 } }).argv.at(-1), `exec ${line}`);
  assert.deepEqual(reopen.planHcs({ cwd: '/here' }, { machine: 'gpu1', cwd: '/w', agent }, '/Users/me').argv.at(-1),
    `/Users/me/.local/bin/hcs-open gpu1 --cwd /w -- ${line}; exec "$SHELL" -l`);
});

test('⌘⇧T: a copy that ran as an account and ended by itself comes back as that account', () => {
  const forked = fork.forkArgv({ session: OLD, name: 'shop-api', account: '6' });
  assert.equal(reopen.ownAgent(forked), 'claude');
  assert.equal(reopen.ownAgent(['sh', '-c', 'exec "${SHELL:-/bin/sh}" -lic "$0"', `exec cswap run 6 --share-history -- --resume ${ID}`]), 'claude');
  assert.equal(reopen.ownAgent(['cswap', 'list']), null);
  const snap = { terminal: 't9', title: 'shop-api (fork)', cwd: '/w', machine: null, space: {}, tab: {} };
  const ended = (argv, labels) => reopen.exitRecord(snap, { state: 'exited', reason: 'exited', argv, labels, cwd: '/w' }, 0, true)?.info.t9.agent;
  assert.deepEqual(reopen.resumeArgv(ended(forked, { 'note.session': ID })), [...AS6, '--resume', ID]);
  assert.deepEqual(reopen.resumeArgv(ended(['claude', '--resume', OLD], { 'note.session': ID })), ['claude', '--resume', ID]);
  // Started again by ⌘⇧T, and ended again.
  assert.deepEqual(reopen.resumeArgv(ended(['sh', '-c', 'exec "${SHELL:-/bin/sh}" -lic "$0"', `exec cswap run 6 --share-history -- --resume ${ID}`], {})), [...AS6, '--resume', ID]);
});
