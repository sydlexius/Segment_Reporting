// scripts/build-js.mjs minifies Pages/ IN PLACE and restores it from obj/js-backup/.
// A second minify before a restore used to back up its own minified output, so the
// "restore" put minified files back. That happens in CI (an explicit minify step, then a
// Release build that minifies again) and locally after a failed build skips its restore
// (#261). These tests run the real script on a scratch copy of the project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.join(here, '../../segment_reporting');

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-js-'));
  for (const sub of ['Pages', 'Properties', 'scripts']) {
    fs.cpSync(path.join(project, sub), path.join(dir, sub), { recursive: true });
  }
  // esbuild/rollup resolve from the script's own location, so link the real node_modules.
  fs.symlinkSync(path.join(project, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  return dir;
}

const run = (dir, mode) => execFileSync(process.execPath, [path.join(dir, 'scripts', 'build-js.mjs'), mode],
  { cwd: dir, encoding: 'utf8' });

function snapshot(dir) {
  const pages = path.join(dir, 'Pages');
  return Object.fromEntries(fs.readdirSync(pages).filter((f) => /\.(js|html)$/.test(f))
    .map((f) => [f, fs.readFileSync(path.join(pages, f), 'utf8')]));
}

const HELPERS = 'segment_reporting_helpers.js';

test('one minify then restore gives back the exact sources', () => {
  const dir = scratch();
  const before = snapshot(dir);
  run(dir, 'minify');
  assert.notEqual(snapshot(dir)[HELPERS], before[HELPERS], 'minify must change the file');
  run(dir, 'restore');
  assert.deepEqual(snapshot(dir), before);
});

test('minify twice (CI step + Release build) then restore gives back the sources', () => {
  const dir = scratch();
  const before = snapshot(dir);
  run(dir, 'minify');
  assert.match(run(dir, 'minify'), /Recovered 13 file/);
  run(dir, 'restore');
  assert.deepEqual(snapshot(dir), before);
  assert.match(snapshot(dir)[HELPERS], /SEGMENT_REPORTING_PLUGIN_VERSION = '__PLUGIN_VERSION__'/);
});

test('two failed builds in a row (no restore between) still restore the sources (#261)', () => {
  const dir = scratch();
  const before = snapshot(dir);
  run(dir, 'minify'); // build 1 fails: its restore never runs
  run(dir, 'minify'); // build 2
  run(dir, 'minify'); // build 3
  run(dir, 'restore');
  assert.deepEqual(snapshot(dir), before);
});

test('sources edited after a skipped restore are backed up fresh, not shadowed by the old backup', () => {
  const dir = scratch();
  run(dir, 'minify'); // failed build leaves Pages/ minified
  // The developer restores from git and edits a page: Pages/ no longer matches the marker.
  const helpersPath = path.join(dir, 'Pages', HELPERS);
  fs.writeFileSync(helpersPath, fs.readFileSync(path.join(project, 'Pages', HELPERS), 'utf8') + '\n// edited\n');
  const edited = snapshot(dir);
  edited[HELPERS] = fs.readFileSync(helpersPath, 'utf8');
  // Other pages are still minified from the failed build; put them back too, as git would.
  for (const f of Object.keys(edited)) {
    if (f !== HELPERS) fs.copyFileSync(path.join(project, 'Pages', f), path.join(dir, 'Pages', f));
  }
  const sources = snapshot(dir);
  run(dir, 'minify');
  run(dir, 'restore');
  assert.deepEqual(snapshot(dir), sources);
  assert.match(snapshot(dir)[HELPERS], /\/\/ edited/);
});

test('restore clears the ledger, so the next build treats Pages/ as sources', () => {
  const dir = scratch();
  run(dir, 'minify');
  run(dir, 'restore');
  assert.equal(fs.existsSync(path.join(dir, 'obj', 'js-backup', '.minified.json')), false);
  assert.doesNotMatch(run(dir, 'minify'), /Recovered/);
});

// #269 review: a version bump between builds must re-stamp from source, not keep the old tag.
test('a version bump between two minifies stamps the NEW version', () => {
  const dir = scratch();
  const before = snapshot(dir);
  run(dir, 'minify'); // build at the current version fails, no restore
  const info = path.join(dir, 'Properties', 'AssemblyInfo.cs');
  fs.writeFileSync(info, fs.readFileSync(info, 'utf8').replace(/^\[assembly: AssemblyVersion\("[^"]+"\)/m, '[assembly: AssemblyVersion("9.8.7.6")'));
  run(dir, 'minify');
  const pages = snapshot(dir);
  assert.match(pages[HELPERS], /9\.8\.7\.6/);
  for (const [f, text] of Object.entries(pages)) {
    if (!f.endsWith('.html')) continue;
    const tags = text.match(/\.v\d+_\d+_\d+_\d+\.js/g) || [];
    assert.ok(tags.length > 0, f + ' has no cache tag');
    assert.deepEqual([...new Set(tags)], ['.v9_8_7_6.js'], f + ' kept an old cache tag');
  }
  run(dir, 'restore');
  assert.deepEqual(snapshot(dir), before);
});

// #269 review: one page edited after a failed build must not cost the OTHER pages their sources.
test('one page restored and edited after a failed build: every page restores to source', () => {
  const dir = scratch();
  const before = snapshot(dir);
  run(dir, 'minify'); // failed build: all pages minified
  const helpersPath = path.join(dir, 'Pages', HELPERS);
  fs.writeFileSync(helpersPath, before[HELPERS] + '\n// edited\n'); // only this page is a source again
  run(dir, 'minify');
  run(dir, 'restore');
  const after = snapshot(dir);
  for (const f of Object.keys(before)) {
    if (f === HELPERS) assert.match(after[f], /\/\/ edited/);
    else assert.equal(after[f], before[f], f + ' lost its source');
  }
});

// #269 review: a minify that crashes partway (some files minified, some only patched or
// untouched) must not let the next minify back up that output.
test('a minify that crashes partway is recovered by the next one', () => {
  for (const after of ['1', '4', '7']) {
    const dir = scratch();
    const before = snapshot(dir);
    assert.throws(() => execFileSync(process.execPath, [path.join(dir, 'scripts', 'build-js.mjs'), 'minify'],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, BUILD_JS_CRASH_AT: after }, stdio: 'pipe' }), /status 3|exit code 3|Command failed/);
    assert.notDeepEqual(snapshot(dir), before, 'the crash must leave some output behind');
    run(dir, 'minify');
    run(dir, 'restore');
    assert.deepEqual(snapshot(dir), before, 'crash at file ' + after);
  }
});

// #269 review: a stop after the ledger lists the minified hash but before the file is
// replaced. The file still holds the patched source; the ledger lists both hashes, so
// either state is recognized as output and restored from its backup.
test('a stop between journaling the output hash and writing the file is recovered', () => {
  for (const at of ['1', '5']) {
    const dir = scratch();
    const before = snapshot(dir);
    assert.throws(() => execFileSync(process.execPath, [path.join(dir, 'scripts', 'build-js.mjs'), 'minify'],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, BUILD_JS_CRASH_AFTER_JOURNAL: at }, stdio: 'pipe' }), /status 3|exit code 3|Command failed/);
    const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'obj', 'js-backup', '.minified.json'), 'utf8'));
    assert.ok(Object.values(ledger).some((v) => Array.isArray(v) && v.length === 2), 'the in-flight file lists both hashes');
    run(dir, 'minify');
    run(dir, 'restore');
    assert.deepEqual(snapshot(dir), before, 'stop after journal #' + at);
  }
});

// #269 review: an existing but unreadable ledger must stop the run before anything changes,
// never be read as "no earlier run" (which would back up minified output over the sources).
test('an unreadable ledger stops minify before Pages/ or the backups change', () => {
  const dir = scratch();
  const before = snapshot(dir);
  assert.throws(() => execFileSync(process.execPath, [path.join(dir, 'scripts', 'build-js.mjs'), 'minify'],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, BUILD_JS_CRASH_AT: '3' }, stdio: 'pipe' }));
  const backupDir = path.join(dir, 'obj', 'js-backup');
  const backups = Object.fromEntries(fs.readdirSync(backupDir).filter((f) => /\.(js|html)$/.test(f))
    .map((f) => [f, fs.readFileSync(path.join(backupDir, f), 'utf8')]));
  const pagesAfterCrash = snapshot(dir);
  fs.writeFileSync(path.join(backupDir, '.minified.json'), '{"segment_reporting_helpers.js": ["ab');
  let err;
  try {
    execFileSync(process.execPath, [path.join(dir, 'scripts', 'build-js.mjs'), 'minify'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  } catch (e) { err = e; }
  assert.ok(err, 'minify must fail on an unreadable ledger');
  assert.match(String(err.stderr), /unreadable .*minified\.json.*Nothing was changed/s);
  assert.deepEqual(snapshot(dir), pagesAfterCrash, 'Pages/ untouched');
  for (const [f, content] of Object.entries(backups)) {
    assert.equal(fs.readFileSync(path.join(backupDir, f), 'utf8'), content, 'backup untouched: ' + f);
  }
  // The documented way out works: restore from the backups.
  run(dir, 'restore');
  assert.deepEqual(snapshot(dir), before);
});

test('every file write is atomic: no temp files are left after minify and restore', () => {
  const dir = scratch();
  run(dir, 'minify');
  run(dir, 'restore');
  const leftovers = [path.join(dir, 'Pages'), path.join(dir, 'obj', 'js-backup')]
    .flatMap((d) => fs.readdirSync(d).filter((f) => f.includes('.tmp-')));
  assert.deepEqual(leftovers, []);
});
