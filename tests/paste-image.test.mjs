// ⌘V and ⌃V in an hcs pane (my-tabs paste.js): this Mac's clipboard image goes to the machine the
// pane shows (hc put) and its path is pasted through the clipboard, which comes back after; any
// other pane keeps Herdr's terminal.paste and terminal.paste_image. pasteboard.jxa runs for real
// on a pasteboard of its own (HERDR_PASTEBOARD), never the clipboard.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const mod = `${root}/herdr-app/mods/my-tabs`;
const { pasteTarget, paste, pasteImage, borrower } = await import(pathToFileURL(`${mod}/paste.js`));

// Herdr's terminals(): the Mac's t5 runs `hc attach gpu1/t44` (an hcs pane), t6 is a shell here,
// t7 attaches t6 (a terminal on this Mac), gpu1/t9 is a pane opened on gpu1.
const all = () => [
  { address: 't5', state: 'live', foreground: { argv: ['hc', 'attach', 'gpu1/t44'] } },
  { address: 'gpu1/t44', parent: 't5', state: 'live', labels: { hcs: '1' }, foreground: { argv: ['claude'], cwd: '/home/me/shop-api' } },
  { address: 't6', state: 'live', foreground: { argv: ['zsh'] } },
  { address: 't7', state: 'live', foreground: { argv: ['/Users/me/.local/bin/hc', 'attach', 't6'] } },
  { address: 'gpu1/t9', state: 'live', foreground: { argv: ['claude'] } },
];

test('an image goes to the terminal an hcs pane shows on another machine, and only there', () => {
  assert.equal(pasteTarget('t5', all()), 'gpu1/t44');
  assert.equal(pasteTarget('t6', all()), null);
  assert.equal(pasteTarget('t7', all()), null);
  assert.equal(pasteTarget('gpu1/t9', all()), null);
  assert.equal(pasteTarget(null, all()), null);
  // No foreground known for the pane: its live hcs shell counts, as for the header.
  const ts = all();
  delete ts[0].foreground;
  assert.equal(pasteTarget('t5', ts), 'gpu1/t44');
});

const DIR = '/var/T/herdr-paste-0A1B2C3D-4E5F';
const FILE = `${DIR}/clipboard.png`;
const LANDED = '/home/me/.local/state/herdr-core/default/files/t44/clipboard.png';

// The deps paste and pasteImage take, recording what they do. focus: what focused() returns, call
// after call (the last one repeats); image: what pasteboard.jxa image prints (a failure when an
// Error); put: hc put's result.
function fakes({ focus = [{ terminal: 't5', shown: null }], image = FILE, put } = {}) {
  const calls = [];
  let n = 0;
  put ??= { code: 0, stdout: JSON.stringify({ bytes: 3, path: LANDED }), stderr: '' };
  const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
  const deps = {
    focused: () => focus[Math.min(n++, focus.length - 1)],
    terminals: all,
    run: (name, args) => { calls.push(args ? ['run', name, args] : ['run', name]); return null; },
    hc: async (args) => { calls.push(['hc', ...args]); return put; },
    exec: async (cmd, args) => {
      if (cmd === '/bin/rm') { calls.push(['rm', ...args]); return ok(); }
      assert.equal(cmd, '/usr/bin/osascript');
      assert.equal(args[2], '/Users/me/.config/herdr-app/mods/my-tabs/pasteboard.jxa');
      const [what, ...rest] = args.slice(3);
      calls.push(['board', what, ...rest]);
      if (what === 'image' && image instanceof Error) return { code: 1, stdout: '', stderr: image.message };
      return ok({ image: `${image}\n`, swap: '42\n', restore: 'restored\n' }[what]);
    },
    notify: (note) => { calls.push(['notify', note.level, note.title]); return 'n1'; },
    appHome: () => '/Users/me/.config/herdr-app',
    sleep: async (ms) => { calls.push(['sleep', ms]); },
    borrow: borrower(),
  };
  return { deps, calls };
}

const SENT = (image) => [
  image,
  ['hc', 'put', 'gpu1/t44', FILE, '--json'],
  ['board', 'swap', DIR, LANDED],
  ['run', 'terminal.paste'],
  ['sleep', 300],
  ['board', 'restore', DIR, '42'],
  ['rm', '-rf', DIR],
];

test('⌃V in an hcs pane: the image goes there, its path is pasted, the clipboard comes back', async () => {
  const { deps, calls } = fakes();
  await pasteImage(deps);
  assert.deepEqual(calls, SENT(['board', 'image']));
});

test('⌘V in an hcs pane: an image alone goes the same way', async () => {
  const { deps, calls } = fakes();
  await paste(deps);
  assert.deepEqual(calls, SENT(['board', 'image', 'alone']));
});

test('any other pane: Herdr\'s own paste, nothing read here', async () => {
  for (const focus of [{ terminal: 't6', shown: null }, { terminal: 'gpu1/t9', shown: null }, { terminal: null, shown: null }, null]) {
    let { deps, calls } = fakes({ focus: [focus] });
    await pasteImage(deps);
    assert.deepEqual(calls, [['run', 'terminal.paste_image']]);
    ({ deps, calls } = fakes({ focus: [focus] }));
    await paste(deps);
    assert.deepEqual(calls, [['run', 'terminal.paste']]);
  }
  // A pane showing another terminal for now (terminal.show): that one gets terminal commands.
  const { deps, calls } = fakes({ focus: [{ terminal: 't6', shown: 't5' }] });
  await pasteImage(deps);
  assert.equal(calls[1][2], 'gpu1/t44');
});

test('an hcs pane with no image for it: ⌃V goes on to the program, ⌘V pastes', async () => {
  let { deps, calls } = fakes({ image: '' });
  await pasteImage(deps);
  assert.deepEqual(calls, [['board', 'image'], ['run', 'terminal.send_key', { keys: 'ctrl-v', terminal: 't5' }]]);
  ({ deps, calls } = fakes({ image: '' }));
  await paste(deps);
  assert.deepEqual(calls, [['board', 'image', 'alone'], ['run', 'terminal.paste']]);
});

test('the clipboard can\'t be read: a note, and ⌘V still pastes', async () => {
  const { deps, calls } = fakes({ image: new Error('osascript: no') });
  await paste(deps);
  assert.deepEqual(calls, [['board', 'image', 'alone'], ['notify', 'error', 'Couldn\'t read the clipboard'], ['run', 'terminal.paste']]);
});

test('focus moved on while the image went: nothing pasted, the clipboard untouched', async () => {
  const { deps, calls } = fakes({ focus: [{ terminal: 't5', shown: null }, { terminal: 't6', shown: null }] });
  await pasteImage(deps);
  assert.deepEqual(calls.map((c) => c.slice(0, 2)), [['board', 'image'], ['hc', 'put'], ['notify', 'warning'], ['rm', '-rf']]);
});

test('hc put failed: an error note, the clipboard untouched', async () => {
  const { deps, calls } = fakes({ put: { code: 1, stdout: '', stderr: 'gpu1 is unreachable\n' } });
  await pasteImage(deps);
  assert.deepEqual(calls.map((c) => c.slice(0, 2)), [['board', 'image'], ['hc', 'put'], ['notify', 'error'], ['rm', '-rf']]);
});

test('a paste waits while another has the clipboard borrowed, and only then', async () => {
  const { deps, calls } = fakes();
  // The first one's hold on the clipboard ends when we say.
  let release;
  deps.sleep = (ms) => { calls.push(['sleep', ms]); return new Promise((done) => { release = done; }); };
  const first = pasteImage(deps);
  while (!release) await new Promise((done) => setImmediate(done));
  const elsewhere = { ...deps, focused: () => ({ terminal: 't6', shown: null }) };
  const second = paste(elsewhere);
  await new Promise((done) => setImmediate(done));
  assert.equal(calls.filter((c) => c[0] === 'run').length, 1);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(calls.filter((c) => c[0] === 'run' || c[1] === 'restore').map((c) => c[1]), ['terminal.paste', 'restore', 'terminal.paste']);
});

const mac = process.platform === 'darwin';
const BOARD = `herdr-paste-test-${process.pid}`;
// A 1×1 PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const jxa = (script) => execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e',
  `ObjC.import("AppKit"); const pb = $.NSPasteboard.pasteboardWithName(${JSON.stringify(BOARD)}); ${script}`], { encoding: 'utf8' }).trim();
const board = (...args) => execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', `${mod}/pasteboard.jxa`, ...args],
  { encoding: 'utf8', env: { ...process.env, HERDR_PASTEBOARD: BOARD } }).trim();
const png = `$.NSData.alloc.initWithBase64EncodedStringOptions(${JSON.stringify(PNG)}, 0)`;

test('pasteboard.jxa: the image as a PNG file, swapped out for a path and back', { skip: !mac && 'macOS only' }, (t) => {
  const made = [];
  const image = (...args) => { const file = board('image', ...args); if (file) made.push(dirname(file)); return file; };
  t.after(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); jxa('pb.releaseGlobally; 1'); });

  jxa('pb.clearContents; pb.setStringForType("just text", "public.utf8-plain-text"); 1');
  assert.equal(image(), '');

  // PNG as it is, in a folder of its own; alone too (a type of the app's own isn't text).
  jxa(`pb.clearContents; const it = $.NSPasteboardItem.alloc.init; it.setDataForType(${png}, "public.png");
    it.setStringForType("from the test", "com.example.note"); pb.writeObjects($([it])); 1`);
  const file = image();
  assert.match(file, /\/herdr-paste-[0-9A-F-]+\/clipboard\.png$/);
  assert.deepEqual(readFileSync(file), Buffer.from(PNG, 'base64'));
  assert.notEqual(image('alone'), '');

  // Swapped for the path, marked transient; back as it was.
  const dir = dirname(file);
  const count = board('swap', dir, LANDED);
  assert.equal(jxa('ObjC.unwrap(pb.stringForType("public.utf8-plain-text"))'), LANDED);
  assert.match(jxa('ObjC.deepUnwrap(pb.types).join(" ")'), /org\.nspasteboard\.TransientType/);
  assert.equal(board('restore', dir, count), 'restored');
  assert.equal(jxa('ObjC.unwrap(pb.stringForType("com.example.note"))'), 'from the test');
  assert.equal(jxa('String(pb.dataForType("public.png").length)'), String(Buffer.from(PNG, 'base64').length));

  // Something copied in between stays.
  const again = board('swap', dir, LANDED);
  jxa('pb.clearContents; pb.setStringForType("copied since", "public.utf8-plain-text"); 1');
  assert.equal(board('restore', dir, again), 'moved');
  assert.equal(jxa('ObjC.unwrap(pb.stringForType("public.utf8-plain-text"))'), 'copied since');

  // An image with text: ⌃V's, not ⌘V's.
  jxa(`pb.clearContents; const it = $.NSPasteboardItem.alloc.init; it.setDataForType(${png}, "public.png");
    it.setStringForType("a caption", "public.utf8-plain-text"); pb.writeObjects($([it])); 1`);
  assert.equal(image('alone'), '');
  assert.notEqual(image(), '');

  // TIFF alone (no PNG flavor): converted.
  jxa(`pb.clearContents; pb.setDataForType($.NSBitmapImageRep.imageRepWithData(${png}).TIFFRepresentation, "public.tiff"); 1`);
  const tiff = image('alone');
  assert.equal(readFileSync(tiff).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});
