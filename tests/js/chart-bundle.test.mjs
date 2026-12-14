// The plugin ships a committed, prebuilt Chart.js bundle. Bumping chart.js in package.json does
// not rebuild it, so without this check a dependency PR passes while users keep the old version.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const bundlePath = fileURLToPath(
  new URL('../../segment_reporting/Pages/segment_reporting_chart.min.js', import.meta.url),
);
const pinned = require('../../segment_reporting/package.json').devDependencies['chart.js'];
const hint = 'run `npm run build:chart` in segment_reporting/ (after `npm ci`), then commit the bundle';

test('chart.js is pinned to an exact version', () => {
  assert.match(pinned ?? '', /^\d+\.\d+\.\d+$/, 'pin chart.js to an exact version in devDependencies');
});

test('the committed Chart.js bundle is the version pinned in package.json', () => {
  assert.equal(require(bundlePath).version, pinned, hint);
});

test('the bundle banner names the version it contains', () => {
  const banner = readFileSync(bundlePath, 'utf8').match(/^\/\*!\r?\n \* Chart\.js v(\S+) /);
  assert.equal(banner?.[1], pinned, hint);
});
