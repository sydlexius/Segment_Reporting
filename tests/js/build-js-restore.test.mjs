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
  assert.match(run(dir, 'minify'), /already minified/);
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

test('restore clears the marker, so the next build backs up the current sources', () => {
  const dir = scratch();
  run(dir, 'minify');
  run(dir, 'restore');
  assert.equal(fs.existsSync(path.join(dir, 'obj', 'js-backup', '.minified.json')), false);
  // A later minify must back up fresh (not skip), even though the backup folder exists.
  assert.doesNotMatch(run(dir, 'minify'), /already minified/);
});
