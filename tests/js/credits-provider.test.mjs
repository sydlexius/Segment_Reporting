// Tests for the credits detection provider switch (#259): EmbyCredits (default) vs
// Emby 4.11+ built-in credits detection. Same vm-sandbox approach as
// credits-detector.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(path.join(here, '../../segment_reporting/Pages/segment_reporting_helpers.js'), 'utf8');

function load(routes, prefs = {}) {
  const calls = [];
  const answer = (method, url, body) => {
    const p = url.replace(/^\/emby\//, '').split('?')[0];
    // A built helpers file checks for stale cached JS on load (only when the plugin version is
    // stamped in). Answer it as up to date and keep it out of `calls`, so these tests behave the
    // same on the source and on a built file (#265 review).
    if (method === 'GET' && p === 'segment_reporting/version') return Promise.resolve({ version: null });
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
    getPublicSystemInfo: () => answer('GET', '/emby/System/Info/Public'),
  };
  const sandbox = {
    ApiClient,
    console: { error() {}, warn() {}, log() {} },
    confirm: () => true,
    document: { querySelector: () => null, createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }) },
    window: {}, sessionStorage: { getItem: () => null, setItem() {} }, localStorage: { getItem: () => null, setItem() {} },
    location: { reload() { throw new Error('tests must never reload'); } }, setTimeout, clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox, { filename: 'segment_reporting_helpers.js' });
  sandbox.segmentReportingShowSuccess = () => {};
  sandbox.segmentReportingShowError = () => {};
  sandbox.segmentReportingShowLoading = () => {};
  sandbox.segmentReportingHideLoading = () => {};
  sandbox.segmentReportingPreferencesCache = prefs; // preload preferences (null = read them)
  return { h: sandbox.getSegmentReportingHelpers(), calls, sandbox };
}

const PLUGINS = (v) => [{ Name: 'Segment Reporting', Version: '1.5.0.1' },
  ...(v ? [{ Name: 'Credits Detector', Version: v, ConfigurationFileName: 'EmbyCredits.xml' }] : [])];
const SERVER = (v) => ({ Version: v });
// Library roots as Emby reports them. Note SR-UAT-Movies is a string prefix of
// SR-UAT-Movies-Indie: matching must be on path segments, not raw prefixes.
const VF = (flag, indieFlag = false, scan = flag) => [
  { ItemId: '7', Name: 'Movies', CollectionType: 'movies', Locations: ['/media/Movies'], LibraryOptions: { EnableCreditsDetection: flag, EnableCreditsDetectionDuringLibraryScan: scan } },
  { ItemId: '9', Name: 'Movies-Indie', CollectionType: 'movies', Locations: ['/media/Movies-Indie'], LibraryOptions: { EnableCreditsDetection: indieFlag, EnableCreditsDetectionDuringLibraryScan: indieFlag } },
];
const ITEMS = (...rows) => ({ Items: rows.map(([Id, Type, Path]) => ({ Id, Type, Path })) });

// --- serverSupportsCreditsDetection -------------------------------------------

test('Emby built-in credits detection needs server 4.11+', async () => {
  for (const [v, want] of [['4.10.1.0', false], ['4.11.0.21', true], ['4.12.0.0', true], ['5.0.0.0', true], ['4.9.5.0', false]]) {
    const { h } = load({ 'GET System/Info/Public': SERVER(v) });
    assert.equal(await h.serverSupportsCreditsDetection(), want, v);
  }
});

// --- getCreditsProvider -------------------------------------------------------

test('provider defaults to EmbyCredits', async () => {
  const { h } = load({ 'GET Plugins': PLUGINS('2.9.3.4'), 'GET System/Info/Public': SERVER('4.11.0.21') }, {});
  const p = await h.getCreditsProvider();
  assert.equal(p.name, 'embycredits');
  assert.equal(p.available, true);
  assert.equal(p.supportsMovies, true);
});

test('provider "emby" on a 4.11 server is available for episodes and movies', async () => {
  const { h } = load({ 'GET Plugins': PLUGINS(null), 'GET System/Info/Public': SERVER('4.11.0.21') },
    { creditsDetectionProvider: 'emby' });
  const p = await h.getCreditsProvider();
  assert.equal(p.name, 'emby');
  assert.equal(p.available, true);
  assert.equal(p.supportsMovies, true);
});

test('provider "emby" on a 4.10 server is unavailable (no silent fallback)', async () => {
  const { h } = load({ 'GET Plugins': PLUGINS('2.9.3.4'), 'GET System/Info/Public': SERVER('4.10.1.0') },
    { creditsDetectionProvider: 'emby' });
  const p = await h.getCreditsProvider();
  assert.equal(p.name, 'emby');
  assert.equal(p.available, false);
  assert.match(p.reason, /4\.11/);
});

// --- Emby provider: detection = item refresh, gated on the library flag --------

test('emby provider refreshes each item when its library has EnableCreditsDetection on', async () => {
  const { h, calls } = load({
    'GET Plugins': PLUGINS(null),
    'GET System/Info/Public': SERVER('4.11.0.21'),
    'GET Library/VirtualFolders': VF(true),
    'GET Items': ITEMS(['139', 'Movie', '/media/Movies/A (2026)/A.mp4'], ['140', 'Movie', '/media/Movies/B (2026)/B.mp4']),
    'POST Items/139/Refresh': '',
    'POST Items/140/Refresh': '',
  }, { creditsDetectionProvider: 'emby' });
  const r = await h.bulkDetectCredits(['139', '140']);
  assert.equal(r.succeeded, 2);
  assert.equal(r.failed, 0);
  const refreshes = calls.filter((c) => /Items\/\d+\/Refresh/.test(c.path));
  assert.equal(refreshes.length, 2);
  assert.match(refreshes[0].url, /MetadataRefreshMode=FullRefresh/);
  assert.match(refreshes[0].url, /ReplaceAllMetadata=false/);
  assert.equal(calls.filter((c) => c.path.startsWith('CreditsDetector/')).length, 0);
});

test('emby provider: library flag off -> failure naming the Emby library setting, no refresh', async () => {
  const { h, calls } = load({
    'GET Plugins': PLUGINS(null),
    'GET System/Info/Public': SERVER('4.11.0.21'),
    'GET Library/VirtualFolders': VF(false),
    'GET Items': ITEMS(['139', 'Movie', '/media/Movies/A (2026)/A.mp4']),
  }, { creditsDetectionProvider: 'emby' });
  const r = await h.bulkDetectCredits(['139']);
  assert.equal(r.succeeded, 0);
  assert.equal(r.failed, 1);
  assert.match(r.errors[0], /credits detection/i);
  assert.match(r.errors[0], /library/i);
  assert.equal(calls.filter((c) => /Refresh/.test(c.path)).length, 0);
});

test('emby provider on a 4.10 server fails every item with the version reason', async () => {
  const { h, calls } = load({
    'GET Plugins': PLUGINS('2.9.3.4'),
    'GET System/Info/Public': SERVER('4.10.1.0'),
  }, { creditsDetectionProvider: 'emby' });
  const r = await h.bulkDetectCredits(['139']);
  assert.equal(r.failed, 1);
  assert.match(r.errors[0], /4\.11/);
  assert.equal(calls.filter((c) => c.path.startsWith('CreditsDetector/') || /Refresh/.test(c.path)).length, 0);
});

test('embycredits provider still routes to EmbyCredits (no Emby refresh)', async () => {
  const { h, calls } = load({
    'GET Plugins': PLUGINS('2.9.3.4'),
    'GET System/Info/Public': SERVER('4.11.0.21'),
    'GET Items': ITEMS(['139', 'Movie', '/media/Movies/A (2026)/A.mp4']),
    'POST CreditsDetector/DetectMovies': { Success: true },
  }, { creditsDetectionProvider: 'embycredits' });
  const r = await h.bulkDetectCredits(['139']);
  assert.equal(r.succeeded, 1);
  assert.equal(calls.filter((c) => /Refresh/.test(c.path)).length, 0);
});

test('detectMovieCredits honors the emby provider too', async () => {
  const { h, calls } = load({
    'GET Plugins': PLUGINS(null),
    'GET System/Info/Public': SERVER('4.11.0.21'),
    'GET Library/VirtualFolders': VF(true),
    'GET Items': ITEMS(['139', 'Movie', '/media/Movies/A (2026)/A.mp4']),
    'POST Items/139/Refresh': '',
  }, { creditsDetectionProvider: 'emby' });
  await h.detectMovieCredits(['139']);
  assert.equal(calls.filter((c) => c.path === 'Items/139/Refresh').length, 1);
});

test('emby provider: library match is by path segment (Movies vs Movies-Indie)', async () => {
  // Flag ON for Movies, OFF for Movies-Indie. An item in Movies-Indie must NOT match the
  // Movies root just because '/media/Movies' is a string prefix of '/media/Movies-Indie'.
  const { h, calls } = load({
    'GET Plugins': PLUGINS(null),
    'GET System/Info/Public': SERVER('4.11.0.21'),
    'GET Library/VirtualFolders': VF(true, false),
    'GET Items': ITEMS(['200', 'Movie', '/media/Movies-Indie/C (2026)/C.mp4']),
  }, { creditsDetectionProvider: 'emby' });
  const r = await h.bulkDetectCredits(['200']);
  assert.equal(r.failed, 1);
  assert.match(r.errors[0], /Movies-Indie/);
  assert.equal(calls.filter((c) => /Refresh/.test(c.path)).length, 0);
});

test('emby provider: item in no known library fails with a clear reason', async () => {
  const { h } = load({
    'GET Plugins': PLUGINS(null),
    'GET System/Info/Public': SERVER('4.11.0.21'),
    'GET Library/VirtualFolders': VF(true),
    'GET Items': ITEMS(['300', 'Movie', '/elsewhere/D.mp4']),
  }, { creditsDetectionProvider: 'emby' });
  const r = await h.bulkDetectCredits(['300']);
  assert.equal(r.failed, 1);
  assert.match(r.errors[0], /library/i);
});

// --- withButtonLoading on span-less buttons ------------------------------------
// The episode/movie "Actions" buttons are plain text (no <span>); withButtonLoading used to
// read btn.querySelector('span').textContent and throw on them.

function fakeButton(withSpan) {
  const span = withSpan ? { textContent: 'Go' } : null;
  return {
    disabled: false,
    textContent: withSpan ? 'Go' : 'Actions ▼',
    querySelector: (sel) => (sel === 'span' ? span : null),
    span,
  };
}

test('withButtonLoading works on a button without a <span> and restores its text', async () => {
  const { h } = load({});
  const btn = fakeButton(false);
  let seenDuring;
  const p = h.withButtonLoading(btn, '...', new Promise((r) => setTimeout(() => { seenDuring = [btn.disabled, btn.textContent]; r('ok'); }, 5)));
  assert.equal(await p, 'ok');
  assert.deepEqual(seenDuring, [true, '...']);
  assert.equal(btn.disabled, false);
  assert.equal(btn.textContent, 'Actions ▼');
});

test('withButtonLoading still uses the <span> when present, and restores on rejection', async () => {
  const { h } = load({});
  const btn = fakeButton(true);
  await assert.rejects(h.withButtonLoading(btn, '...', Promise.reject(new Error('x'))), /x/);
  assert.equal(btn.span.textContent, 'Go');
  assert.equal(btn.disabled, false);
});

test('emby provider: single-movie failure message does not repeat the item name', async () => {
  const { h } = load({
    'GET Plugins': PLUGINS(null),
    'GET System/Info/Public': SERVER('4.11.0.21'),
    'GET Library/VirtualFolders': VF(false),
    'GET Items': { Items: [{ Id: '139', Type: 'Movie', Name: 'Echo', Path: '/media/Movies/Echo/Echo.mp4' }] },
  }, { creditsDetectionProvider: 'emby' });
  await assert.rejects(h.detectMovieCredits(['139']), (e) => {
    assert.match(e.message, /^credits detection is turned off for the "Movies" library/);
    return true;
  });
});

// Verified on Emby 4.11.0.21: with EnableCreditsDetection on but DuringLibraryScan off, a refresh
// returns success and detects nothing. The helper must refuse rather than report a false success.
test('emby provider: detection on but scheduled-task-only library is refused, no refresh sent', async () => {
  const { h, calls } = load({
    'GET Plugins': PLUGINS(null),
    'GET System/Info/Public': SERVER('4.11.0.21'),
    'GET Library/VirtualFolders': VF(true, false, false),
    'GET Items': { Items: [{ Id: '139', Type: 'Movie', Name: 'Echo', Path: '/media/Movies/Echo/Echo.mp4' }] },
  }, { creditsDetectionProvider: 'emby' });
  await assert.rejects(h.detectMovieCredits(['139']), (e) => {
    assert.match(e.message, /only as a scheduled task/);
    assert.match(e.message, /"Movies"/);
    return true;
  });
  assert.equal(calls.filter((c) => /Items\/\d+\/Refresh/.test(c.path)).length, 0);
});

// --- #259 review fixes ---------------------------------------------------------

const LIB = (Name, Locations, on) => ({ ItemId: Name, Name, Locations,
  LibraryOptions: { EnableCreditsDetection: on, EnableCreditsDetectionDuringLibraryScan: on } });
const embyRun = (libs, path, extraRoutes = {}) => {
  const env = load({
    'GET Plugins': PLUGINS(null),
    'GET System/Info/Public': SERVER('4.11.0.21'),
    'GET Library/VirtualFolders': libs,
    'GET Items': { Items: [{ Id: '5', Type: 'Movie', Name: 'A', Path: path }] },
    'POST Items/5/Refresh': {},
    ...extraRoutes,
  }, { creditsDetectionProvider: 'emby' });
  return env;
};
const refreshes = (calls) => calls.filter((c) => /Items\/\d+\/Refresh/.test(c.path)).length;

// I1: an outer library (flags ON) containing a nested library (flags OFF) must not win.
test('nested library folders: the most specific library decides, in either order', async () => {
  for (const libs of [
    [LIB('All', ['/media'], true), LIB('Movies', ['/media/Movies'], false)],
    [LIB('Movies', ['/media/Movies'], false), LIB('All', ['/media'], true)],
  ]) {
    const { h, calls } = embyRun(libs, '/media/Movies/A/A.mkv');
    await assert.rejects(h.detectMovieCredits(['5']), /turned off for the "Movies" library/);
    assert.equal(refreshes(calls), 0, 'no refresh may be sent for a library with detection off');
  }
  // and the reverse: nested library ON, outer OFF -> detection runs
  for (const libs of [
    [LIB('All', ['/media'], false), LIB('Movies', ['/media/Movies'], true)],
    [LIB('Movies', ['/media/Movies'], true), LIB('All', ['/media'], false)],
  ]) {
    const { h, calls } = embyRun(libs, '/media/Movies/A/A.mkv');
    await h.detectMovieCredits(['5']);
    assert.equal(refreshes(calls), 1);
  }
});

test('two libraries sharing the same folder are refused as ambiguous, no refresh', async () => {
  const { h, calls } = embyRun([LIB('One', ['/media/Movies'], true), LIB('Two', ['/media/Movies'], false)], '/media/Movies/A/A.mkv');
  await assert.rejects(h.detectMovieCredits(['5']), /more than one library \(One, Two\)/);
  assert.equal(refreshes(calls), 0);
});

// M3: trailing slash on a Location, and Windows backslash paths (M2: any case).
test('Location with a trailing slash still matches', async () => {
  const { h, calls } = embyRun([LIB('Movies', ['/media/Movies/'], true)], '/media/Movies/A/A.mkv');
  await h.detectMovieCredits(['5']);
  assert.equal(refreshes(calls), 1);
});

test('Windows paths: backslashes and drive-letter case do not matter', async () => {
  const { h, calls } = embyRun([LIB('Movies', ['D:\\Media\\Movies'], true)], 'd:\\media\\movies\\A\\A.mkv');
  await h.detectMovieCredits(['5']);
  assert.equal(refreshes(calls), 1);
});

test('POSIX paths stay case-sensitive', async () => {
  const { h, calls } = embyRun([LIB('Movies', ['/media/Movies'], true)], '/media/movies/A/A.mkv');
  await assert.rejects(h.detectMovieCredits(['5']), /could not find this item's library/);
  assert.equal(refreshes(calls), 0);
});

// M1: a failed version read must not be cached as "older than 4.11".
test('server version: a failed lookup is retried, not cached', async () => {
  let fail = true;
  const { h, calls } = load({
    'GET System/Info/Public': () => (fail ? Promise.reject(new Error('blip')) : SERVER('4.11.0.21')),
  });
  assert.equal(await h.serverSupportsCreditsDetection(), false);
  fail = false;
  assert.equal(await h.serverSupportsCreditsDetection(), true);
  assert.equal(calls.length, 2);
});

// #265 review: a failed preferences read must not pick a detector for the user.
test('unreadable preferences: no detector is used, and the reason says why', async () => {
  const { h, calls } = load({
    'GET segment_reporting/preferences': new Error('network down'),
    'GET Plugins': PLUGINS('2.9.3.4'),
  }, null);
  const p = await h.getCreditsProvider();
  assert.equal(p.available, false);
  assert.equal(p.name, null);
  assert.match(p.reason, /settings could not be read/);
  assert.equal(calls.some((c) => c.path === 'Plugins'), false, 'must not fall back to probing EmbyCredits');
});

test('unreadable preferences are retried on the next call', async () => {
  let fail = true;
  const { h } = load({
    'GET segment_reporting/preferences': () => (fail ? Promise.reject(new Error('blip')) : { creditsDetectionProvider: 'emby' }),
    'GET System/Info/Public': SERVER('4.11.0.21'),
  }, null);
  assert.equal((await h.getCreditsProvider()).available, false);
  fail = false;
  const p = await h.getCreditsProvider();
  assert.equal(p.name, 'emby');
  assert.equal(p.available, true);
});

// #265 review: "could not read the version" is not "older than 4.11".
test('server version lookup failure is reported as unknown, not too old', async () => {
  const { h } = load({ 'GET System/Info/Public': new Error('blip') }, { creditsDetectionProvider: 'emby' });
  const s = await h.getServerCreditsSupport();
  assert.deepEqual({ ok: s.ok, known: s.known }, { ok: false, known: false });
  const p = await h.getCreditsProvider();
  assert.equal(p.available, false);
  assert.match(p.reason, /could not be read/);
  assert.doesNotMatch(p.reason, /4\.11/);
});

test('an old server is reported as known and too old', async () => {
  const { h } = load({ 'GET System/Info/Public': SERVER('4.10.1.0') });
  const s = await h.getServerCreditsSupport();
  assert.deepEqual({ ok: s.ok, known: s.known }, { ok: false, known: true });
});

// #265 review: the movie step of a run confirmed for EmbyCredits must stay on EmbyCredits, even
// if the saved provider changes while the confirm dialog is open (no second provider lookup).
test('a run confirmed for EmbyCredits sends movies to EmbyCredits, never to Emby', async () => {
  const { h, calls, sandbox } = load({
    'GET Plugins': PLUGINS('2.9.3.4'),
    'GET System/Info/Public': SERVER('4.11.0.21'),
    'GET Library/VirtualFolders': VF(true),
    'GET Items': ITEMS(['139', 'Movie', '/media/Movies/A (2026)/A.mp4']),
    'POST CreditsDetector/DetectMovies': { Success: true },
    'POST Items/139/Refresh': '',
  }, { creditsDetectionProvider: 'embycredits' });
  sandbox.confirm = () => {
    sandbox.segmentReportingPreferencesCache = { creditsDetectionProvider: 'emby' };
    return true;
  };
  const r = await h.bulkDetectCredits(['139']);
  assert.equal(r.succeeded, 1);
  assert.equal(calls.filter((c) => c.path === 'CreditsDetector/DetectMovies').length, 1);
  assert.equal(calls.filter((c) => /Refresh/.test(c.path)).length, 0, 'must not switch to Emby mid-run');
});

// #265 review (round 2): the detection entry points themselves must refuse when the detector is
// unknown or unavailable, and send nothing to any detector.
const DETECTOR_CALLS = (calls) => calls.filter((c) => c.path.startsWith('CreditsDetector/') || /Refresh/.test(c.path));

test('unreadable preferences: bulk detect sends nothing to any detector', async () => {
  let confirmed = 0;
  const { h, calls, sandbox } = load({
    'GET segment_reporting/preferences': new Error('network down'),
    'GET Plugins': PLUGINS('2.9.3.4'),
    'GET System/Info/Public': SERVER('4.11.0.21'),
    'GET Items': ITEMS(['139', 'Movie', '/media/Movies/A (2026)/A.mp4']),
    'POST CreditsDetector/DetectMovies': { Success: true },
  }, null);
  sandbox.confirm = () => { confirmed++; return true; };
  const r = await h.bulkDetectCredits(['139']);
  assert.equal(r.succeeded, 0);
  assert.equal(r.failed, 1);
  assert.match(r.errors[0], /settings could not be read/);
  assert.equal(confirmed, 0, 'no confirm offering a detector that will not be used');
  assert.equal(DETECTOR_CALLS(calls).length, 0);
});

test('unreadable preferences: single movie detect refuses and sends nothing', async () => {
  const { h, calls } = load({
    'GET segment_reporting/preferences': new Error('network down'),
    'GET Plugins': PLUGINS('2.9.3.4'),
    'POST CreditsDetector/DetectMovies': { Success: true },
  }, null);
  await assert.rejects(h.detectMovieCredits(['139']), /settings could not be read/);
  assert.equal(DETECTOR_CALLS(calls).length, 0);
});

test('emby chosen but server version unreadable: detect refuses with the unknown-version reason', async () => {
  const { h, calls } = load({
    'GET System/Info/Public': new Error('blip'),
    'GET Plugins': PLUGINS('2.9.3.4'),
    'POST CreditsDetector/DetectMovies': { Success: true },
  }, { creditsDetectionProvider: 'emby' });
  await assert.rejects(h.detectMovieCredits(['139']), /could not be read/);
  const r = await h.bulkDetectCredits(['139']);
  assert.equal(r.failed, 1);
  assert.doesNotMatch(r.errors[0], /4\.11/);
  assert.equal(DETECTOR_CALLS(calls).length, 0, 'never falls back to EmbyCredits');
});

test('server info without a Version is unknown and not cached', async () => {
  let info = {};
  const { h, calls } = load({ 'GET System/Info/Public': () => info });
  assert.deepEqual(JSON.parse(JSON.stringify(await h.getServerCreditsSupport())), { ok: false, known: false });
  info = SERVER('4.11.0.21');
  assert.deepEqual(JSON.parse(JSON.stringify(await h.getServerCreditsSupport())), { ok: true, known: true });
  assert.equal(calls.length, 2, 'the Version-less answer must not be cached');
});
