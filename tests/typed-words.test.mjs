// What a person typed in an agent's box, told from the words the agent shows there itself: Claude's
// suggestion, a hint a narrow pane cuts short (typed.js, one copy in my-tabs and one in my-pane). A
// tab renamed while Claude suggests something names its session at once, and a real draft is waited
// for (my-tabs rename.js); a Fork's copy is ready with such a hint in its box (my-pane fork.js).
// The boxes are as Claude Code 2.1.358, agy 1.6.4 and Codex 0.180 drew them (2026-12-28).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const mod = (path) => import(pathToFileURL(`${root}/herdr-app/mods/${path}`));
const { typedOnly, PAINT } = await mod('my-tabs/typed.js');
const { boxEmpty, Namer } = await mod('my-tabs/rename.js');
const { forks, boxReady } = await mod('my-pane/fork.js');
const KIND = { 'claude-code': 'claude', antigravity: 'agy', codex: 'codex' }; // my-pane's names for them

const E = '\x1b';
const faint = (s) => `${E}[0m${E}[2m${s}${E}[0m`;
const rule = (name = '') => `${E}[0m${E}[38;5;7m${'─'.repeat(30)}${name && ` ${name} ─`}${E}[0m`;
/** A full-screen program's paint: the main screen it hides, with an old box in it, then its own. */
const paint = (...rows) => [`\x18${E}[!p${E}[H${E}[2J$ claude`, rule(), '❯ an old draft', rule(), `${E}[?1049h${E}[!p${E}[H${rows[0]}`, ...rows.slice(1)].join('\r\n');
const claude = (...box) => paint(`${E}[1mDone.${E}[0m`, '', rule('api-fix'), ...box, rule(), `  ${faint('Opus 5.6 │ ')}web-app`);
const agy = (...box) => paint('  hello there.', '', `${E}[0m${E}[38;5;8m${'─'.repeat(42)}${E}[0m`, ...box, `${E}[0m${E}[38;5;8m${'─'.repeat(42)}${E}[0m`, `Gemini Carbon ${faint('│')} web-app`);
const agyStrip = (...box) => paint('  hello there.', '', `${E}[0m${E}[38;5;8m${'─'.repeat(42)}${E}[0m`, ...box, `${E}[0m${E}[38;5;8m${'─'.repeat(42)}${E}[0m`, `  ● ${faint('[03:33:45]')} sleep 60 ${faint('running')}`, `${E}[0m${E}[38;5;8m${'─'.repeat(42)}${E}[0m`, `Gemini Carbon ${faint('│')} web-app`);
const agyList = (...under) => paint('  hello there.', '', `${E}[0m${E}[38;5;8m${'─'.repeat(42)}${E}[0m`, agyBox(''), `${E}[0m${E}[38;5;8m${'─'.repeat(42)}${E}[0m`, ...under);
const agyBox = (s) => `${E}[0m${E}[38;5;12m> ${E}[0m${s}`;
const gray = (s) => `${E}[38;5;8m${s}${E}[0m`;
const ON = `${E}[38;2;248;248;242m${E}[48;2;65;67;78m`; // Codex's box is a band of its own colour
const codex = (words, own) => paint('• Done.', '', `${E}[0m${E}[1m${ON}›${E}[0m${ON} ${E}[0m${own ? `${E}[2m` : ''}${ON}${words}${E}[0m${ON} ${E}[0m`, `${ON}${' '.repeat(19)}${E}[0m`, `  GPT-6.3 Astra ${faint('· Context 0% used')}`);

/** hc's text of a paint: no styles, and only the screen that shows. */
const plain = (p) => p.slice(p.lastIndexOf(`${E}[?1049h`)).replace(/\x1b(?:\[[0-?]*[ -/]*[@-~])/g, '').replace(/[\0-\x09\x0b-\x1f]/g, '');

const CASES = [
  // [what the box shows, its agent, the paint, nothing typed?, told by hc's text alone?]
  ["Claude's suggestion", 'claude-code', claude(`❯\xa0${faint('make the beta edit')}`), true, false],
  ['a suggestion with a mark and a quote in it', 'claude-code', claude(`❯\xa0${faint('run a > b, then “› c”')}`), true, false],
  ['a suggestion over two rows', 'claude-code', claude(`❯\xa0${faint('yes, run the whole')}`, `  ${faint('suite again')}`), true, false],
  ["Claude's example", 'claude-code', claude(`❯\xa0${faint('Try "how do I log an error?"')}`), true, true],
  ['nothing', 'claude-code', claude('❯\xa0'), true, true],
  ['a mark faint itself', 'claude-code', claude(`${faint('❯\xa0')}${faint('yes')}`), true, false],
  ['typed words', 'claude-code', claude('❯\xa0make the beta edit'), false, false],
  ['typed words on two rows', 'claude-code', claude('❯\xa0half a thought', '  and more'), false, false],
  ['typed words, then faint ones', 'claude-code', claude(`❯\xa0/ren ${faint('[name]')}`), false, false],
  ["dark gray, which is only agy's way", 'claude-code', claude(`❯\xa0${gray('make the beta edit')}`), false, false],
  ['borders drawn faint', 'claude-code', paint('Done.', faint('─'.repeat(30)), `❯\xa0${faint('yes')}`, faint('─'.repeat(30)), '  web-app'), true, false],
  ["agy's mode, cut short", 'antigravity', agy(agyBox(gray('Auto mode: edits & safe commands aut...'))), true, false],
  ["agy's mode, whole", 'antigravity', agy(agyBox(gray('Plan mode: research & plan only (shift+tab to cycle)'))), true, true],
  ["agy's background strip under an empty box", 'antigravity', agyStrip(agyBox(gray('Auto mode: edits & safe commands aut...'))), true, false],
  ["agy's background strip under a draft", 'antigravity', agyStrip(agyBox('half a thought')), false, false],
  ["agy's rewind list under the box", 'antigravity', agyList('  Rewind Conversation', faint('Keyboard: ↑↓ Navigate · Enter Select')), false, false],
  ["agy's model list under the box", 'antigravity', agyList('  Select Model', faint('Keyboard: ↑↓ Navigate · Esc Cancel')), false, false],
  ['typed in agy', 'antigravity', agy(agyBox('Auto mode: edits')), false, false],
  ['typed in agy, two rows', 'antigravity', agy(agyBox(''), '  second line'), false, false],
  ["Codex's hint, cut short", 'codex', codex('Ask Codex to do', true), true, false],
  ["Codex's hint, whole", 'codex', codex('Ask a follow-up question', true), true, true],
  ['typed in Codex', 'codex', codex('Ask Codex to do', false), false, false],
];

for (const [what, app, p, nothing, byText] of CASES) {
  test(`${app}: ${what}: ${nothing ? 'nothing typed' : 'a draft'}`, () => {
    assert.equal(boxEmpty(typedOnly(p), app), nothing);
    assert.equal(boxReady(KIND[app], typedOnly(p)), nothing, 'my-pane reads it the same');
    assert.equal(boxEmpty(plain(p), app), byText, "what hc's text alone says");
  });
}

test('no box, no paint: never taken for an empty box', () => {
  for (const p of ['', null, undefined, paint('Do you trust this folder?', '❯ 1. Yes', '  2. No'), `${E}[?1049h$ ls`]) {
    for (const app of ['claude-code', 'antigravity', 'codex']) assert.equal(boxEmpty(typedOnly(p), app), false, JSON.stringify(p)?.slice(-40));
  }
  // The empty box is on the screen this one hides.
  assert.equal(boxEmpty(typedOnly(paint('Do you trust this folder?').replace('an old draft', '')), 'claude-code'), false);
  // Codex's mark drawn faint: its box isn't taking words.
  assert.equal(boxEmpty(typedOnly(paint('Done.', '', faint('› Ask Codex to do'))), 'codex'), false);
  // A dialog's rows, marked as a box is.
  assert.equal(boxEmpty(typedOnly(paint('Allow it?', `${E}[1m› 1. Yes, proceed${E}[0m`, faint('  2. No'))), 'codex'), false);
});

test('a style ends where its codes say', () => {
  const box = (s) => typedOnly(claude(`❯\xa0${s}`)).split('\n').find((l) => l.startsWith('❯')).slice(1).trim();
  assert.equal(box(`${E}[2mown${E}[22mtyped`), 'typed');
  assert.equal(box(`${E}[2;31mown${E}[mtyped`), 'typed');
  const agys = (s) => typedOnly(agy(agyBox(s))).split('\n').find((l) => l.startsWith('>')).slice(1).trim();
  assert.equal(agys(`${E}[38;5;8mown${E}[0mtyped`), 'typed');
  assert.equal(agys(`${E}[90mown${E}[39mtyped`), 'typed');
  assert.equal(agys(`${E}[38;5;8mown${E}[38;5;12mtyped`), 'typed');
  assert.equal(box(`${E}[38;5;2mtyped`), 'typed', "a colour's own 2 is no faint");
  assert.equal(box(`${E}[48;2;2;2;2mtyped`), 'typed');
  assert.equal(box(`${E}[4:3mtyped`), 'typed');
  assert.equal(box(`${E}[>4;2m${E}[?25ltyped`), 'typed', 'a mode is no style');
  assert.equal(box(`${E}]8;;https://example.com/2m${E}\\typed${E}]8;;${E}\\`), 'typed', "a link's address isn't shown");
});

test('both mods carry the same file', () => {
  const [a, b] = ['my-tabs', 'my-pane'].map((m) => readFileSync(`${root}/herdr-app/mods/${m}/typed.js`, 'utf8'));
  assert.equal(a, b);
});

test("my-pane's Fork sees agy's answer to /fork in a pane too narrow for it", () => {
  const said = ['> /fork', '  ⎿  Forked', 'conversation.', '     To go back,', 'use:', '>'].join('\n');
  assert.equal(forks(said), 1);
  assert.equal(forks(said.replace('Forked\nconversation', 'Forked conversation')), 1);
  assert.equal(forks(`${said}\n${said}`), 2);
  assert.equal(forks('> why is it called Forked\n  conversations differ'), 0);
  assert.equal(forks(null), 0);
});

// ---- PAINT, against an hc whose `connect` speaks framed mode: what it was asked goes to a file.
const HC = String.raw`#!/usr/bin/env python3
import json, os, struct, sys, time
d = os.path.dirname(os.path.abspath(__file__))
plan = json.load(open(d + "/plan.json"))
def note(x):
    with open(d + "/asked", "a") as f: f.write(json.dumps(x) + "\n")
def send(b):
    n = plan.get("cut") or len(b)
    for i in range(0, len(b), n): sys.stdout.buffer.write(b[i:i + n]); sys.stdout.buffer.flush()
def frame(c, k, b): send(struct.pack("<IBI", c, k, len(b)) + b)
def read():
    h = sys.stdin.buffer.read(9)
    if len(h) < 9: sys.exit()
    c, k, n = struct.unpack("<IBI", h)
    return c, k, sys.stdin.buffer.read(n)
hello = json.loads(sys.stdin.buffer.readline())
note({"argv": sys.argv[1:], "hello": hello["params"]})
send(json.dumps({"jsonrpc": "2.0", "id": hello["id"], **plan.get("hello", {"result": {"framed": True}})}).encode() + b"\n")
c, k, b = read()
m = json.loads(b)
note({"method": m["method"], "params": m["params"]})
if plan.get("silent"): time.sleep(60)
frame(0, 0, json.dumps({"jsonrpc": "2.0", "id": m["id"], **plan["reply"]}).encode())
for c, k, s in plan.get("frames", []):
    frame(c, k, s.encode())
    if (c, k) == (5, 0): note({"credit": [struct.unpack("<I", b)[0] if k == 1 else k for _, k, b in [read()]][0], "sent": len(s.encode())})
if not plan.get("hangup"): read()
`;
async function painted(t, plan, wait) {
  const dir = mkdtempSync(join(tmpdir(), 'paint-'));
  t.after(() => rmSync(dir, { recursive: true }));
  writeFileSync(join(dir, 'hc'), HC, { mode: 0o755 });
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan));
  const src = wait ? PAINT.replace('signal.alarm(8)', `signal.alarm(${wait})`) : PAINT;
  const from = Date.now();
  const r = await new Promise((done) => execFile('python3', ['-I', '-c', src, 'gpu1/t7'], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, timeout: 9000 },
    (err, stdout, stderr) => done({ code: err ? err.code : 0, stdout, stderr })));
  const asked = () => readFileSync(join(dir, 'asked'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  return { ...r, ms: Date.now() - from, asked: plan.silent ? null : asked() };
}
const attached = { result: { channel: 5 } };

test('the paint is the attach stream up to its end, only watched, however its bytes arrive', async (t) => {
  const p = claude(`❯\xa0${faint('下一步：“run it”')}`);
  for (const cut of [0, 7]) {
    const r = await painted(t, { cut, reply: attached, frames: [[5, 0, p.slice(0, 200)], [9, 0, 'another stream'], [5, 0, `${p.slice(200)}${E}[?9001l`], [5, 1, 'x'], [5, 0, 'live bytes']] });
    assert.equal(r.stdout, p);
    assert.equal(r.code, 0);
    assert.deepEqual(r.asked.slice(0, 2), [
      { argv: ['connect'], hello: { framed: true } },
      { method: 'terminal.attach', params: { terminal: 'gpu1/t7', observe: true, cols: 80, rows: 24 } },
    ]);
    // All it ever sends after that is credit for the bytes it took.
    for (const x of r.asked.slice(2)) assert.equal(x.credit, x.sent);
  }
});

test('a paint that cannot be had says why, and never hangs', async (t) => {
  const refused = (m) => ({ error: { code: -32000, message: m } });
  const all = await Promise.all([
    painted(t, { reply: refused('no terminal "t7"') }),
    painted(t, { hello: refused('too old'), reply: attached }),
    painted(t, { reply: attached, frames: [[5, 0, 'half'], [5, 2, '{"reason":"exited"}']] }),
    painted(t, { reply: attached, frames: [[5, 0, 'half']], hangup: true }),
    painted(t, { silent: true, reply: attached }, 2),
  ].map((p) => p.catch((e) => e)));
  for (const [i, why] of [/no terminal "t7"/, /too old/, /has ended/, /hung up/, /no paint in time/].entries()) {
    assert.equal(all[i].stdout, '', String(why));
    assert.equal(all[i].code, 1);
    assert.match(all[i].stderr, why);
  }
  assert.ok(all[4].ms < 5000, `it took its hc with it: ${all[4].ms} ms`);
});

// ---- A tab a person renames.
function fake({ app = 'claude-code', box, look, refuse }) {
  const s = { named: true, name: 'billing', title: '✳ old', sent: [], notes: [], looks: 0, ticks: 0 };
  const h = {
    spaces: () => [{ id: 'sp1', tabs: [{ id: 'tb1', name: s.name, named: s.named }] }],
    panes: () => [{ pane: 'p1', tab: 'tb1', terminal: 'gpu1/t5', app, status: 'idle', title: s.title }],
    run: (cmd, a) => { if (cmd === 'tab.rename') Object.assign(s, a.name ? { name: a.name, named: true } : { name: '1', named: false }); },
    hc: async () => ({ code: 0, stdout: JSON.stringify({ text: plain(box()) }) }),
    exec: async (cmd, args) => {
      if (cmd === 'python3') { s.looks++; assert.deepEqual(args, ['-I', '-c', PAINT, 'gpu1/t5']); return look ? look(s) : { code: 0, stdout: box() }; }
      const no = refuse?.(args[5]);
      if (no) return { code: 10, stdout: '', stderr: `{"error":{"hint":"nothing was typed","kind":"status_mismatch","message":"${no}"}}\n` };
      s.sent.push(args[4]);
      s.title = app === 'codex' ? 'billing | web-app' : 'billing';
      return { code: 0, stdout: '{"started":false}' };
    },
    notify: (n) => s.notes.push(`${n.title}: ${n.body}`),
  };
  const cx = { sleep: async () => { s.ticks++; s.onTick?.(s.ticks); } };
  return { s, go: () => new Namer(h, { wait: 60, poll: 1, settle: 50 }).rename(cx, 'tb1', 'billing', 'gpu1/t5') };
}

for (const [app, box] of [
  ['claude-code', claude(`❯\xa0${faint('make the beta edit')}`)],
  ['antigravity', agy(agyBox(gray('Auto mode: edits & safe commands aut...')))],
  ['codex', codex('Ask Codex to do', true)],
]) {
  test(`${app}: renamed at once while its box shows words of its own`, async () => {
    const { s, go } = fake({ app, box: () => box });
    await go();
    assert.deepEqual(s.sent, ['/rename billing']);
    assert.deepEqual(s.notes, []);
    assert.equal(s.named, false, "the tab follows its session's name");
    assert.equal(s.ticks, 0, 'no wait');
    assert.equal(s.looks, 1);
  });
}

test('an agent that finished while nobody looked gets its name too; one that started a turn is waited for', async () => {
  // hc's own words (0.1.23), on stderr; the line without the guard ("idle") goes through.
  let status = 'done';
  const { s, go } = fake({ box: () => claude('❯\xa0'), refuse: (guard) => guard && `t5 is ${status}, not idle` });
  await go();
  assert.deepEqual([s.sent, s.notes, s.ticks], [['/rename billing'], [], 0]);
  status = 'working';
  const busy = fake({ box: () => claude('❯\xa0'), refuse: (guard) => (guard && status !== 'idle' ? `t5 is ${status}, not idle` : null) });
  busy.s.onTick = (n) => { assert.deepEqual(busy.s.sent, []); if (n === 3) status = 'idle'; };
  await busy.go();
  assert.deepEqual(busy.s.sent, ['/rename billing']);
  assert.match(busy.s.notes[0], /it's busy/);
});

test('an empty box, or a hint known by its words, needs no second look', async () => {
  for (const words of ['', faint('Try "fix the build"')]) {
    const { s, go } = fake({ box: () => claude(`❯\xa0${words}`) });
    await go();
    assert.deepEqual([s.sent, s.looks], [['/rename billing'], 0]);
  }
});

test('a draft is never typed into; once it is gone, and only a suggestion shows, the name goes in', async () => {
  let words = 'half a thought';
  const { s, go } = fake({ box: () => claude(`❯\xa0${words}`) });
  s.onTick = (n) => {
    assert.deepEqual(s.sent, [], 'nothing typed while the draft is there');
    if (n === 4) words = faint('make the beta edit');
  };
  await go();
  assert.deepEqual(s.sent, ['/rename billing']);
  assert.equal(s.notes.length, 1);
  assert.match(s.notes[0], /its box holds a draft/);
});

test("when the paint can't be had, words in the box count as typed", async () => {
  for (const look of [async () => ({ code: 1, stdout: '', stderr: 'hc: it hung up' }), async () => { throw new Error('no python3'); }, async () => ({ code: 0, stdout: '' })]) {
    const { s, go } = fake({ box: () => claude(`❯\xa0${faint('make the beta edit')}`), look });
    await go();
    assert.deepEqual(s.sent, []);
    assert.match(s.notes[0], /its box holds a draft/);
    assert.match(s.notes.at(-1), /Only the tab is called “billing”/);
    assert.equal(s.name, 'billing');
  }
});

test('renamed again while the box is looked at: the first name is dropped', async () => {
  const { s, go } = fake({ box: () => claude(`❯\xa0${faint('yes')}`), look: async (s) => { s.name = 'other'; return { code: 0, stdout: claude(`❯\xa0${faint('yes')}`) }; } });
  await go();
  assert.deepEqual([s.sent, s.notes, s.name], [[], [], 'other']);
});

test('Pi and omp: words in the box are a draft without a second look', async () => {
  const rows = { pi: ['─'.repeat(30), faint('fix it'), '─'.repeat(30), '~/web-app'], omp: [' GPT-6 ──5%──', `╰─ ${faint('fix it')}`] };
  for (const app of ['pi', 'omp']) {
    const { s, go } = fake({ app, box: () => paint(...rows[app]) });
    await go();
    assert.deepEqual([s.sent, s.looks], [[], 0]);
  }
});
