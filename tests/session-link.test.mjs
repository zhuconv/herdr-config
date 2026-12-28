// A herdr-resume:// link (Copy link on an Overview card) clicked on this Mac: herdr-link hands it to
// the tab bar's mod, which shows the session where it runs, or opens it again in its folder, as the
// account it belongs to (my-tabs link.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve, join, dirname } from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const load = (f) => import(pathToFileURL(`${root}/herdr-app/mods/${f}`));
const { parseLink, WHERE, openLink } = await load('my-tabs/link.js');
const { resumeLink } = await load('agent-deck-overview/resume.js');

const ID = '0a1b2c3d-0000-4000-8000-000000000001';
const other = (n) => `0a1b2c3d-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const LINK = `herdr-resume://local/${ID}`;

test('a link: the machine and the session, and nothing else', () => {
  assert.deepEqual(parseLink(resumeLink(null, ID)), { machine: null, session: ID });
  assert.deepEqual(parseLink(resumeLink('gpu1', ID)), { machine: 'gpu1', session: ID });
  assert.deepEqual(parseLink(` HERDR-RESUME://LOCAL/${ID.toUpperCase()}/ `), { machine: null, session: ID });
  for (const bad of ['', null, `https://local/${ID}`, `herdr-resume://local/${ID}/x`, `herdr-resume://-x/${ID}`, `herdr-resume://a b/${ID}`,
    'herdr-resume://local/not-an-id', `herdr-resume:///${ID}`, `herdr-resume://local/${ID}?argv=rm`, `herdr-resume://local/${ID}\nx`])
    assert.equal(parseLink(bad), null, JSON.stringify(bad));
});

const LOGIN = { accountUuid: 'acc-login', organizationUuid: 'org-1' };
const MOVED = { accountUuid: 'acc-moved', organizationUuid: 'org-1' };
/** A home folder: { path: text or record }, signed in as LOGIN. */
function home(files) {
  const h = mkdtempSync(join(tmpdir(), 'link-'));
  for (const [f, v] of Object.entries({ '.claude.json': { oauthAccount: LOGIN }, ...files })) {
    mkdirSync(dirname(join(h, f)), { recursive: true });
    writeFileSync(join(h, f), typeof v === 'string' ? v : JSON.stringify(v));
  }
  return h;
}
const slug = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, '-');
const line = (o) => JSON.stringify(o) + '\n';
const owned = (o) => line({ type: 'session-owner', ...o, sessionId: ID });
const where = (h, id = ID, env = {}) => JSON.parse(execFileSync('python3', ['-c', WHERE, id], { env: { HOME: h, PATH: process.env.PATH, ...env } }));

test('where a session is: its folder and its account, from its transcript', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'shop api-'));
  const said = line({ type: 'user', cwd: '/elsewhere' }) + line({ type: 'user', cwd });
  const at = `.claude/projects/${slug(cwd)}/${ID}.jsonl`;
  const nothing = { found: false, cwd: null, account: null, pids: [] };
  assert.deepEqual(where(home({})), nothing);
  assert.deepEqual(where(home({ [at]: said + owned(LOGIN) }), other(1)), nothing); // another session's

  // The machine's login's: plain claude.
  assert.deepEqual(where(home({ [at]: said + owned(LOGIN) })), { ...nothing, found: true, cwd });
  assert.equal(where(home({ [at]: said })).account, null); // from before Claude noted the owner
  // One /auth moved: the account whose own config folder it ran in, on the Mac and on Linux.
  const as = { oauthAccount: MOVED };
  assert.equal(where(home({ [at]: said + owned(MOVED), '.claude-swap-backup/sessions/6-me_example.com/.claude.json': as })).account, '6');
  assert.equal(where(home({ [at]: said + owned(MOVED), '.local/share/claude-swap/sessions/12-me_example.com/.claude.json': as })).account, '12');
  const xdg = home({ [at]: said + owned(MOVED), 'data/claude-swap/sessions/2-me_example.com/.claude.json': as });
  assert.equal(where(xdg, ID, { XDG_DATA_HOME: join(xdg, 'data') }).account, '2');
  // The same person in another organization is another account.
  assert.equal(where(home({ [at]: said + owned(MOVED), '.claude-swap-backup/sessions/6-me_example.com/.claude.json': { oauthAccount: { ...MOVED, organizationUuid: 'org-2' } } })).account, null);
  // That account never ran here through cswap: Claude asks what to do with it.
  assert.equal(where(home({ [at]: said + owned(MOVED) })).account, null);
  // The last owner counts, also one a long way (over 1 MiB) before the end.
  const six = { '.claude-swap-backup/sessions/6-me_example.com/.claude.json': as };
  assert.equal(where(home({ ...six, [at]: said + owned(MOVED) + owned(LOGIN) })).account, null);
  assert.equal(where(home({ ...six, [at]: said + owned(LOGIN) + owned(MOVED) + line({ type: 'user', text: 'x'.repeat(3 << 20) }) })).account, '6');
  // A transcript only in the account's own projects/ (run without --share-history).
  assert.deepEqual(where(home({ ...six, [`.claude-swap-backup/sessions/6-me_example.com/projects/${slug(cwd)}/${ID}.jsonl`]: said + owned(MOVED) })), { ...nothing, found: true, cwd, account: '6' });

  // Its folder is gone: the nearest one above it.
  const gone = join(cwd, 'a', 'b');
  assert.equal(where(home({ [`.claude/projects/${slug(gone)}/${ID}.jsonl`]: line({ cwd: gone }) })).cwd, cwd);
  rmSync(cwd, { recursive: true });
});

test('where a session runs now: live processes only, in any account’s folder', () => {
  const entry = (pid) => ({ pid, sessionId: ID });
  const h = home({
    '.claude/sessions/999999.json': entry(999999), // a crash left it
    [`.claude-swap-backup/sessions/6-me_example.com/sessions/${process.pid}.json`]: entry(process.pid),
    '.claude/sessions/1.json': { pid: 1, sessionId: other(2) },
    '.claude/sessions/2.json': '{"pid": 2, "sess', // half-written
  });
  assert.deepEqual(where(h).pids, [process.pid]);
  assert.deepEqual(where(h, other(3)).pids, []);
});

/** The herdr functions openLink uses, over these; did: what it asked for. */
function herdr({ terminals = [], panes = [], spaces = [{ id: 'sp1', machine: null }, { id: 'gpu1/sp2', machine: 'gpu1' }], found = {} } = {}) {
  const did = [];
  return {
    did,
    machines: () => [{ name: null, layout: 'ready' }, { name: 'gpu1', layout: 'ready' }, { name: 'gpu2', layout: 'unavailable' }, { name: 'vista', layout: 'ready' }],
    terminals: () => terminals, panes: () => panes, spaces: () => spaces,
    run: (name, args) => did.push([name, args]),
    peek: (t) => did.push(['peek', t]),
    notify: (n) => did.push(['notify', n.title]),
    exec: async (cmd, args, { on }) => {
      did.push(['looked', on, args[2]]);
      if (found instanceof Error) throw found;
      return { code: 0, stdout: JSON.stringify({ found: true, cwd: '/w/shop', account: null, pids: [], ...found }) };
    },
  };
}
const claude = (address, session, more = {}) => ({ address, state: 'live', program: { agent: true }, labels: { 'note.session': session }, ...more });

test('a session that runs is shown, not opened a second time', async () => {
  let h = herdr({ terminals: [claude('t1', other(4)), claude('t2', ID)], panes: [{ pane: 'p1', terminal: 't1' }, { pane: 'p2', terminal: 't2' }] });
  await openLink(h, LINK);
  assert.deepEqual(h.did, [['pane.focus', { pane: 'p2' }]]);

  // On another machine, in a pane hcs attached there from here.
  h = herdr({ terminals: [{ address: 't9', state: 'live', foreground: { argv: ['hc', 'attach', 'gpu1/t5'] } }, claude('gpu1/t5', ID)], panes: [{ pane: 'p9', terminal: 't9' }] });
  await openLink(h, `herdr-resume://gpu1/${ID}`);
  assert.deepEqual(h.did, [['pane.focus', { pane: 'p9' }]]);

  // With no pane (a worker, a tab closed a moment ago): a look at it.
  h = herdr({ terminals: [claude('t2', ID)] });
  await openLink(h, LINK);
  assert.deepEqual(h.did, [['peek', 't2']]);

  // No label from its hook: by its process.
  h = herdr({ terminals: [{ address: 'gpu1/t3', state: 'live', foreground: { pid: 42 } }, { address: 't3', state: 'live', foreground: { pid: 42 } }], panes: [{ pane: 'p3', terminal: 't3' }], found: { pids: [42] } });
  await openLink(h, LINK);
  assert.deepEqual(h.did, [['looked', null, ID], ['pane.focus', { pane: 'p3' }]]);
  // In another terminal app: said, and left there.
  h = herdr({ found: { pids: [42] } });
  await openLink(h, LINK);
  assert.deepEqual(h.did.at(-1), ['notify', 'Session 0a1b2c3d… is running outside Herdr']);
  // The label of a session that ended, and the same session's name on another machine, don't count.
  h = herdr({ terminals: [claude('t2', other(5), { state: 'finished' }), claude('gpu1/t4', other(5))] });
  await openLink(h, `herdr-resume://local/${other(5)}`);
  assert.equal(h.did.at(-1)[0], 'tab.new');
});

test('a session that ended opens again in its folder, as its account', async () => {
  let h = herdr();
  const link = `herdr-resume://local/${other(6)}`;
  assert.equal(await openLink(h, link, 100000), 'opened on this Mac');
  assert.deepEqual(h.did, [['looked', null, other(6)], ['tab.new', { space: 'sp1', folder: '/w/shop', argv: ['claude', '--resume', other(6)] }]]);
  // Clicked twice: it is still starting. Later, it has ended again.
  assert.equal(await openLink(h, link, 110000), 'still opening');
  assert.equal(h.did.length, 2);
  assert.equal(await openLink(h, link, 120000), 'opened on this Mac');

  h = herdr({ found: { account: '6' } });
  assert.equal(await openLink(h, `herdr-resume://gpu1/${other(7)}`), 'opened on gpu1 as account 6');
  assert.deepEqual(h.did, [['looked', 'gpu1', other(7)], ['tab.new', { space: 'gpu1/sp2', folder: '/w/shop', argv: ['cswap', 'run', '6', '--share-history', '--', '--resume', other(7)] }]]);
  // No space on its machine yet.
  h = herdr({ spaces: [] });
  await openLink(h, `herdr-resume://gpu1/${other(8)}`);
  assert.deepEqual(h.did.at(-1), ['space.new', { machine: 'gpu1', folder: '/w/shop', argv: ['claude', '--resume', other(8)] }]);
  h = herdr({ spaces: [] });
  await openLink(h, `herdr-resume://local/${other(9)}`);
  assert.equal(h.did.at(-1)[1].machine, '');
});

test('a link that reaches nothing says why, and starts nothing', async () => {
  const said = async (link, more) => {
    const h = herdr(more);
    await openLink(h, link);
    assert.ok(h.did.every(([what]) => ['looked', 'notify'].includes(what)), JSON.stringify(h.did));
    return h.did.at(-1)[1];
  };
  assert.equal(await said('herdr-resume://local/x'), 'Not a link to a session');
  assert.equal(await said(`herdr-resume://gone/${other(10)}`), "gone isn't one of Herdr's machines here");
  assert.equal(await said(`herdr-resume://gpu2/${other(10)}`), "gpu2 isn't connected");
  assert.equal(await said(`herdr-resume://vista/${other(10)}`), "Claude doesn't run on vista");
  assert.equal(await said(`herdr-resume://local/${other(10)}`, { found: { found: false } }), "Session 0a1b2c3d… isn't on this Mac");
  assert.equal(await said(`herdr-resume://local/${other(10)}`, { found: new Error('timed out') }), "Couldn't look for the link's session");
});

test('herdr-link: Herdr in front, then the link to the mod; anything else is refused', { skip: process.platform !== 'darwin' && 'a Mac program' }, () => {
  const h = mkdtempSync(join(tmpdir(), 'herdr-link-')), log = join(h, 'asked');
  mkdirSync(join(h, '.local/bin'), { recursive: true });
  // It isn't ready at once, as when Herdr has just started.
  const app = (s) => { writeFileSync(join(h, '.local/bin/herdr-app'), `#!/bin/sh\n${s}\n`); chmodSync(join(h, '.local/bin/herdr-app'), 0o755); };
  app(`echo "$@" >> '${log}'; [ $(wc -l < '${log}') -ge 3 ]`);
  const script = join(h, 'herdr-link');
  writeFileSync(script, readFileSync(`${root}/herdr-app/links/herdr-link`, 'utf8').replace('/usr/bin/open -b dev.herdr.app', `echo open >> '${log}'`));
  const run = (link) => spawnSync('/bin/bash', [script, link], { env: { HOME: h, PATH: process.env.PATH } });
  assert.equal(run(LINK).status, 0);
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), ['open', `do my-tabs.link ${LINK}`, `do my-tabs.link ${LINK}`]);
  rmSync(log);
  for (const bad of ['', `https://x/${ID}`, `herdr-resume://local/${ID}; rm x`, `herdr-resume://local/${ID} x`]) assert.equal(run(bad).status, 2, bad);
  assert.equal(existsSync(log), false);
});
