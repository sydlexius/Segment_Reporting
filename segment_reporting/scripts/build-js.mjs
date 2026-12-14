/**
 * Build script for JS minification, cache busting, and custom Chart.js bundling.
 *
 * Usage:
 *   node scripts/build-js.mjs minify   - Patch cache tags, minify JS, and patch HTML (backup originals first)
 *   node scripts/build-js.mjs restore  - Restore original JS and HTML files from backup
 *   node scripts/build-js.mjs chart    - Rebuild the custom Chart.js bundle (after a chart.js bump, then commit)
 *
 * Called by MSBuild during Release builds (see .csproj MinifyJS/RestoreJS targets).
 */
import { rollup } from 'rollup';
import resolve from '@rollup/plugin-node-resolve';
import terserPlugin from '@rollup/plugin-terser';
import * as esbuild from 'esbuild';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(__dirname, '..');
const pagesDir = path.join(projectDir, 'Pages');
const backupDir = path.join(projectDir, 'obj', 'js-backup');

// Ledger written by minify (one entry per file, as each is written), removed by restore:
// sha256 of the OUTPUT minify left in Pages/ for that file. A file still matching its entry
// is our output, so its backup holds the source; a file that does not match is a source.
// A second minify before a restore (CI minifies before a Release build that minifies again;
// a failed build skips its restore, #261) must never back up its own output.
const markerPath = path.join(backupDir, '.minified.json');

/** JS files to minify (excludes chart.min.js which is rebuilt from source). */
const CUSTOM_JS_FILES = [
    'segment_dashboard.js',
    'segment_library.js',
    'segment_series.js',
    'segment_custom_query.js',
    'segment_about.js',
    'segment_reporting_helpers.js',
    'segment_settings.js'
];

/** HTML files to patch with cache-busting version tags. */
const HTML_FILES = [
    'segment_dashboard.html',
    'segment_library.html',
    'segment_series.html',
    'segment_settings.html',
    'segment_custom_query.html',
    'segment_about.html'
];

const CHART_OUTPUT = 'segment_reporting_chart.min.js';

/**
 * Read the AssemblyVersion from Properties/AssemblyInfo.cs.
 * Returns the version string, e.g. "1.0.0.0".
 */
function readAssemblyVersion() {
    const assemblyInfo = fs.readFileSync(
        path.join(projectDir, 'Properties', 'AssemblyInfo.cs'), 'utf8'
    );
    // Match only uncommented [assembly: AssemblyVersion("...")] lines (skip // comments)
    const match = assemblyInfo.match(/^\[assembly: AssemblyVersion\("([^"]+)"\)/m);
    if (!match) {
        throw new Error('Could not read AssemblyVersion from Properties/AssemblyInfo.cs');
    }
    return match[1];
}

/**
 * Convert a version string like "1.0.0.0" into a cache tag like "v1_0_0_0".
 * Must match the format used by Plugin.cs at runtime.
 */
function cacheTag(version) {
    return 'v' + version.replace(/\./g, '_');
}

/**
 * Strip any existing version tags (e.g. ".v1_0_1_2") from JS and HTML files.
 * This ensures patching is idempotent — safe even if a previous build's restore failed.
 */
function stripCacheBust() {
    for (const file of CUSTOM_JS_FILES) {
        const filePath = path.join(pagesDir, file);
        let content = fs.readFileSync(filePath, 'utf8');
        content = content.replace(
            /getConfigurationResourceUrl\('([^']+?)\.v\d+_\d+_\d+_\d+\.js'\)/g,
            `getConfigurationResourceUrl('$1.js')`
        );
        writeAtomic(filePath, content);
    }

    for (const file of HTML_FILES) {
        const filePath = path.join(pagesDir, file);
        let content = fs.readFileSync(filePath, 'utf8');
        content = content.replace(
            /data-controller="__plugin\/([^"]+?)\.v\d+_\d+_\d+_\d+\.js"/g,
            `data-controller="__plugin/$1.js"`
        );
        writeAtomic(filePath, content);
    }

    // Restore helpers.js plugin version placeholder
    const helpersPath = path.join(pagesDir, 'segment_reporting_helpers.js');
    let helpersContent = fs.readFileSync(helpersPath, 'utf8');
    helpersContent = helpersContent.replace(
        /SEGMENT_REPORTING_PLUGIN_VERSION = '[^']+'/,
        "SEGMENT_REPORTING_PLUGIN_VERSION = '__PLUGIN_VERSION__'"
    );
    writeAtomic(helpersPath, helpersContent);
}

/**
 * Patch JS and HTML files in-place to add version tags for cache busting.
 * - JS: getConfigurationResourceUrl('file.js') → getConfigurationResourceUrl('file.{tag}.js')
 * - HTML: data-controller="__plugin/file.js" → data-controller="__plugin/file.{tag}.js"
 *
 * Always call stripCacheBust() first to remove stale tags from a previous failed build.
 */
function patchCacheBust(tag, version) {
    // Patch JS files: version all getConfigurationResourceUrl calls
    for (const file of CUSTOM_JS_FILES) {
        const filePath = path.join(pagesDir, file);
        let content = fs.readFileSync(filePath, 'utf8');
        content = content.replace(
            /getConfigurationResourceUrl\('([^']+)\.js'\)/g,
            `getConfigurationResourceUrl('$1.${tag}.js')`
        );
        writeAtomic(filePath, content);
    }

    // Patch HTML files: version data-controller paths
    for (const file of HTML_FILES) {
        const filePath = path.join(pagesDir, file);
        let content = fs.readFileSync(filePath, 'utf8');
        content = content.replace(
            /data-controller="__plugin\/([^"]+)\.js"/g,
            `data-controller="__plugin/$1.${tag}.js"`
        );
        writeAtomic(filePath, content);
    }

    // Patch helpers.js: embed the plugin version for runtime staleness detection
    const helpersPath = path.join(pagesDir, 'segment_reporting_helpers.js');
    let helpersContent = fs.readFileSync(helpersPath, 'utf8');
    helpersContent = helpersContent.replace(
        "'__PLUGIN_VERSION__'",
        `'${version}'`
    );
    writeAtomic(helpersPath, helpersContent);
}

/**
 * Build a custom Chart.js v4 bundle with only the modules this plugin uses.
 * Uses rollup for aggressive tree-shaking and native UMD output.
 * Output is compatible with Emby's AMD require() loader.
 */
async function buildChart() {
    const entryPoint = path.join(__dirname, 'chart-entry.mjs');
    const { version } = JSON.parse(fs.readFileSync(
        path.join(projectDir, 'node_modules', 'chart.js', 'package.json'), 'utf8'
    ));

    const bundle = await rollup({
        input: entryPoint,
        plugins: [resolve(), terserPlugin()],
    });

    const { output } = await bundle.generate({
        format: 'umd',
        name: 'Chart',
        exports: 'default',
        banner: '/*!\n * Chart.js v' + version + ' (custom build - bar charts only)\n * https://www.chartjs.org\n * (c) 2024 Chart.js Contributors\n * Released under the MIT License\n */',
    });

    await bundle.close();

    const code = output[0].code;
    const outPath = path.join(pagesDir, CHART_OUTPUT);
    writeAtomic(outPath, code);

    const sizeKB = (Buffer.byteLength(code, 'utf8') / 1024).toFixed(1);
    console.log('  ' + CHART_OUTPUT + ': Chart.js ' + version + ', ' + sizeKB + ' KB');
}

/**
 * Replace a file atomically (temp file in the same directory, then rename), so an interrupted
 * run leaves either the old content or the new, never a truncated file that matches no ledger
 * hash and would be mistaken for a source (#269 review).
 */
function writeAtomic(filePath, data) {
    const tmp = filePath + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, filePath);
}

function sha256Of(data) {
    return crypto.createHash('sha256').update(data).digest('hex');
}

function sha256(filePath) {
    return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

/**
 * The ledger: { file: [sha256, ...] }, every hash a file may hold that is output this script
 * wrote (normally one; two while a write is in flight, see recordOutput).
 * Missing = no earlier run to recover from. Present but unreadable = STOP: treating it as empty
 * would back up minified output over the preserved sources (#269 review).
 */
function readLedger() {
    if (!fs.existsSync(markerPath)) return {};
    let ledger;
    try {
        ledger = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
    } catch (e) {
        throw new Error('unreadable ' + markerPath + ' (' + e.message + '). Nothing was changed. '
            + 'Restore Pages/ from git (git checkout -- segment_reporting/Pages), then delete obj/js-backup/.');
    }
    if (!ledger || typeof ledger !== 'object' || Array.isArray(ledger)) {
        throw new Error('malformed ' + markerPath + '. Nothing was changed. '
            + 'Restore Pages/ from git (git checkout -- segment_reporting/Pages), then delete obj/js-backup/.');
    }
    return ledger;
}

function saveLedger(ledger) {
    writeAtomic(markerPath, JSON.stringify(ledger, null, 2));
}

/** Record the file's current content as output (after a write that is already done). */
function recordOutput(ledger, file) {
    ledger[file] = [sha256(path.join(pagesDir, file))];
    saveLedger(ledger);
}

/**
 * Replace an output file, journaled: the ledger first lists BOTH the current hash and the
 * intended one, then the file is replaced atomically, then the ledger keeps only the new hash.
 * A stop at any point leaves the file at a hash the ledger lists, so recovery restores it from
 * its backup instead of mistaking it for a source (#269 review).
 */
function writeOutput(ledger, file, data) {
    const filePath = path.join(pagesDir, file);
    const next = sha256Of(data);
    ledger[file] = [...new Set([...(ledger[file] || []), next])];
    saveLedger(ledger);
    if (process.env.BUILD_JS_CRASH_AFTER_JOURNAL && Number(process.env.BUILD_JS_CRASH_AFTER_JOURNAL) === ++journalCount) {
        console.error('  BUILD_JS_CRASH_AFTER_JOURNAL: exiting between the journal and the write');
        process.exit(3);
    }
    writeAtomic(filePath, data);
    ledger[file] = [next];
    saveLedger(ledger);
}
let journalCount = 0;

/**
 * Put Pages/ back to sources, one file at a time, before a new minify:
 * - a file that matches its ledger hash is output this script wrote, so its backup holds the
 *   source: copy the backup back over it.
 * - any other file is a source (new, edited, or restored by hand): leave it; it becomes the
 *   backup below.
 * Judged per file, so editing one page after a failed build never re-backs-up the others'
 * minified output, an interrupted run is recovered file by file, and a version bump between
 * builds is re-stamped from source (#269 review).
 */
function returnOutputsToSources() {
    const ledger = readLedger();
    let recovered = 0;
    for (const file of [...CUSTOM_JS_FILES, ...HTML_FILES]) {
        const filePath = path.join(pagesDir, file);
        const backupPath = path.join(backupDir, file);
        const known = [].concat(ledger[file] || []);
        if (known.length > 0 && fs.existsSync(filePath) && known.includes(sha256(filePath))) {
            if (!fs.existsSync(backupPath)) {
                throw new Error(file + ' is minify output but its backup is missing; restore Pages/ from git.');
            }
            writeAtomic(filePath, fs.readFileSync(backupPath));
            recovered++;
        }
    }
    // Pages/ is all sources now; drop the ledger atomically-safe (a stop before this line just
    // repeats the same idempotent recovery next time).
    fs.rmSync(markerPath, { force: true });
    if (recovered > 0) {
        console.log('  Recovered ' + recovered + ' file(s) left minified by an earlier run.');
    }
}

/**
 * Minify custom JS files and patch all files for cache busting.
 * Originals (JS + HTML) are backed up to obj/js-backup/ for restoration after build.
 */
async function minifyJS() {
    fs.mkdirSync(backupDir, { recursive: true });

    // Pages/ must hold sources before anything is backed up (see returnOutputsToSources).
    returnOutputsToSources();

    // Strip any stale version tags left by a previous failed build before backing up,
    // so backups always contain clean, unversioned source files.
    stripCacheBust();

    // Back up JS and HTML files (all sources now)
    for (const file of [...CUSTOM_JS_FILES, ...HTML_FILES]) {
        const filePath = path.join(pagesDir, file);
        writeAtomic(path.join(backupDir, file), fs.readFileSync(filePath, 'utf8'));
    }

    // Patch cache-busting version tags into JS and HTML files, recording each as output
    const version = readAssemblyVersion();
    const tag = cacheTag(version);
    console.log('  Cache tag: ' + tag + ' (from AssemblyVersion ' + version + ')');
    patchCacheBust(tag, version);
    const ledger = {};
    for (const file of HTML_FILES) recordOutput(ledger, file);

    // Minify JS files (now containing versioned resource URLs)
    let crashCount = 0;
    for (const file of CUSTOM_JS_FILES) {
        const filePath = path.join(pagesDir, file);
        // Patched-but-unminified is output too, so record it before the transform. (A crash in
        // this window is also undone by stripCacheBust, since patching only adds tags; this
        // record keeps the ledger exact rather than relying on that.)
        recordOutput(ledger, file);
        const patched = fs.readFileSync(filePath, 'utf8');

        const result = await esbuild.transform(patched, {
            minify: true,
            target: 'es2015',
        });

        // Test hook (tests/js/build-js-restore.test.mjs): crash with this file patched but not
        // yet minified, once BUILD_JS_CRASH_AT files have reached this point.
        if (process.env.BUILD_JS_CRASH_AT && ++crashCount >= Number(process.env.BUILD_JS_CRASH_AT)) {
            console.error('  BUILD_JS_CRASH_AT: exiting mid-minify');
            process.exit(3);
        }

        writeOutput(ledger, file, result.code);

        const origKB = (Buffer.byteLength(
            fs.readFileSync(path.join(backupDir, file), 'utf8'), 'utf8'
        ) / 1024).toFixed(1);
        const minKB = (Buffer.byteLength(result.code, 'utf8') / 1024).toFixed(1);
        console.log('  ' + file + ': ' + origKB + ' KB -> ' + minKB + ' KB');
    }
}

/** Restore original JS and HTML files from backup (called after build completes). */
function restoreJS() {
    if (!fs.existsSync(backupDir)) {
        console.log('  No backup found, nothing to restore.');
        return;
    }

    let restored = 0;
    for (const file of [...CUSTOM_JS_FILES, ...HTML_FILES]) {
        const backupPath = path.join(backupDir, file);
        if (fs.existsSync(backupPath)) {
            writeAtomic(path.join(pagesDir, file), fs.readFileSync(backupPath));
            restored++;
        }
    }
    fs.rmSync(markerPath, { force: true });
    console.log('  Restored ' + restored + ' files from backup.');
}

// --- Main ---
const mode = process.argv[2];

switch (mode) {
    case 'minify':
        console.log('Minifying JS files...');
        await minifyJS();
        break;

    case 'restore':
        console.log('Restoring JS files...');
        restoreJS();
        break;

    case 'chart':
        console.log('Building custom Chart.js...');
        await buildChart();
        break;

    default:
        console.log('Usage: node scripts/build-js.mjs [minify|restore|chart]');
        process.exit(1);
}
