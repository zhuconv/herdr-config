// Antigravity (agy) Fork in my-pane: forked headlessly through `agy acp` (`session/fork`) and
// named in annotations/<copy>.pbtxt before any pane opens, so a failed or slow fork never leaves a
// second pane attached to the source conversation id.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const { agyIn, AGY_FORK, agyForked, forkArgv, forkSteps } = await import(pathToFileURL(`${root}/herdr-app/mods/my-pane/fork.js`));

const SRC = '2f875d00-09cf-4547-a444-0254fca10a83';
const ALT = '5a12bc34-1111-4222-8333-944455556666';
const COPY = '941ff16d-2067-4908-80ab-eb98d28cb6f4';

const FAKE_AGY = String.raw`#!/usr/bin/env python3
import json, os, sys
assert sys.argv[1:] == ["acp"], sys.argv
plan = json.load(open(os.environ["FAKE_AGY_PLAN"]))
log = {"cwd": os.getcwd(), "env": {k: os.environ.get(k) for k in ("HC_TERMINAL_ID", "ANTIGRAVITY_CONVERSATION_ID")}, "reqs": []}
for raw in sys.stdin:
    m = json.loads(raw)
    log["reqs"].append(m)
    open(os.environ["FAKE_AGY_LOG"], "w").write(json.dumps(log))
    if m["method"] == "initialize":
        sys.stdout.write("not json banner\n")
        sys.stdout.write(json.dumps({"jsonrpc": "2.0", "method": "session/update", "params": {}}) + "\n")
        caps = {} if plan.get("no_fork_cap") else {"fork": {}}
        sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": m["id"], "result": {"protocolVersion": 1, "agentCapabilities": {"sessionCapabilities": caps}}}) + "\n")
        sys.stdout.flush()
    elif m["method"] == "session/fork":
        if plan.get("error"):
            sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": m["id"], "error": {"code": -32000, "message": plan["error"]}}) + "\n")
            sys.stdout.flush()
            continue
        cid = plan.get("copy", "${COPY}")
        if not plan.get("no_db"):
            db = os.path.expanduser("~/.gemini/antigravity-cli/conversations/%s.db" % cid)
            os.makedirs(os.path.dirname(db), exist_ok=True)
            open(db, "w").write("forked")
        if plan.get("existing_ann"):
            ann = os.path.expanduser("~/.gemini/antigravity-cli/annotations/%s.pbtxt" % cid)
            os.makedirs(os.path.dirname(ann), exist_ok=True)
            open(ann, "w").write(plan["existing_ann"])
        sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": m["id"], "result": {"sessionId": cid}}) + "\n")
        sys.stdout.flush()
`.replace('${COPY}', COPY);

function unescapePbtxt(raw) {
  const m = /title:"((?:\\.|[^"\\])*)"/.exec(raw);
  assert.ok(m, `no pbtxt title in ${raw}`);
  const bytes = [];
  for (let i = 0; i < m[1].length; i++) {
    if (m[1][i] !== '\\') { bytes.push(...Buffer.from(m[1][i], 'utf8')); continue; }
    const c = m[1][++i];
    if (c === '"' || c === '\\') bytes.push(c.charCodeAt(0));
    else if (c === 'n') bytes.push(10);
    else if (c === 'r') bytes.push(13);
    else if (c === 't') bytes.push(9);
    else if (/[0-7]/.test(c)) {
      const oct = c + m[1].slice(i + 1, i + 3).match(/^[0-7]{0,2}/)[0];
      i += oct.length - 1;
      bytes.push(parseInt(oct, 8));
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

test('agyIn reads the resumed conversation id from agy argv and ignores prompt words', () => {
  assert.equal(agyIn(['/Users/me/.local/bin/agy', '--mode', 'auto', '--conversation', SRC]), SRC);
  assert.equal(agyIn(['agy', `--conversation=${SRC}`, '--sandbox']), SRC);
  assert.equal(agyIn(['agy', '--resume', SRC]), SRC);
  assert.equal(agyIn(['agy', '-r', SRC]), SRC);
  assert.equal(agyIn(['agy', '-i', `--conversation ${SRC}`]), null);
  assert.equal(agyIn(['agy', '--prompt-interactive=--conversation=' + SRC]), null);
  assert.equal(agyIn(['claude', '--resume', SRC]), null);
  assert.equal(agyIn(null), null);
});

test('agy copies start directly on the forked id with no post-launch /fork or /rename steps', () => {
  assert.deepEqual(forkArgv({ kind: 'agy', session: COPY, flags: ['--mode', 'auto'] }), ['agy', '--conversation', COPY, '--mode', 'auto']);
  assert.deepEqual(forkSteps('agy', 'Paxos notes'), []);
  assert.deepEqual(forkSteps('agy', null), []);
  assert.equal(agyForked(`--- SYSTEM REBOOT ADVISORY ---\nAGY_FORK\t${COPY}\n`), COPY);
  assert.equal(agyForked('AGY_FORK\tnot-an-id\n'), null);
  assert.equal(agyForked(''), null);
});

test('AGY_FORK forks headlessly via agy acp, writes pbtxt title, supports ssh host, and fails closed', (t) => {
  const box = mkdtempSync(join(tmpdir(), 'agy-fork-mod-'));
  t.after(() => rmSync(box, { recursive: true, force: true }));
  const bin = join(box, 'bin');
  const work = join(box, 'web-app');
  const conv = join(box, '.gemini/antigravity-cli/conversations');
  mkdirSync(bin, { recursive: true });
  mkdirSync(work, { recursive: true });
  mkdirSync(conv, { recursive: true });
  writeFileSync(join(bin, 'agy'), FAKE_AGY, { mode: 0o755 });
  const planFile = join(box, 'plan.json');
  const logFile = join(box, 'log.json');
  const run = (args, plan = {}) => {
    writeFileSync(planFile, JSON.stringify(plan));
    return spawnSync('python3', ['-c', AGY_FORK, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: box,
        PATH: `${bin}:/usr/bin:/bin`,
        FAKE_AGY_PLAN: planFile,
        FAKE_AGY_LOG: logFile,
        HC_TERMINAL_ID: 't99',
        ANTIGRAVITY_CONVERSATION_ID: SRC,
      },
    });
  };

  // No saved database yet: fails closed with NO_SAVED before opening anything.
  let r = run([SRC, '', work, 'Paxos notes (fork)', '']);
  assert.equal(r.status, 2);
  assert.equal(r.stderr.trim(), 'NO_SAVED');

  // Saved source database: forks in target cwd, strips parent terminal/agent env, writes pbtxt title.
  writeFileSync(join(conv, `${SRC}.db`), 'parent');
  const trickyTitle = 'Paxos "中文" \\ notes (fork)';
  r = run([SRC, '', work, trickyTitle, '']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(agyForked(r.stdout), COPY);
  const log = JSON.parse(readFileSync(logFile, 'utf8'));
  assert.equal(log.cwd, realpathSync(work));
  assert.deepEqual(log.env, { HC_TERMINAL_ID: null, ANTIGRAVITY_CONVERSATION_ID: null });
  assert.equal(log.reqs[1].params.sessionId, SRC);
  assert.equal(log.reqs[1].params.cwd, work);
  const annPath = join(box, `.gemini/antigravity-cli/annotations/${COPY}.pbtxt`);
  assert.equal(unescapePbtxt(readFileSync(annPath, 'utf8')), trickyTitle);

  // Preserves other fields if an annotation file already exists.
  r = run([SRC, '', work, 'Updated (fork 2)', ''], { existing_ann: 'title:"Old"  pinned:true\n' });
  assert.equal(r.status, 0, r.stderr);
  const kept = readFileSync(annPath, 'utf8');
  assert.equal(unescapePbtxt(kept), 'Updated (fork 2)');
  assert.match(kept, /pinned:true/);

  // Stale non-agy label in $1 falls back to $2 (from agy's command line).
  writeFileSync(join(conv, `${ALT}.db`), 'resumed');
  r = run(['b4e574d5-6e51-46af-bd96-da19401c4280', ALT, work, '', '']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(readFileSync(logFile, 'utf8')).reqs[1].params.sessionId, ALT);

  // Compute node over ssh: never BatchMode, safely quotes quotes/$HOME/parentheses, survives banner.
  const sshLog = join(box, 'ssh.args');
  writeFileSync(join(bin, 'ssh'), `#!/bin/sh\nfor a; do last=$a; done\nprintf '%s\\n' "$@" > "${sshLog}"\necho "--- CLUSTER ADVISORY ---"\nexec /bin/sh -c "$last"\n`, { mode: 0o755 });
  const sshTitle = "Bob's `run` $(x) $HOME (fork)";
  r = run([SRC, '', work, sshTitle, 'c301-004']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(agyForked(r.stdout), COPY);
  const sshArgs = readFileSync(sshLog, 'utf8').trim().split('\n');
  assert.deepEqual(sshArgs.slice(0, 3), ['-o', 'StrictHostKeyChecking=accept-new', 'c301-004']);
  assert.ok(!sshArgs.join(' ').includes('BatchMode'));
  assert.equal(unescapePbtxt(readFileSync(annPath, 'utf8')), sshTitle);

  // Fail-closed error branches.
  assert.notEqual(run([SRC, '', work, '', '-oProxyCommand=x']).status, 0);
  assert.match(run([SRC, '', work, '', ''], { no_fork_cap: true }).stderr, /agy update/);
  assert.match(run([SRC, '', work, '', ''], { error: 'database locked' }).stderr, /database locked/);
  assert.match(run([SRC, '', work, '', ''], { copy: SRC }).stderr, /separate conversation/);
  rmSync(join(conv, `${COPY}.db`), { force: true });
  assert.match(run([SRC, '', work, '', ''], { no_db: true }).stderr, /separate conversation/);
});
