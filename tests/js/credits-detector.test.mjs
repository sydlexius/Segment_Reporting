// Tests for the EmbyCredits integration helpers in segment_reporting_helpers.js (#257).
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

function load(routes, source = SOURCE) {
  const calls = [];
  const versionChecks = [];
  const reloads = [];
  const answer = (method, url, body) => {
    const p = url.replace(/^\/emby\//, '').split('?')[0];
    // Page-level plumbing, answered here and kept out of `calls`: the load-time stale-JS check (a
    // built helpers file runs it; recorded in `versionChecks`, #263 review) and the preferences
    // read. Saved preferences are empty, so the default detector (EmbyCredits) applies; a FAILED
    // read refuses detection (#265).
    if (method === 'GET' && p === 'segment_reporting/version' && !routes[`GET ${p}`]) {
      versionChecks.push(url);
      return Promise.resolve({ version: null });
    }
    if (method === 'GET' && p === 'segment_reporting/preferences' && !routes[`GET ${p}`]) return Promise.resolve({});
    calls.push({ method, path: p, url, body: body === undefined ? undefined : JSON.parse(body) });
    const r = routes[`${method} ${p}`];
    if (r === undefined) return Promise.reject(new Error(`unrouted ${method} ${p}`));
    if (r instanceof Error) return Promise.reject(r);
    return Promise.resolve(typeof r === 'function' ? r(url, body) : r);
  };
  const ApiClient = {
    getUrl: (p, q) => {
      const qs = q ? Object.keys(q).filter((k) => q[k] !== undefined && q[k] !== null)
        .map((k) => `${k}=${encodeURIComponent(q[k])}`).join('&') : '';
      return `/emby/${p}${qs ? `?${qs}` : ''}`;
    },
    ajax: (o) => answer(o.type, o.url, o.data),
    getJSON: (url) => answer('GET', url),
    getCurrentUserId: () => 'u1',
  };
  const messages = { success: [], error: [] };
  const sandbox = {
    ApiClient,
    console: { error() {}, warn() {}, log() {} },
    confirm: () => true,
    document: { querySelector: () => null, createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }) },
    window: {},
    sessionStorage: { getItem: () => null, setItem() {} },
    localStorage: { getItem: () => null, setItem() {} },
    location: { reload() { reloads.push(1); } },
    setTimeout, clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'segment_reporting_helpers.js' });
  // Capture toasts instead of rendering them.
  sandbox.segmentReportingShowSuccess = (m) => messages.success.push(m);
  sandbox.segmentReportingShowError = (m) => messages.error.push(m);
  sandbox.segmentReportingShowLoading = () => {};
  sandbox.segmentReportingHideLoading = () => {};
  return { h: sandbox.getSegmentReportingHelpers(), calls, messages, sandbox, versionChecks, reloads };
}

const PLUGINS = (version) => [
  { Name: 'Segment Reporting', Version: '1.5.0.1' },
  ...(version ? [{ Name: 'Credits Detector', Version: version, ConfigurationFileName: 'EmbyCredits.xml' }] : []),
];

// --- creditsDetectorCall: Success:false must reject ---------------------------

test('creditsDetectorCall rejects on an HTTP-200 body with Success:false', async () => {
  const { h } = load({ 'POST CreditsDetector/ProcessEpisode': { Success: false, Message: 'Item is not an episode' } });
  await assert.rejects(h.creditsDetectorCall('ProcessEpisode', { ItemId: '9' }), /Item is not an episode/);
});

test('creditsDetectorCall resolves on Success:true and on a body without Success', async () => {
  const ok = load({ 'POST CreditsDetector/ProcessEpisode': { Success: true, Message: 'queued' } });
  assert.equal((await ok.h.creditsDetectorCall('ProcessEpisode', { ItemId: '9' })).Message, 'queued');
  const bare = load({ 'POST CreditsDetector/TriggerDetection': '' });
  await bare.h.creditsDetectorCall('TriggerDetection');
});

// --- getCreditsDetectorInfo: version gate ------------------------------------

test('getCreditsDetectorInfo: 2.9.2.2 is available but has no movie support', async () => {
  const { h } = load({ 'GET Plugins': PLUGINS('2.9.2.2') });
  const info = await h.getCreditsDetectorInfo();
  assert.equal(info.available, true);
  assert.equal(info.version, '2.9.2.2');
  assert.equal(info.supportsMovies, false);
});

test('getCreditsDetectorInfo: 2.9.3.3 and later support movies (numeric compare)', async () => {
  for (const v of ['2.9.3.3', '2.9.3.4', '2.9.10.0', '3.0.0.0']) {
    const { h } = load({ 'GET Plugins': PLUGINS(v) });
    assert.equal((await h.getCreditsDetectorInfo()).supportsMovies, true, v);
  }
  const { h } = load({ 'GET Plugins': PLUGINS('2.9.3.2') });
  assert.equal((await h.getCreditsDetectorInfo()).supportsMovies, false);
});

test('getCreditsDetectorInfo: not installed', async () => {
  const { h } = load({ 'GET Plugins': PLUGINS(null) });
  const info = await h.getCreditsDetectorInfo();
  assert.equal(info.available, false);
  assert.equal(info.supportsMovies, false);
});

test('getCreditsDetectorInfo: Plugins list unreadable falls back to the route probe, no movies', async () => {
  const { h } = load({ 'GET Plugins': new Error('403'), 'GET CreditsDetector/GetAllSeries': [] });
  const info = await h.getCreditsDetectorInfo();
  assert.equal(info.available, true);
  assert.equal(info.supportsMovies, false);
});

test('checkCreditsDetector keeps returning a plain boolean', async () => {
  assert.equal(await load({ 'GET Plugins': PLUGINS('2.9.2.2') }).h.checkCreditsDetector(), true);
  assert.equal(await load({ 'GET Plugins': PLUGINS(null) }).h.checkCreditsDetector(), false);
});

// --- detectMovieCredits: one batched DetectMovies call -------------------------

test('detectMovieCredits sends ONE DetectMovies call with all ids as a JSON body', async () => {
  const { h, calls } = load({
    'GET Plugins': PLUGINS('2.9.3.4'),
    'POST CreditsDetector/DetectMovies': { Success: true, Message: 'Movie credits detection started for 2 movie(s)' },
  });
  await h.detectMovieCredits(['139', '140']);
  const posts = calls.filter((c) => c.path === 'CreditsDetector/DetectMovies');
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].body.MovieIds, ['139', '140']);
  assert.equal(posts[0].body.DryRun, false);
});

test('detectMovieCredits rejects when EmbyCredits is too old, without calling it', async () => {
  const { h, calls } = load({ 'GET Plugins': PLUGINS('2.9.2.2') });
  await assert.rejects(h.detectMovieCredits(['139']), /2\.9\.3\.3/);
  assert.equal(calls.filter((c) => c.path.startsWith('CreditsDetector/Detect')).length, 0);
});

test('detectMovieCredits surfaces Success:false (e.g. a run already in progress)', async () => {
  const { h } = load({
    'GET Plugins': PLUGINS('2.9.3.4'),
    'POST CreditsDetector/DetectMovies': { Success: false, Message: 'Movie detection is already running' },
  });
  await assert.rejects(h.detectMovieCredits(['139']), /already running/);
});

// --- bulkDetectCredits: route episodes and movies separately --------------------

test('bulkDetectCredits routes episodes to ProcessEpisode and movies to one DetectMovies', async () => {
  const { h, calls } = load({
    'GET Plugins': PLUGINS('2.9.3.4'),
    'GET Items': { Items: [{ Id: '1', Type: 'Episode' }, { Id: '2', Type: 'Movie' }, { Id: '3', Type: 'Movie' }] },
    'POST CreditsDetector/ProcessEpisode': { Success: true },
    'POST CreditsDetector/DetectMovies': { Success: true },
  });
  const r = await h.bulkDetectCredits(['1', '2', '3']);
  assert.equal(r.succeeded, 3);
  assert.equal(r.failed, 0);
  assert.equal(calls.filter((c) => c.path === 'CreditsDetector/ProcessEpisode').length, 1);
  const dm = calls.filter((c) => c.path === 'CreditsDetector/DetectMovies');
  assert.equal(dm.length, 1);
  assert.deepEqual(dm[0].body.MovieIds, ['2', '3']);
});

test('bulkDetectCredits uses ItemType from row objects without an Items lookup', async () => {
  const { h, calls } = load({
    'GET Plugins': PLUGINS('2.9.3.4'),
    'POST CreditsDetector/DetectMovies': { Success: true },
  });
  const r = await h.bulkDetectCredits([{ ItemId: '2', ItemType: 'Movie', ItemName: 'M' }]);
  assert.equal(r.succeeded, 1);
  assert.equal(calls.filter((c) => c.path === 'Items').length, 0);
});

test('bulkDetectCredits on old EmbyCredits: movies fail with a clear reason, episodes still run', async () => {
  const { h, calls } = load({
    'GET Plugins': PLUGINS('2.9.2.2'),
    'GET Items': { Items: [{ Id: '1', Type: 'Episode' }, { Id: '2', Type: 'Movie' }] },
    'POST CreditsDetector/ProcessEpisode': { Success: true },
  });
  const r = await h.bulkDetectCredits(['1', '2']);
  assert.equal(r.succeeded, 1);
  assert.equal(r.failed, 1);
  assert.match(r.errors.join('\n'), /2\.9\.3\.3/);
  assert.equal(calls.filter((c) => c.path === 'CreditsDetector/DetectMovies').length, 0);
});

test('bulkDetectCredits counts an episode Success:false as a failure (no silent success)', async () => {
  const { h } = load({
    'GET Plugins': PLUGINS('2.9.3.4'),
    'GET Items': { Items: [{ Id: '1', Type: 'Episode' }] },
    'POST CreditsDetector/ProcessEpisode': { Success: false, Message: 'Episode file not found' },
  });
  const r = await h.bulkDetectCredits(['1']);
  assert.equal(r.succeeded, 0);
  assert.equal(r.failed, 1);
  assert.match(r.errors[0], /Episode file not found/);
});

// --- withButtonLoading on span-less buttons ------------------------------------
// The movie "Actions" button is plain text (no <span>); withButtonLoading used to read
// btn.querySelector('span').textContent and threw, so movie Detect Credits crashed before
// reaching EmbyCredits on a 2.9.3.3+ install.

test('withButtonLoading works on a button without a <span> and restores its text', async () => {
  const { h } = load({});
  const btn = { disabled: false, textContent: 'Actions ▼', querySelector: () => null };
  let seen;
  const p = h.withButtonLoading(btn, '...', new Promise((r) => setTimeout(() => { seen = [btn.disabled, btn.textContent]; r('ok'); }, 5)));
  assert.equal(await p, 'ok');
  assert.deepEqual(seen, [true, '...']);
  assert.equal(btn.disabled, false);
  assert.equal(btn.textContent, 'Actions ▼');
});

// --- #257 review fixes ----------------------------------------------------------

// M4: the type lookup itself failing must count every item as failed, never as success.
test('bulkDetectCredits: a failed Items lookup fails every item, nothing is sent', async () => {
  const { h, calls } = load({
    'GET Plugins': PLUGINS('2.9.3.4'),
    'GET Items': new Error('500 Internal Server Error'),
  });
  const r = await h.bulkDetectCredits(['1', '2']);
  assert.equal(r.succeeded, 0);
  assert.equal(r.failed, 2);
  assert.equal(calls.filter((c) => c.path.startsWith('CreditsDetector/')).length, 0);
});

// M2: a failed /Plugins read falls back to the probe, but that answer is not cached.
test('getCreditsDetectorInfo: a /Plugins failure is retried, not pinned for the session', async () => {
  let fail = true;
  const { h, calls } = load({
    'GET Plugins': () => (fail ? Promise.reject(new Error('blip')) : PLUGINS('2.9.3.4')),
    'GET CreditsDetector/GetAllSeries': [],
  });
  const first = await h.getCreditsDetectorInfo();
  assert.equal(first.supportsMovies, false, 'the probe cannot see the version');
  fail = false;
  const second = await h.getCreditsDetectorInfo();
  assert.equal(second.supportsMovies, true);
  assert.equal(second.version, '2.9.3.4');
  assert.equal(calls.filter((c) => c.path === 'Plugins').length, 2);
  await h.getCreditsDetectorInfo();
  assert.equal(calls.filter((c) => c.path === 'Plugins').length, 2, 'a real /Plugins answer IS cached');
});

// #263 review: an id that /Items does not return must not be guessed as an episode.
test('bulkDetectCredits: an id missing from the Items response fails, and nothing is sent for it', async () => {
  const { h, calls } = load({
    'GET Plugins': PLUGINS('2.9.3.4'),
    'GET Items': { Items: [{ Id: '1', Type: 'Episode' }] }, // '2' omitted
    'POST CreditsDetector/ProcessEpisode': { Success: true },
  });
  const r = await h.bulkDetectCredits(['1', '2']);
  assert.equal(r.succeeded, 1);
  assert.equal(r.failed, 1);
  assert.match(r.errors.join('\n'), /2: Emby did not return this item/);
  const sent = calls.filter((c) => c.path.startsWith('CreditsDetector/'));
  assert.equal(sent.length, 1);
  assert.match(sent[0].url, /[?&]ItemId=1(&|$)/);
});

test('bulkDetectCredits: an empty Items response sends nothing at all', async () => {
  const { h, calls } = load({ 'GET Plugins': PLUGINS('2.9.3.4'), 'GET Items': { Items: [] } });
  const r = await h.bulkDetectCredits(['1', '2']);
  assert.equal(r.succeeded, 0);
  assert.equal(r.failed, 2);
  assert.equal(calls.filter((c) => c.path.startsWith('CreditsDetector/')).length, 0);
});

// The fixture must work on a BUILT helpers file too (version stamped in, as CI produces).
// SOURCE may itself be built (minified, already stamped), so stamp only when the placeholder
// is still there, and accept either quoting style.
const STAMPED_VERSION = /SEGMENT_REPORTING_PLUGIN_VERSION\s*=\s*["'](?!__)[^"']+["']/;
function stamped(source) {
  return source.replace(/(["'])__PLUGIN_VERSION__\1/, "'1.5.0.1'");
}

test('the shared fixture answers the load-time version check on a stamped helpers file', async () => {
  const src = stamped(SOURCE);
  assert.match(src, STAMPED_VERSION, 'the input must carry a stamped version');
  const { h, calls, versionChecks, reloads } = load({
    'GET Plugins': PLUGINS('2.9.3.4'),
    'GET Items': { Items: [{ Id: '1', Type: 'Episode' }] },
    'POST CreditsDetector/ProcessEpisode': { Success: true },
  }, src);
  const r = await h.bulkDetectCredits(['1']);
  await new Promise((res) => setTimeout(res, 5));
  assert.equal(r.succeeded, 1);
  assert.equal(versionChecks.length, 1, 'a stamped file checks the version once on load');
  assert.equal(calls.some((c) => c.path === 'segment_reporting/version'), false, 'kept out of calls');
  assert.equal(reloads.length, 0, 'an up-to-date answer must not reload the page');
});

test('an unstamped (source) helpers file makes no version check', async () => {
  if (STAMPED_VERSION.test(SOURCE)) return; // running against a built file: covered above
  const { versionChecks } = load({});
  await new Promise((res) => setTimeout(res, 5));
  assert.equal(versionChecks.length, 0);
});
