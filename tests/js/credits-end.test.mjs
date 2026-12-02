// Tests for the CreditsEnd (Emby 4.11+) helpers in segment_reporting_helpers.js (#260).
//
// The helpers file is a classic browser script (globals, no module system), so it is
// evaluated in a vm sandbox with a fake ApiClient. Every ajax/getJSON call is routed
// through `routes`, keyed by "<METHOD> <path>", so each test states exactly what the
// server answers and can assert exactly what the page sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const HELPERS = path.join(here, '../../segment_reporting/Pages/segment_reporting_helpers.js');
const SOURCE = readFileSync(HELPERS, 'utf8');

function load(routes) {
  const calls = [];
  const errors = [];
  const answer = (method, url, body) => {
    const p = url.replace(/^\/emby\//, '').split('?')[0];
    // The helpers file checks for stale cached JS on load, but only when the build has stamped
    // the plugin version in. Answer it as "up to date" and keep it out of `calls`, so the tests
    // behave the same on the source and on a built helpers file (#267 review).
    if (method === 'GET' && p === 'segment_reporting/version') return Promise.resolve({ version: null });
    calls.push({ method, path: p, body: body === undefined ? undefined : JSON.parse(body) });
    const r = routes[`${method} ${p}`];
    if (r === undefined) return Promise.reject(new Error(`unrouted ${method} ${p}`));
    if (r instanceof Error) return Promise.reject(r);
    return Promise.resolve(typeof r === 'function' ? r() : r);
  };
  const ApiClient = {
    getUrl: (p) => `/emby/${p}`,
    ajax: (o) => answer(o.type, o.url, o.data),
    getJSON: (url) => answer('GET', url),
  };
  const sandbox = {
    ApiClient,
    console: { error: (...a) => errors.push(a.join(' ')), warn() {}, log() {} },
    document: { querySelector: () => null },
    window: {},
    sessionStorage: { getItem: () => null, setItem() {} },
    location: { reload() { throw new Error('tests must never reload'); } },
    setTimeout, clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox, { filename: 'segment_reporting_helpers.js' });
  return { h: sandbox.getSegmentReportingHelpers(), calls, errors };
}

test('getCapabilities: creditsEnd true only when plugin_info says exactly true', async () => {
  for (const [caps, expected] of [
    [{ creditsEnd: true }, true],
    [{ creditsEnd: false }, false],
    [{ creditsEnd: 'true' }, false],
    [undefined, false],
  ]) {
    const { h } = load({ 'GET segment_reporting/plugin_info': { version: '1.5.0.1', capabilities: caps } });
    assert.deepEqual({ ...(await h.getCapabilities()) }, { creditsEnd: expected }, JSON.stringify(caps));
  }
});

test('getCapabilities: one request per page session', async () => {
  const { h, calls } = load({ 'GET segment_reporting/plugin_info': { capabilities: { creditsEnd: true } } });
  await h.getCapabilities();
  await h.getCapabilities();
  assert.equal(calls.length, 1);
});

test('getCapabilities: a failed lookup hides CreditsEnd, logs loudly, and retries next time', async () => {
  let fail = true;
  const { h, calls, errors } = load({
    'GET segment_reporting/plugin_info': () => (fail ? Promise.reject(new Error('down')) : { capabilities: { creditsEnd: true } }),
  });
  assert.equal((await h.getCapabilities()).creditsEnd, false);
  assert.equal(errors.length, 1, 'failure must be logged, not swallowed');
  fail = false;
  assert.equal((await h.getCapabilities()).creditsEnd, true, 'a failure is not cached');
  assert.equal(calls.length, 2);
});

test('apiWrite: an { error } body becomes a rejection carrying the server message', async () => {
  const msg = 'CreditsEnd needs a CreditsStart before it; delete CreditsEnd first or set CreditsStart';
  const { h } = load({ 'POST segment_reporting/delete_segment': { error: msg } });
  await assert.rejects(
    h.apiWrite('delete_segment', JSON.stringify({ ItemId: '140', MarkerType: 'CreditsStart' })),
    (e) => e.message === msg,
  );
});

test('apiWrite: success passes the body through and POSTs the payload', async () => {
  const { h, calls } = load({ 'POST segment_reporting/update_segment': { success: true } });
  const r = await h.apiWrite('update_segment', JSON.stringify({ ItemId: '1', MarkerType: 'CreditsStart', Ticks: 5 }));
  assert.equal(r.success, true);
  assert.deepEqual({ ...calls[0] }, { method: 'POST', path: 'segment_reporting/update_segment', body: { ItemId: '1', MarkerType: 'CreditsStart', Ticks: 5 } });
});

// #260 review: the inline editor must surface the server's reason, not a generic line.
test('save error text carries the server reason, and stays generic without one', () => {
  const sandbox = { console: { error() {} }, window: {}, document: { querySelector: () => null }, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox, { filename: 'segment_reporting_helpers.js' });
  const text = sandbox.segmentReportingSaveErrorText;
  assert.equal(text(new Error('CreditsEnd must be greater than or equal to CreditsStart')),
    'Failed to save segment changes. CreditsEnd must be greater than or equal to CreditsStart');
  for (const e of [undefined, null, {}, new Error('')]) {
    assert.equal(text(e), 'Failed to save segment changes.');
  }
});
