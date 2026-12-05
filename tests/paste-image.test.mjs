// ⌘V and ⌃V in an hcs pane (my-tabs paste.js): what they paste from this Mac (copied files, or the
// clipboard's image) goes to the machine the pane shows (hc put) and the paths there are pasted
// through the clipboard, which comes back after; any other pane keeps Herdr's terminal.paste and
// terminal.paste_image. pasteboard.jxa runs for real on a pasteboard of its own (HERDR_PASTEBOARD),
// never the clipboard.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, mkdtempSync, mkdirSync, writeFileSync, realpathSync } from 'node:fs';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const mod = `${root}/herdr-app/mods/my-tabs`;
const { pasteTarget, paste, pasteImage, borrower, quoted } = await import(pathToFileURL(`${mod}/paste.js`));

// Herdr's terminals(): the Mac's t5 runs `hc attach gpu1/t44` (an hcs pane), t6 is a shell here,
// t7 attaches t6 (a terminal on this Mac), gpu1/t9 is a pane opened on gpu1.
const all = () => [
  { address: 't5', state: 'live', foreground: { argv: ['hc', 'attach', 'gpu1/t44'] } },
  { address: 'gpu1/t44', parent: 't5', state: 'live', labels: { hcs: '1' }, foreground: { argv: ['claude'], cwd: '/home/me/shop-api' } },
  { address: 't6', state: 'live', foreground: { argv: ['zsh'] } },
  { address: 't7', state: 'live', foreground: { argv: ['/Users/me/.local/bin/hc', 'attach', 't6'] } },
  { address: 'gpu1/t9', state: 'live', foreground: { argv: ['claude'] } },
];

test('a paste goes to the terminal an hcs pane shows on another machine, and only there', () => {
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
const T44 = '/home/me/.local/state/herdr-core/default/files/t44';
const LANDED = `${T44}/clipboard.png`;
const IMAGE = { dir: DIR, files: [FILE], folders: [] };

// The deps paste and pasteImage take, recording what they do. focus: what focused() returns, call
// after call (the last one repeats); clip: what pasteboard.jxa pasted or image prints, as JSON (a
// failure when an Error, nothing when ''); put: hc put's result, or a function of its args to it.
function fakes({ focus = [{ terminal: 't5', shown: null }], clip = IMAGE, put } = {}) {
  const calls = [];
  let n = 0;
  put ??= { code: 0, stdout: JSON.stringify({ bytes: 3, path: LANDED }), stderr: '' };
  const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
  const deps = {
    focused: () => focus[Math.min(n++, focus.length - 1)],
    terminals: all,
    run: (name, args) => { calls.push(args ? ['run', name, args] : ['run', name]); return null; },
    hc: async (args) => { calls.push(['hc', ...args]); return typeof put === 'function' ? put(args) : put; },
    exec: async (cmd, args) => {
      if (cmd === '/bin/rm') { calls.push(['rm', ...args]); return ok(); }
      assert.equal(cmd, '/usr/bin/osascript');
      assert.equal(args[2], '/Users/me/.config/herdr-app/mods/my-tabs/pasteboard.jxa');
      const [what, ...rest] = args.slice(3);
      calls.push(['board', what, ...rest]);
      if (what === 'swap') return ok('42\n');
      if (what === 'restore') return ok('restored\n');
      if (clip instanceof Error) return { code: 1, stdout: '', stderr: clip.message };
      return ok(clip === '' ? '' : `${JSON.stringify(clip)}\n`);
    },
    notify: (note) => { calls.push(['notify', note.level, note.title]); return 'n1'; },
    appHome: () => '/Users/me/.config/herdr-app',
    sleep: async (ms) => { calls.push(['sleep', ms]); },
    borrow: borrower(),
  };
  return { deps, calls };
}

const SENT = (read) => [
  read,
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
  assert.deepEqual(calls, SENT(['board', 'pasted']));
});

// Files copied on this Mac, and where hc put puts them on gpu1 (a name made ASCII, as hc does; the
// quote kept, to see one quoted).
const COPIED = ['/Users/me/Desktop/a.png', '/Users/me/Desktop/截屏 2026 测试.png', '/Users/me/it\'s.txt'];
const THERE = { [COPIED[0]]: `${T44}/a.png`, [COPIED[1]]: `${T44}/___2026___.png`, [COPIED[2]]: `${T44}/it's.txt` };
const putting = (args) => ({ code: 0, stdout: JSON.stringify({ bytes: 3, path: THERE[args[2]] }), stderr: '' });

test('⌘V in an hcs pane: copied files go there one by one, their paths pasted together', async () => {
  const { deps, calls } = fakes({ clip: { dir: DIR, files: COPIED, folders: [] }, put: putting });
  await paste(deps);
  assert.deepEqual(calls, [
    ['board', 'pasted'],
    ...COPIED.map((file) => ['hc', 'put', 'gpu1/t44', file, '--json']),
    ['board', 'swap', DIR, `${T44}/a.png ${T44}/___2026___.png '${T44}/it'\\''s.txt'`],
    ['run', 'terminal.paste'],
    ['sleep', 300],
    ['board', 'restore', DIR, '42'],
    ['rm', '-rf', DIR],
  ]);
});

test('a path is quoted only where a shell needs it', () => {
  assert.equal(quoted(`${T44}/clipboard-2.png`), `${T44}/clipboard-2.png`);
  assert.equal(quoted('/Users/me/my shot.png'), '\'/Users/me/my shot.png\'');
  assert.equal(quoted('/Users/me/截屏.png'), '\'/Users/me/截屏.png\'');
  assert.equal(quoted('/Users/me/it\'s.txt'), '\'/Users/me/it\'\\\'\'s.txt\'');
});

test('a copied folder, or a name with control characters: refused as Herdr does, nothing sent', async () => {
  let { deps, calls } = fakes({ clip: { dir: DIR, files: [COPIED[0]], folders: ['/Users/me/Desktop/shots'] } });
  await paste(deps);
  assert.deepEqual(calls, [['board', 'pasted'], ['notify', 'error', 'Folders can\'t go to gpu1'], ['rm', '-rf', DIR]]);
  ({ deps, calls } = fakes({ clip: { dir: DIR, files: ['/Users/me/a\nb.png'], folders: [] } }));
  await paste(deps);
  assert.deepEqual(calls, [['board', 'pasted'], ['notify', 'error', 'Not pasted: a file name with control characters'], ['rm', '-rf', DIR]]);
});

test('one of several files can\'t be sent: an error note, nothing pasted', async () => {
  const failing = (args) => (args[2] === COPIED[1] ? { code: 1, stdout: '', stderr: 'gpu1 is unreachable\n' } : putting(args));
  const { deps, calls } = fakes({ clip: { dir: DIR, files: COPIED, folders: [] }, put: failing });
  await paste(deps);
  assert.deepEqual(calls.map((c) => c.slice(0, 3)), [
    ['board', 'pasted'], ['hc', 'put', 'gpu1/t44'], ['hc', 'put', 'gpu1/t44'],
    ['notify', 'error', 'Couldn\'t send 截屏 2026 测试.png to gpu1'], ['rm', '-rf', DIR],
  ]);
});

test('only a folder pasteboard.jxa made is removed at the end', async () => {
  const { deps, calls } = fakes({ clip: { dir: '/Users/me/Desktop', files: [COPIED[0]], folders: [] }, put: putting });
  await paste(deps);
  assert.ok(calls.some((c) => c[1] === 'terminal.paste'));
  assert.deepEqual(calls.filter((c) => c[0] === 'rm'), []);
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

test('an hcs pane with nothing for it: ⌃V goes on to the program, ⌘V pastes', async () => {
  let { deps, calls } = fakes({ clip: '' });
  await pasteImage(deps);
  assert.deepEqual(calls, [['board', 'image'], ['run', 'terminal.send_key', { keys: 'ctrl-v', terminal: 't5' }]]);
  ({ deps, calls } = fakes({ clip: '' }));
  await paste(deps);
  assert.deepEqual(calls, [['board', 'pasted'], ['run', 'terminal.paste']]);
});

test('the clipboard can\'t be read: a note, and ⌘V still pastes', async () => {
  const { deps, calls } = fakes({ clip: new Error('osascript: no') });
  await paste(deps);
  assert.deepEqual(calls, [['board', 'pasted'], ['notify', 'error', 'Couldn\'t read the clipboard'], ['run', 'terminal.paste']]);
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
  // What pasteboard.jxa pasted or image prints, parsed (null for nothing); its folder goes after.
  const read = (what) => {
    const out = board(what);
    if (!out) return null;
    const clip = JSON.parse(out);
    made.push(clip.dir);
    return clip;
  };
  t.after(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); jxa('pb.releaseGlobally; 1'); });

  jxa('pb.clearContents; pb.setStringForType("just text", "public.utf8-plain-text"); 1');
  assert.equal(read('image'), null);
  assert.equal(read('pasted'), null);

  // PNG as it is, in a folder of its own; alone too (a type of the app's own isn't text).
  jxa(`pb.clearContents; const it = $.NSPasteboardItem.alloc.init; it.setDataForType(${png}, "public.png");
    it.setStringForType("from the test", "com.example.note"); pb.writeObjects($([it])); 1`);
  const clip = read('image');
  assert.match(clip.dir, /\/herdr-paste-[0-9A-F-]+$/);
  assert.deepEqual(clip.files, [`${clip.dir}/clipboard.png`]);
  assert.deepEqual(clip.folders, []);
  assert.deepEqual(readFileSync(clip.files[0]), Buffer.from(PNG, 'base64'));
  assert.notEqual(read('pasted'), null);

  // Swapped for the path, marked transient; back as it was.
  const count = board('swap', clip.dir, LANDED);
  assert.equal(jxa('ObjC.unwrap(pb.stringForType("public.utf8-plain-text"))'), LANDED);
  assert.match(jxa('ObjC.deepUnwrap(pb.types).join(" ")'), /org\.nspasteboard\.TransientType/);
  assert.equal(board('restore', clip.dir, count), 'restored');
  assert.equal(jxa('ObjC.unwrap(pb.stringForType("com.example.note"))'), 'from the test');
  assert.equal(jxa('String(pb.dataForType("public.png").length)'), String(Buffer.from(PNG, 'base64').length));

  // Something copied in between stays.
  const again = board('swap', clip.dir, LANDED);
  jxa('pb.clearContents; pb.setStringForType("copied since", "public.utf8-plain-text"); 1');
  assert.equal(board('restore', clip.dir, again), 'moved');
  assert.equal(jxa('ObjC.unwrap(pb.stringForType("public.utf8-plain-text"))'), 'copied since');

  // An image with text: ⌃V's, not ⌘V's.
  jxa(`pb.clearContents; const it = $.NSPasteboardItem.alloc.init; it.setDataForType(${png}, "public.png");
    it.setStringForType("a caption", "public.utf8-plain-text"); pb.writeObjects($([it])); 1`);
  assert.equal(read('pasted'), null);
  assert.notEqual(read('image'), null);

  // TIFF alone (no PNG flavor): converted.
  jxa(`pb.clearContents; pb.setDataForType($.NSBitmapImageRep.imageRepWithData(${png}).TIFFRepresentation, "public.tiff"); 1`);
  const tiff = read('pasted').files[0];
  assert.equal(readFileSync(tiff).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});

test('pasteboard.jxa: copied files as Finder copies them, folders apart', { skip: !mac && 'macOS only' }, (t) => {
  const here = mkdtempSync(`${tmpdir()}/herdr-paste-files-`);
  const made = [];
  t.after(() => {
    rmSync(here, { recursive: true, force: true });
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
    jxa('pb.releaseGlobally; 1');
  });
  const names = ['a.png', '截屏 2026 测试.png', 'shots'];
  const paths = names.map((name) => `${here}/${name}`);
  writeFileSync(paths[0], Buffer.from(PNG, 'base64'));
  writeFileSync(paths[1], 'a screenshot');
  mkdirSync(paths[2]);
  // Finder's way: an item per file with its URL (the first a file reference URL), and the names as
  // text on the first.
  jxa(`pb.clearContents; const items = ${JSON.stringify(paths)}.map((path, i) => {
      const url = $.NSURL.fileURLWithPath(path), it = $.NSPasteboardItem.alloc.init;
      it.setStringForType(ObjC.unwrap((i === 0 ? url.fileReferenceURL : url).absoluteString), "public.file-url");
      if (i === 0) it.setStringForType(${JSON.stringify(names.join('\r'))}, "public.utf8-plain-text");
      return it;
    });
    pb.writeObjects($(items)); 1`);
  const out = board('pasted');
  // ASCII only: the rest as \u escapes.
  assert.match(out, /^[\x20-\x7e]+$/);
  const clip = JSON.parse(out);
  made.push(clip.dir);
  assert.match(clip.dir, /\/herdr-paste-[0-9A-F-]+$/);
  assert.deepEqual(clip.files.map((p) => realpathSync(p)), paths.slice(0, 2).map((p) => realpathSync(p)));
  assert.deepEqual(clip.folders.map((p) => realpathSync(p)), [realpathSync(paths[2])]);
});
