import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve, dirname, join } from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const root = process.env.HERDR_TEST_ROOT ?? resolve(import.meta.dirname, '..');
const { OPEN, pathOf } = await import(pathToFileURL(`${root}/herdr-app/mods/my-typort/open.js`));

test('the path: Herdr\'s checked one first, else the clicked text without its line suffix', () => {
  assert.equal(pathOf({ kind: 'file', raw: 'notes/plan.md:12', path: '/Users/me/web-app/notes/plan.md', line: 12 }), '/Users/me/web-app/notes/plan.md');
  assert.equal(pathOf({ kind: 'file', raw: 'notes/plan.md', path: null }), 'notes/plan.md');
  for (const raw of ['src/app.ts:12', 'src/app.ts:12:3', 'src/app.ts:5-12', 'src/app.ts#L5', 'src/app.ts#L5-L12', 'src/app.ts#L5-12', 'src/app.ts(12,3)']) {
    assert.equal(pathOf({ kind: 'file', raw, path: null, line: 5 }), 'src/app.ts', raw);
  }
  // No line found: the text is the file's whole name.
  assert.equal(pathOf({ kind: 'file', raw: 'logs/run:3', path: null }), 'logs/run:3');
  assert.equal(pathOf({ kind: 'file', raw: 'file:///home/me/ml-research/my%20notes.md', path: null }), '/home/me/ml-research/my notes.md');
  assert.equal(pathOf({ kind: 'file', raw: 'file://gpu1/home/me/a.md', path: null }), '/home/me/a.md');
  assert.equal(pathOf({ kind: 'file', raw: '  ', path: null }), null);
});

// A home with a fake typort that prints how it was called.
function home({ typort = true, token = 'tok-file', desktopToken } = {}) {
  const h = realpathSync(mkdtempSync(join(tmpdir(), 'typort-open-')));
  mkdirSync(join(h, 'bin'));
  if (typort) {
    writeFileSync(join(h, 'bin/typort'), '#!/bin/sh\necho "args: $*"\necho "token: $TYPORT_TOKEN"\n');
    chmodSync(join(h, 'bin/typort'), 0o755);
  }
  if (token) {
    mkdirSync(join(h, '.typort'));
    writeFileSync(join(h, '.typort/token'), token);
  }
  if (desktopToken) {
    const d = join(h, 'Library/Application Support/dev.typort.desktop');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'config.json'), JSON.stringify({ host: '127.0.0.1', port: 17887, token: desktopToken }, null, 2));
  }
  mkdirSync(join(h, 'web-app/docs'), { recursive: true });
  writeFileSync(join(h, 'web-app/docs/plan.md'), '# Plan\n');
  writeFileSync(join(h, 'web-app/logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]));
  return h;
}

function open(h, path, cwd = '') {
  const env = { HOME: h, PATH: `${join(h, 'bin')}:${dirname(process.execPath)}:/usr/bin:/bin` };
  const r = spawnSync('sh', ['-c', OPEN, 'my-typort', path, cwd], { env, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test('a text file opens with typort, its path made whole, with the token from ~/.typort/token', () => {
  const h = home();
  let r = open(h, 'docs/plan.md', join(h, 'web-app'));
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, `args: open ${h}/web-app/docs/plan.md\ntoken: tok-file\n`);
  r = open(h, '~/web-app/docs/plan.md');
  assert.equal(r.out, `args: open ${h}/web-app/docs/plan.md\ntoken: tok-file\n`);
  r = open(h, `${h}/web-app/docs/plan.md`, '/no/such/folder');
  assert.equal(r.code, 0, r.err);
});

test('folders and binary files are left to Herdr; a missing file or typort says why', () => {
  const h = home();
  assert.equal(open(h, join(h, 'web-app')).code, 3);
  assert.equal(open(h, '~').code, 3);
  assert.equal(open(h, join(h, 'web-app/logo.png')).code, 4);
  let r = open(h, 'docs/nope.md', join(h, 'web-app'));
  assert.equal(r.code, 1);
  assert.match(r.err, /No such file there: \/.*\/web-app\/docs\/nope\.md/);
  r = open(home({ typort: false }), '~/web-app/docs/plan.md');
  assert.equal(r.code, 1);
  assert.match(r.err, /typort isn't installed there/);
});

test('on this Mac, without a token file, the token comes from Typort Desktop\'s config', () => {
  const h = home({ token: null, desktopToken: 'tok-desktop' });
  const r = open(h, '~/web-app/docs/plan.md');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /token: tok-desktop/);
});
