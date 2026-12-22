// Pi (pi coding agent) and omp (oh-my-pi) in Herdr's mods: a tab rename types their rename into an
// empty box and knows when it took (my-tabs rename.js), ⌘⇧T starts the session again (my-tabs
// reopen.js), and the pane's Fork copies it (my-pane fork.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const rename = await import(pathToFileURL(`${root}/herdr-app/mods/my-tabs/rename.js`));
const reopen = await import(pathToFileURL(`${root}/herdr-app/mods/my-tabs/reopen.js`));
const fork = await import(pathToFileURL(`${root}/herdr-app/mods/my-pane/fork.js`));

const ID = '019e1f2a-7b3c-7d4e-8f50-1a2b3c4d5e6f';
const ID2 = '019e2b3c-8c4d-7e5f-9061-2b3c4d5e6f70';

// Pi's box sits between two bare rules, its footer below; omp's band composer ends the screen with
// `╰─ <draft>`, or, empty, a hint at its right end.
const piScreen = (box) => [
  ' Session name set: parser-cleanup',
  '─'.repeat(60),
  box,
  '─'.repeat(60),
  '~/web-app (main) • parser-cleanup',
  '$0.000 (sub) 0.0%/272k (auto)                     gpt-5 • high',
].join('\n');
const ompScreen = (row) => [
  '        Tip: Use /tan to fork the current conversation into a background agent',
  ' GPT-6 ~/web-app ──────5%─────────────272K─',
  row,
].join('\n');
const ompEmpty = '╰─' + ' '.repeat(50) + '\u{F0636} \u{F0312} to change thinking effort';

for (const [name, empty] of [['rename.js', (s, app) => rename.boxEmpty(s, app)], ['fork.js', (s, app) => fork.boxReady(app, s)]]) {
  test(`${name}: Pi's and omp's box is empty only when nothing is typed in it`, () => {
    assert.equal(empty(piScreen(''), 'pi'), true);
    assert.equal(empty(piScreen('   '), 'pi'), true);
    assert.equal(empty(piScreen('fix the parser'), 'pi'), false);
    assert.equal(empty('no box on this screen', 'pi'), false);
    assert.equal(empty(ompScreen(ompEmpty), 'omp'), true);
    assert.equal(empty(ompScreen('╰─' + ' '.repeat(40) + 'ctrl+o to see 2 running agents'), 'omp'), true);
    assert.equal(empty(ompScreen('╰─ fix the parser'), 'omp'), false);
    // A draft that reads like the hint is still a draft.
    assert.equal(empty(ompScreen('╰─ please explain how to change thinking effort'), 'omp'), false);
  });
}

test("rename.js: Pi takes /name, omp /rename; a title shows the name once it took", () => {
  assert.equal(rename.renameLine('pi', 'parser-cleanup'), '/name parser-cleanup');
  assert.equal(rename.renameLine('omp', 'parser-cleanup'), '/rename parser-cleanup');
  assert.equal(rename.renameLine('claude', 'parser-cleanup'), '/rename parser-cleanup');
  assert.equal(rename.titled('π - parser-cleanup - web-app', 'parser-cleanup', 'pi'), true);
  // Pi's title without a name shows the folder: not a name.
  assert.equal(rename.titled('π - web-app', 'web-app', 'pi'), false);
  // omp cards the name (an icon and a code) and shows its state first.
  assert.equal(rename.titled('π > \u{F0209} PARSE: parser-cleanup', 'parser-cleanup', 'omp'), true);
  assert.equal(rename.titled('π ⠋ \u{F0209} PARSE: parser-cleanup', 'parser-cleanup', 'omp'), true);
  assert.equal(rename.titled('π > web-app', 'parser-cleanup', 'omp'), false);
});

test('reopen.js: ⌘⇧T resumes Pi and omp by the session their extension named, else their command line', () => {
  let r = reopen.parseCapture('ROOT\tpi\nPI\t0\t21757\t-\tpi\n', ID);
  assert.equal(r.agent.kind, 'pi');
  assert.equal(r.agent.session, ID);
  assert.deepEqual(reopen.resumeArgv(r.agent), ['pi', '--session', ID]);
  r = reopen.parseCapture(`ROOT\tpi\nPI\t0\t21757\t-\tpi --session ${ID} -t read,grep --model x\n`);
  assert.equal(r.agent.session, ID);
  assert.deepEqual(reopen.resumeArgv(r.agent), ['pi', '--session', ID, '-t', 'read,grep']);
  // omp's own resume record names the session's file.
  const file = `/home/me/.omp/agent/sessions/-web-app/2026-12-22T04-18-39-994Z_${ID2}.jsonl`;
  r = reopen.parseCapture(`ROOT\t/home/me/.bun/bin/omp\nOMP\t0\t23702\t-\t/home/me/.bun/bin/omp --restore ${file} --approval-mode write\n`);
  assert.equal(r.agent.kind, 'omp');
  assert.equal(r.agent.session, ID2);
  assert.deepEqual(reopen.resumeArgv(r.agent), ['omp', '--resume', ID2, '--approval-mode', 'write']);
  assert.equal(reopen.ownAgent(['/opt/homebrew/bin/pi']), 'pi');
  assert.equal(reopen.ownAgent(['zsh', '-lic', '"$@"; exec "$0" -li', 'zsh', 'omp']), 'omp');
  assert.equal(reopen.ownAgent(['pip', 'install', 'x']), null);
});

test('fork.js: Pi and omp fork with --fork, then name the copy', () => {
  assert.equal(fork.agentOf({ app: 'pi' }), 'pi');
  assert.equal(fork.agentOf({ app: 'omp' }), 'omp');
  assert.equal(fork.agentOf({ program: { key: 'omp' } }), 'omp');
  assert.equal(fork.agentOf({ app: 'pip' }), null);
  assert.deepEqual(fork.forkArgv({ kind: 'pi', session: ID, flags: ['-t', 'read'] }), ['pi', '--fork', ID, '-t', 'read']);
  assert.deepEqual(fork.forkArgv({ kind: 'omp', session: ID2, flags: [] }), ['omp', '--fork', ID2]);
  assert.deepEqual(fork.keptFlags('omp', ['/home/me/.bun/bin/omp', '--approval-mode', 'yolo', '--model', 'x']), ['--approval-mode', 'yolo']);
  assert.deepEqual(fork.forkSteps('pi', 'parser-cleanup').map((s) => s.line), ['/name parser-cleanup (fork)']);
  assert.deepEqual(fork.forkSteps('omp', 'parser-cleanup (fork)').map((s) => s.line), ['/rename parser-cleanup (fork 2)']);
});

test("fork.js SAVED: a Pi or omp session the machine keeps, with its folder", () => {
  const home = mkdtempSync(join(tmpdir(), 'pi-omp-'));
  const pi = join(home, '.pi/agent/sessions/--home-me-web-app--');
  const omp = join(home, '.omp/agent/sessions/-web-app');
  mkdirSync(pi, { recursive: true });
  mkdirSync(omp, { recursive: true });
  writeFileSync(join(pi, `2026-11-15T07-11-42-289Z_${ID}.jsonl`),
    JSON.stringify({ type: 'session', version: 3, id: ID, timestamp: '2026-11-15T07:11:42.289Z', cwd: '/home/me/web-app' }) + '\n');
  writeFileSync(join(omp, `2026-12-22T04-18-39-994Z_${ID2}.jsonl`),
    JSON.stringify({ type: 'title', v: 1, title: 'parser-cleanup', source: 'user' }) + '\n'
    + JSON.stringify({ type: 'session', version: 3, id: ID2, timestamp: '2026-12-22T04:18:39.994Z', cwd: '/home/me/web-app' }) + '\n');
  const env = { ...process.env, HOME: home };
  delete env.PI_CODING_AGENT_DIR;
  const saved = (kind, id) => execFileSync('python3', ['-c', fork.SAVED, kind, id, ''], { env, encoding: 'utf8' });
  assert.equal(saved('pi', ID), `${ID}\t/home/me/web-app\n`);
  assert.equal(saved('omp', ID2), `${ID2}\t/home/me/web-app\n`);
  assert.equal(saved('omp', ID), '');
  assert.equal(saved('pi', '-'), '');
});
