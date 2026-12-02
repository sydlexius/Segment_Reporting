/*
Copyright(C) 2026

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program. If not, see<http://www.gnu.org/licenses/>.
*/

function segmentReportingTicksToTime(ticks) {
    if (!ticks || ticks === 0) {
        return '--:--:--.---';
    }

    var milliseconds = Math.floor(ticks / 10000);
    var seconds = Math.floor(milliseconds / 1000);
    var minutes = Math.floor(seconds / 60);
    var hours = Math.floor(minutes / 60);

    seconds = seconds % 60;
    minutes = minutes % 60;
    milliseconds = milliseconds % 1000;

    return segmentReportingPad(hours, 2) + ':' +
           segmentReportingPad(minutes, 2) + ':' +
           segmentReportingPad(seconds, 2) + '.' +
           segmentReportingPad(milliseconds, 3);
}

function segmentReportingTimeToTicks(timeStr) {
    if (!timeStr || timeStr === '--:--:--.---') {
        return 0;
    }

    var parts = timeStr.split(':');
    if (parts.length !== 3) {
        return 0;
    }

    var hours = parseInt(parts[0], 10) || 0;
    var minutes = parseInt(parts[1], 10) || 0;
    var secondsAndMs = parts[2].split('.');
    var seconds = parseInt(secondsAndMs[0], 10) || 0;
    var milliseconds = parseInt(secondsAndMs[1], 10) || 0;

    var totalMilliseconds = (hours * 3600 + minutes * 60 + seconds) * 1000 + milliseconds;
    return totalMilliseconds * 10000;
}

function segmentReportingPad(num, size) {
    var s = num.toString();
    while (s.length < size) {
        s = '0' + s;
    }
    return s;
}

function segmentReportingPercentage(part, total) {
    if (!total || total === 0) {
        return '0.0%';
    }
    return ((part / total) * 100).toFixed(1) + '%';
}

function segmentReportingRelativeTime(dateStr) {
    if (!dateStr) {
        return 'Never';
    }

    var date = new Date(dateStr);
    var now = new Date();
    var diffMs = now - date;
    var diffSecs = Math.floor(diffMs / 1000);
    var diffMins = Math.floor(diffSecs / 60);
    var diffHours = Math.floor(diffMins / 60);
    var diffDays = Math.floor(diffHours / 24);

    if (diffSecs < 60) {
        return 'Just now';
    } else if (diffMins < 60) {
        return diffMins + ' minute' + (diffMins === 1 ? '' : 's') + ' ago';
    } else if (diffHours < 24) {
        return diffHours + ' hour' + (diffHours === 1 ? '' : 's') + ' ago';
    } else {
        return diffDays + ' day' + (diffDays === 1 ? '' : 's') + ' ago';
    }
}

function segmentReportingNavigate(page, params) {
    var url = 'configurationpage?name=' + page;

    // Encode params directly in the URL so browser back/forward preserves them
    if (params && Object.keys(params).length > 0) {
        var keys = Object.keys(params);
        for (var i = 0; i < keys.length; i++) {
            if (params[keys[i]] != null) {
                url += '&' + encodeURIComponent(keys[i]) + '=' + encodeURIComponent(params[keys[i]]);
            }
        }
    }

    var knownPages = ['segment_dashboard', 'segment_library', 'segment_series', 'segment_settings', 'segment_custom_query', 'segment_about'];
    if (knownPages.indexOf(page) >= 0) {
        Dashboard.navigate(url);
        return;
    }

    var checkUrl = ApiClient.getUrl('web/' + url);
    var xhr = new XMLHttpRequest();
    xhr.open('HEAD', checkUrl, true);
    xhr.onload = function () {
        if (xhr.status === 200) {
            Dashboard.navigate(url);
        } else {
            Dashboard.alert({
                message: 'The ' + page + ' page is not yet available.',
                title: 'Not Implemented'
            });
        }
    };
    xhr.onerror = function () {
        Dashboard.alert({
            message: 'The ' + page + ' page is not yet available.',
            title: 'Not Implemented'
        });
    };
    xhr.send();
}

function segmentReportingGetQueryParam(name) {
    // Check URL search params (standard routing)
    var value = new URLSearchParams(window.location.search).get(name);
    if (value) return value;

    // Check hash-based routing (Emby may use #!/path?params format)
    var hash = window.location.hash || '';
    var qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
        value = new URLSearchParams(hash.substring(qIdx)).get(name);
        if (value) return value;
    }

    return null;
}

function segmentReportingApiCall(endpoint, method, data) {
    method = method || 'GET';
    var url = ApiClient.getUrl('segment_reporting/' + endpoint);

    if (method === 'GET') {
        return ApiClient.getJSON(url);
    } else {
        return ApiClient.ajax({
            type: method,
            url: url,
            data: data,
            dataType: 'json',
            contentType: 'application/json'
        });
    }
}

// Single-item write (update_segment / delete_segment). The API reports a refused write as HTTP
// 200 with { error }, so this turns that body into a rejection carrying the server's message;
// otherwise callers would announce success for a write that never happened (#260).
function segmentReportingApiWrite(endpoint, data) {
    return segmentReportingApiCall(endpoint, 'POST', data).then(function (result) {
        if (result && result.error) {
            throw new Error(result.error);
        }
        return result;
    });
}

function segmentReportingShowLoading() {
    Dashboard.showLoadingMsg();
}

function segmentReportingHideLoading() {
    Dashboard.hideLoadingMsg();
}

function segmentReportingShowError(message) {
    Dashboard.alert({
        message: message,
        title: 'Error'
    });
}

function segmentReportingShowSuccess(message) {
    Dashboard.alert({
        message: message,
        title: 'Success'
    });
}

function segmentReportingLaunchPlayback(itemId, positionTicks) {
    if (!itemId) {
        return;
    }
    if (!positionTicks || positionTicks === 0) {
        return;
    }

    require(['playbackManager'], function (playbackManager) {
        ApiClient.getItem(ApiClient.getCurrentUserId(), itemId).then(function (item) {
            playbackManager.play({
                items: [item],
                startPositionTicks: positionTicks
            });
        }).catch(function (error) {
            console.error('Playback launch failed:', error);
            require(['toast'], function (toast) {
                toast({ type: 'error', text: 'Failed to start playback' });
            });
        });
    });
}

function segmentReportingRgbToHex(r, g, b) {
    return '#' + [r, g, b].map(function (x) {
        var hex = x.toString(16);
        return hex.length === 1 ? '0' + hex : hex;
    }).join('');
}

function segmentReportingHexToRgb(hex) {
    var result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16)
    } : { r: 82, g: 181, b: 75 };
}

function segmentReportingRgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;

    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var h, s, l = (max + min) / 2;

    if (max === min) {
        h = s = 0;
    } else {
        var d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

        switch (max) {
            case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
            case g: h = ((b - r) / d + 2) / 6; break;
            case b: h = ((r - g) / d + 4) / 6; break;
        }
    }

    return {
        h: Math.round(h * 360),
        s: Math.round(s * 100),
        l: Math.round(l * 100)
    };
}

function segmentReportingHslToRgb(h, s, l) {
    h /= 360;
    s /= 100;
    l /= 100;

    var r, g, b;

    if (s === 0) {
        r = g = b = l;
    } else {
        var hue2rgb = function (p, q, t) {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1/6) return p + (q - p) * 6 * t;
            if (t < 1/2) return q;
            if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
            return p;
        };

        var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        var p = 2 * l - q;

        r = hue2rgb(p, q, h + 1/3);
        g = hue2rgb(p, q, h);
        b = hue2rgb(p, q, h - 1/3);
    }

    return {
        r: Math.round(r * 255),
        g: Math.round(g * 255),
        b: Math.round(b * 255)
    };
}

function segmentReportingHslToHexString(h, s, l) {
    var rgb = segmentReportingHslToRgb(h, s, l);
    return segmentReportingRgbToHex(rgb.r, rgb.g, rgb.b);
}

function segmentReportingDetectAccentColor(view) {
    var submitBtn = view.querySelector('.button-submit, .raised.button-submit');

    if (submitBtn) {
        var bgColor = getComputedStyle(submitBtn).backgroundColor;
        if (bgColor && bgColor.indexOf('rgb') === 0) {
            var rgbMatch = bgColor.match(/\d+/g);
            if (rgbMatch && rgbMatch.length >= 3) {
                var r = parseInt(rgbMatch[0], 10);
                var g = parseInt(rgbMatch[1], 10);
                var b = parseInt(rgbMatch[2], 10);
                return segmentReportingRgbToHex(r, g, b);
            }
        }
    }

    return '#52b54b';
}

// Chart color palettes sourced from https://coolors.co
var segmentReportingChartPalettes = [
    { name: 'Green (Default)',  accent: '#4CAF50', hue: 122, both: { light: '#087f23', dark: '#4caf50' }, intro: { light: '#003366', dark: '#2196f3' }, credits: { light: '#0069c0', dark: '#f26419' }, none: '#d90429' },
    { name: 'Blue',             accent: '#2196F3', hue: 207, both: { light: '#0061b0', dark: '#2196f3' }, intro: { light: '#1e88e5', dark: '#187ec7' }, credits: { light: '#151e2b', dark: '#bbdefb' }, none: '#d90429' },
    { name: 'Red',              accent: '#F44336', hue:   4, both: '#1565c0', intro: { light: '#ad1457', dark: '#ff9800' }, credits: { light: '#00796b', dark: '#8bc34a' }, none: '#d90429' },
    { name: 'Pink',             accent: '#F200A1', hue: 320, both: { light: '#e0115f', dark: '#fc0fc0' }, intro: { light: '#ff69b4', dark: '#ff66cc' }, credits: { light: '#ff0090', dark: '#ffa6c9' }, none: '#d90429' },
    { name: 'Purple',           accent: '#683AB7', hue: 271, both: { light: '#5b21b6', dark: '#a78bfa' }, intro: { light: '#b5179e', dark: '#f472b6' }, credits: { light: '#0e7490', dark: '#22d3ee' }, none: '#d90429' }
];

function segmentReportingGetPaletteByName(name) {
    var lower = name.toLowerCase();
    for (var i = 0; i < segmentReportingChartPalettes.length; i++) {
        if (segmentReportingChartPalettes[i].name.toLowerCase() === lower) {
            return segmentReportingFormatPalette(segmentReportingChartPalettes[i]);
        }
    }
    return segmentReportingFormatPalette(segmentReportingChartPalettes[0]);
}

function segmentReportingFormatPalette(entry) {
    return {
        name: entry.name,
        bothSegments: entry.both,
        introOnly: entry.intro,
        creditsOnly: entry.credits,
        noSegments: entry.none
    };
}

function segmentReportingGenerateChartPalette(accentHex) {
    var rgb = segmentReportingHexToRgb(accentHex);
    var hsl = segmentReportingRgbToHsl(rgb.r, rgb.g, rgb.b);
    var h = hsl.h;

    var best = segmentReportingChartPalettes[0];
    var bestDist = 360;
    for (var i = 0; i < segmentReportingChartPalettes.length; i++) {
        var d = Math.abs(h - segmentReportingChartPalettes[i].hue);
        if (d > 180) d = 360 - d;
        if (d < bestDist) { bestDist = d; best = segmentReportingChartPalettes[i]; }
    }

    return segmentReportingFormatPalette(best);
}

function segmentReportingEscHtml(s) {
    if (!s) return '';
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function segmentReportingGetThemeColors(view) {
    var accentColor = segmentReportingDetectAccentColor(view);
    var palette;
    var prefs = segmentReportingPreferencesCache;

    if (prefs && prefs.chartPalette && prefs.chartPalette !== 'auto') {
        if (prefs.chartPalette === 'custom') {
            palette = {
                name: 'Custom',
                bothSegments: prefs.customColorBoth || '#003366',
                introOnly: prefs.customColorIntro || '#87CEEB',
                creditsOnly: prefs.customColorCredits || '#F5F5DC',
                noSegments: prefs.customColorNone || '#d90429'
            };
        } else {
            palette = segmentReportingGetPaletteByName(prefs.chartPalette);
        }
    } else {
        palette = segmentReportingGenerateChartPalette(accentColor);
    }

    var isLight = segmentReportingIsLightTheme(view);
    palette.bothSegments = segmentReportingResolveColor(palette.bothSegments, isLight);
    palette.introOnly = segmentReportingResolveColor(palette.introOnly, isLight);
    palette.creditsOnly = segmentReportingResolveColor(palette.creditsOnly, isLight);
    palette.noSegments = segmentReportingResolveColor(palette.noSegments, isLight);

    var textColor = getComputedStyle(view).color || '#fff';

    return {
        accent: accentColor,
        text: textColor,
        chart: palette,
        cardBackground: 'rgba(128, 128, 128, 0.1)',
        hoverBackground: 'rgba(128, 128, 128, 0.15)',
        gridColor: '#99999944'
    };
}

function segmentReportingFormatBytes(bytes) {
    if (!bytes || bytes === 0) return '0 B';
    var units = ['B', 'KB', 'MB', 'GB'];
    var i = 0;
    var value = bytes;
    while (value >= 1024 && i < units.length - 1) {
        value /= 1024;
        i++;
    }
    return value.toFixed(i === 0 ? 0 : 1) + ' ' + units[i];
}

function segmentReportingFormatDuration(ms) {
    if (!ms || ms === 0) return '-';
    if (ms < 1000) return ms + 'ms';
    return (ms / 1000).toFixed(1) + 's';
}

function segmentReportingRenderTimestamp(ticks, itemId) {
    var display = segmentReportingTicksToTime(ticks);
    if (!ticks || ticks === 0) {
        return display;
    }
    return '<a href="#" class="timestamp-link" data-ticks="' + ticks + '" data-item-id="' + segmentReportingEscHtml(itemId) + '" ' +
           'title="Click to play at ' + display + '" ' +
           'style="color: inherit; text-decoration: none; border-bottom: 1px dotted currentColor; cursor: pointer;">' +
           display + '</a>';
}

// Server capabilities from plugin_info (#260). creditsEnd: the server is Emby 4.11+ and the
// plugin caches CreditsEnd markers. Cached for the page session; a failed lookup is logged and
// reported as "no capabilities" (columns stay hidden) rather than breaking the page.
var segmentReportingCapabilitiesPromise = null;

function segmentReportingGetCapabilities() {
    if (!segmentReportingCapabilitiesPromise) {
        segmentReportingCapabilitiesPromise = segmentReportingApiCall('plugin_info', 'GET').then(function (info) {
            var caps = (info && info.capabilities) || {};
            return { creditsEnd: caps.creditsEnd === true };
        }, function (err) {
            console.error('Segment Reporting: plugin_info capabilities lookup failed', err);
            segmentReportingCapabilitiesPromise = null;
            return { creditsEnd: false };
        });
    }
    return segmentReportingCapabilitiesPromise;
}

function segmentReportingApiCallWithLoading(endpoint, method, data) {
    segmentReportingShowLoading();
    return segmentReportingApiCall(endpoint, method, data)
        .then(function (result) { segmentReportingHideLoading(); return result; })
        .catch(function (err) { segmentReportingShowError(err.message || 'Request failed'); segmentReportingHideLoading(); throw err; });
}

function segmentReportingAttachHoverEffect(element, hoverBg, normalBg) {
    element.addEventListener('mouseenter', function () { this.style.backgroundColor = hoverBg || 'rgba(128,128,128,0.15)'; });
    element.addEventListener('mouseleave', function () { this.style.backgroundColor = normalBg || ''; });
}

function segmentReportingCreateEmptyRow(message, colspan) {
    var row = document.createElement('tr');
    row.innerHTML = '<td colspan="' + colspan + '" style="text-align:center;padding:2em;">' + segmentReportingEscHtml(message) + '</td>';
    return row;
}

function segmentReportingRegisterChartCleanup(view, getChart, setChart) {
    ['viewhide', 'viewdestroy'].forEach(function (evt) {
        view.addEventListener(evt, function () {
            var c = getChart();
            if (c) { c.destroy(); setChart(null); }
        });
    });
}

// ── EmbyCredits ("Credits Detector") integration ──
//
// EmbyCredits answers most failures with HTTP 200 and a { Success: false, Message } body,
// so every call goes through segmentReportingCheckCreditsDetectorResult to turn that into a
// rejection. Movies need EmbyCredits 2.9.3.3+: its ProcessEpisode endpoint rejects movies
// ("Item is not an episode"); 2.9.3.3 added a separate, batched DetectMovies endpoint.

var SEGMENT_REPORTING_EMBYCREDITS_MOVIES_MIN = '2.9.3.3';
var segmentReportingCreditsDetectorInfoPromise = null;

function segmentReportingCompareVersions(a, b) {
    var pa = String(a || '').split('.');
    var pb = String(b || '').split('.');
    var n = Math.max(pa.length, pb.length);
    for (var i = 0; i < n; i++) {
        var x = parseInt(pa[i], 10) || 0;
        var y = parseInt(pb[i], 10) || 0;
        if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
}

function segmentReportingCheckCreditsDetectorResult(result) {
    if (result && typeof result === 'object' && result.Success === false) {
        throw new Error(result.Message || 'EmbyCredits reported a failure');
    }
    return result;
}

// Resolves { available, version, supportsMovies }. Cached for the page lifetime.
// Reads the installed plugin list for the version; if that is not readable, falls back to
// probing an EmbyCredits route (available, version unknown, movies treated as unsupported).
function segmentReportingGetCreditsDetectorInfo() {
    if (segmentReportingCreditsDetectorInfoPromise) {
        return segmentReportingCreditsDetectorInfoPromise;
    }

    function probe() {
        var url = ApiClient.getUrl('CreditsDetector/GetAllSeries');
        return ApiClient.ajax({ type: 'GET', url: url, dataType: 'json' })
            .then(function () { return { available: true, version: null, supportsMovies: false }; })
            .catch(function () { return { available: false, version: null, supportsMovies: false }; });
    }

    // Only a real /Plugins answer is final. The probe fallback cannot see the version, so it
    // is never cached: one failed /Plugins read must not pin "no movie support" (or "not
    // installed") for the whole page session.
    function uncached(info) {
        segmentReportingCreditsDetectorInfoPromise = null;
        return info;
    }

    segmentReportingCreditsDetectorInfoPromise = ApiClient.getJSON(ApiClient.getUrl('Plugins'))
        .then(function (plugins) {
            var match = (plugins || []).filter(function (p) {
                return p && (p.ConfigurationFileName === 'EmbyCredits.xml' || p.Name === 'Credits Detector');
            })[0];
            if (!match) {
                return { available: false, version: null, supportsMovies: false };
            }
            return {
                available: true,
                version: match.Version || null,
                supportsMovies: !!match.Version &&
                    segmentReportingCompareVersions(match.Version, SEGMENT_REPORTING_EMBYCREDITS_MOVIES_MIN) >= 0
            };
        })
        .catch(function (err) {
            console.error('Segment Reporting: /Plugins lookup failed, probing EmbyCredits instead', err);
            return probe().then(uncached);
        });

    return segmentReportingCreditsDetectorInfoPromise;
}

function segmentReportingCheckCreditsDetector() {
    return segmentReportingGetCreditsDetectorInfo().then(function (info) { return info.available; });
}

function segmentReportingCreditsDetectorCall(endpoint, queryParams) {
    var url = ApiClient.getUrl('CreditsDetector/' + endpoint, queryParams || {});
    return ApiClient.ajax({ type: 'POST', url: url, dataType: 'json' })
        .then(segmentReportingCheckCreditsDetectorResult);
}

function segmentReportingMoviesUnsupportedMessage(info) {
    return 'Movie credits detection needs EmbyCredits ' + SEGMENT_REPORTING_EMBYCREDITS_MOVIES_MIN +
        ' or newer' + (info && info.version ? ' (installed: ' + info.version + ')' : '') + '.';
}

// Starts ONE EmbyCredits movie run for all ids. EmbyCredits refuses a second movie run while
// one is in progress, so movies must never be sent one call per item.
function segmentReportingDetectMovieCredits(movieIds) {
    return segmentReportingGetCreditsProvider().then(function (provider) {
        // An unavailable or unknown detector refuses with its own reason; it never falls through to
        // another detector (#265 review).
        if (!provider.available) {
            throw new Error(provider.reason || 'Credits detection is not available.');
        }
        if (provider.name === 'emby') {
            return segmentReportingEmbyDetectCredits(movieIds).then(function (r) {
                if (r.failed > 0) {
                    // One movie: the caller names it, so throw the bare reason; several: keep labels.
                    throw new Error(movieIds.length === 1 ? r.reasons[0] : r.errors.join('\n'));
                }
                return r;
            });
        }
        return segmentReportingDetectMovieCreditsViaEmbyCredits(movieIds);
    });
}

function segmentReportingDetectMovieCreditsViaEmbyCredits(movieIds) {
    return segmentReportingGetCreditsDetectorInfo().then(function (info) {
        if (!info.supportsMovies) {
            throw new Error(segmentReportingMoviesUnsupportedMessage(info));
        }
        return ApiClient.ajax({
            type: 'POST',
            url: ApiClient.getUrl('CreditsDetector/DetectMovies'),
            contentType: 'application/json',
            dataType: 'json',
            data: JSON.stringify({
                MovieIds: movieIds.map(String),
                LibraryId: null,
                DryRun: false,
                Debug: false,
                SkipExistingMarkers: false,
                IgnoreFailureMarkers: false
            })
        }).then(segmentReportingCheckCreditsDetectorResult);
    });
}

// ── Credits detection provider (#259) ──
//
// 'embycredits' (default): the EmbyCredits plugin (above).
// 'emby': Emby's built-in credits detection (server 4.11+). Emby has no detection endpoint.
// A metadata refresh runs detection only when the library has BOTH EnableCreditsDetection and
// EnableCreditsDetectionDuringLibraryScan on (verified on 4.11.0.21: either flag alone, the
// refresh succeeds and detects nothing; EnableCreditsDetection alone means "scheduled task
// only"). So "detect" here means: check both library flags, then refresh the item.

var SEGMENT_REPORTING_EMBY_CREDITS_MIN_SERVER = '4.11.0.0';
var segmentReportingServerCreditsPromise = null;

// Resolves { ok, known }: known=false means the version could not be read (not "too old").
function segmentReportingGetServerCreditsSupport() {
    if (!segmentReportingServerCreditsPromise) {
        segmentReportingServerCreditsPromise = Promise.resolve()
            .then(function () { return ApiClient.getPublicSystemInfo(); })
            .then(function (info) {
                if (!info || !info.Version) {
                    // No version in the answer is not an answer either (#265 review): report it as
                    // unknown and do not cache it.
                    console.error('Segment Reporting: server info has no Version', info);
                    segmentReportingServerCreditsPromise = null;
                    return { ok: false, known: false };
                }
                return {
                    known: true,
                    ok: segmentReportingCompareVersions(info.Version, SEGMENT_REPORTING_EMBY_CREDITS_MIN_SERVER) >= 0
                };
            })
            .catch(function (err) {
                // A failed read is not an answer: do not cache it, or one network blip pins
                // "older than 4.11" for the whole page session.
                console.error('Segment Reporting: server version lookup failed', err);
                segmentReportingServerCreditsPromise = null;
                return { ok: false, known: false };
            });
    }
    return segmentReportingServerCreditsPromise;
}

function segmentReportingServerSupportsCreditsDetection() {
    return segmentReportingGetServerCreditsSupport().then(function (s) { return s.ok; });
}

// Resolves { name, available, supportsMovies, reason }. A provider that is selected but not
// usable stays selected and reports why: detection must not silently switch providers.
function segmentReportingGetCreditsProvider() {
    return segmentReportingLoadPreferences().then(function () {
        if (segmentReportingPreferencesLoadFailed) {
            // The saved choice is unknown: never fall back to a default detector (#265 review).
            return {
                name: null,
                available: false,
                supportsMovies: false,
                reason: 'Your Segment Reporting settings could not be read, so the selected credits detector is unknown. Reload the page and try again.'
            };
        }
        var name = segmentReportingGetPreference('creditsDetectionProvider') === 'emby' ? 'emby' : 'embycredits';
        if (name === 'emby') {
            return segmentReportingGetServerCreditsSupport().then(function (s) {
                return {
                    name: 'emby',
                    available: s.ok,
                    supportsMovies: s.ok,
                    reason: s.ok ? null : (s.known
                        ? 'Emby built-in credits detection needs Emby Server 4.11 or newer.'
                        : 'The Emby server version could not be read. Reload the page and try again.')
                };
            });
        }
        return segmentReportingGetCreditsDetectorInfo().then(function (info) {
            return {
                name: 'embycredits',
                available: info.available,
                supportsMovies: info.supportsMovies,
                reason: info.available ? null : 'The EmbyCredits plugin is not installed.'
            };
        });
    });
}

// Length of the matched root when itemPath sits under root (per path segment), else 0.
// Windows-style paths (drive letter or backslash) compare case-insensitively, as the file
// system does; POSIX paths stay case-sensitive (/media/movies and /media/Movies can differ).
function segmentReportingPathMatchLength(itemPath, root) {
    if (!itemPath || !root) return 0;
    var raw = String(itemPath) + '|' + String(root);
    var windows = raw.indexOf('\\') >= 0 || /(^|\|)[A-Za-z]:/.test(raw);
    var p = String(itemPath).replace(/\\/g, '/');
    var r = String(root).replace(/\\/g, '/').replace(/\/+$/, '');
    if (!r) return 0;
    if (windows) { p = p.toLowerCase(); r = r.toLowerCase(); }
    return (p === r || p.indexOf(r + '/') === 0) ? r.length : 0;
}

function segmentReportingPathUnder(itemPath, root) {
    return segmentReportingPathMatchLength(itemPath, root) > 0;
}

// The item's library: the one whose Location matches the item's path MOST specifically, so a
// library nested inside another's folder wins over the outer one (#259 review). Two different
// libraries sharing that same deepest Location is ambiguous: returns { ambiguous: [names] }.
function segmentReportingFindItemLibrary(itemPath, libraries) {
    var best = 0, matches = [];
    (libraries || []).forEach(function (l) {
        var len = 0;
        (l.Locations || []).forEach(function (loc) {
            len = Math.max(len, segmentReportingPathMatchLength(itemPath, loc));
        });
        if (len === 0) return;
        if (len > best) { best = len; matches = [l]; } else if (len === best) { matches.push(l); }
    });
    if (matches.length > 1) return { ambiguous: matches.map(function (l) { return l.Name; }) };
    return matches.length ? { library: matches[0] } : {};
}

// Emby provider: for each id, find its library by path (an item's Path sits under one of
// its library's Locations; ids differ between VirtualFolders and the item's ancestors),
// require both credits-detection flags, then trigger a metadata refresh. Resolves
// { succeeded, failed, errors }.
function segmentReportingEmbyDetectCredits(items) {
    var ids = items.map(function (i) { return String(i && typeof i === 'object' ? i.ItemId : i); });
    var names = {};
    items.forEach(function (i) {
        if (i && typeof i === 'object' && i.ItemName) names[String(i.ItemId)] = i.ItemName;
    });
    // errors: "<label>: <reason>" for bulk result dialogs; reasons: the bare reason, for
    // single-item callers that already name the item.
    var result = { succeeded: 0, failed: 0, errors: [], reasons: [] };
    function fail(label, reason) {
        result.failed++;
        result.errors.push(label + ': ' + reason);
        result.reasons.push(reason);
    }

    return segmentReportingServerSupportsCreditsDetection().then(function (ok) {
        if (!ok) {
            ids.forEach(function (id) {
                fail(names[id] || id, 'Emby built-in credits detection needs Emby Server 4.11 or newer.');
            });
            return result;
        }
        return Promise.all([
            ApiClient.getJSON(ApiClient.getUrl('Library/VirtualFolders')),
            ApiClient.getJSON(ApiClient.getUrl('Items', { Ids: ids.join(','), Fields: 'Path' }))
        ]).then(function (res) {
            var libraries = res[0] || [];
            var byId = {};
            ((res[1] && res[1].Items) || []).forEach(function (i) { byId[String(i.Id)] = i; });

            var chain = Promise.resolve();
            ids.forEach(function (id) {
                chain = chain.then(function () {
                    var item = byId[id];
                    var label = names[id] || (item && item.Name) || id;
                    var found = item ? segmentReportingFindItemLibrary(item.Path, libraries) : {};
                    if (found.ambiguous) {
                        fail(label, 'this item is in more than one library (' + found.ambiguous.join(', ') +
                            '), so the plugin cannot tell which library\'s credits settings apply.');
                        return null;
                    }
                    var lib = found.library;
                    if (!lib) {
                        fail(label, 'could not find this item\'s library.');
                        return null;
                    }
                    var opts = lib.LibraryOptions || {};
                    if (!opts.EnableCreditsDetection) {
                        fail(label, 'credits detection is turned off for the "' + lib.Name +
                            '" library. Turn it on in Emby (Library settings for "' + lib.Name + '").');
                        return null;
                    }
                    if (!opts.EnableCreditsDetectionDuringLibraryScan) {
                        // Without this flag Emby only detects in its scheduled task, so a refresh
                        // would report success and detect nothing.
                        fail(label, 'the "' + lib.Name + '" library runs credits detection only as a ' +
                            'scheduled task, so it cannot be started for one item. In Emby\'s Library settings ' +
                            'for "' + lib.Name + '", set credits detection to also run when media is added, ' +
                            'or run the "Detect Credits" scheduled task.');
                        return null;
                    }
                    return ApiClient.ajax({
                        type: 'POST',
                        url: ApiClient.getUrl('Items/' + id + '/Refresh', {
                            MetadataRefreshMode: 'FullRefresh',
                            ImageRefreshMode: 'Default',
                            ReplaceAllMetadata: false,
                            ReplaceAllImages: false
                        })
                    }).then(function () { result.succeeded++; }, function (err) {
                        fail(label, (err && err.message) || 'refresh failed');
                    });
                });
            });
            return chain.then(function () { return result; });
        });
    });
}

// Resolves [{ id, name, type }] for a mix of id strings and row objects. Row objects that
// already carry ItemType skip the lookup; the rest are resolved in one /Items request.
function segmentReportingResolveItemTypes(items) {
    var resolved = items.map(function (item) {
        var isObj = item && typeof item === 'object';
        var id = String(isObj ? item.ItemId : item);
        return { id: id, name: isObj ? (item.ItemName || id) : id, type: isObj ? (item.ItemType || null) : null };
    });
    var unknown = resolved.filter(function (r) { return !r.type; }).map(function (r) { return r.id; });
    if (unknown.length === 0) return Promise.resolve(resolved);

    return ApiClient.getJSON(ApiClient.getUrl('Items', { Ids: unknown.join(','), Fields: 'Type' }))
        .then(function (data) {
            var types = {};
            ((data && data.Items) || []).forEach(function (i) { types[String(i.Id)] = i.Type; });
            // An id /Items did not return stays type null: the caller refuses it rather than
            // guessing (a guessed Episode would send a movie to ProcessEpisode, #263 review).
            resolved.forEach(function (r) {
                if (!r.type) r.type = types[r.id] || null;
            });
            return resolved;
        });
}

var segmentReportingPreferencesCache = null;
var segmentReportingPreferencesLoadFailed = false;

function segmentReportingLoadPreferences() {
    if (segmentReportingPreferencesCache !== null) {
        return Promise.resolve(segmentReportingPreferencesCache);
    }
    return segmentReportingApiCall('preferences', 'GET')
        .then(function (prefs) {
            segmentReportingPreferencesLoadFailed = false;
            segmentReportingPreferencesCache = prefs || {};
            return segmentReportingPreferencesCache;
        })
        .catch(function (err) {
            // A failed read is not "no preferences": leave the cache empty so the next call
            // retries, and flag it so a caller that MUST honor a saved choice (the credits
            // detector) can refuse instead of using a default (#265 review). Callers that only
            // style the page still get {} and fall back to their defaults.
            console.error('Segment Reporting: preferences could not be read', err);
            segmentReportingPreferencesLoadFailed = true;
            return {};
        });
}

function segmentReportingInvalidatePreferencesCache() {
    segmentReportingPreferencesCache = null;
}

function segmentReportingGetPreference(key) {
    if (segmentReportingPreferencesCache) {
        return segmentReportingPreferencesCache[key] || null;
    }
    return null;
}

function segmentReportingRenderBreadcrumbs(container, crumbs) {
    // crumbs: array of { label, page, params } objects
    // Last crumb is the current page (rendered as plain text), others are clickable links
    container.innerHTML = '';
    container.style.cssText = 'margin-bottom: 1em; font-size: 0.95em; display: flex; align-items: center; flex-wrap: wrap; gap: 0.25em;';

    for (var i = 0; i < crumbs.length; i++) {
        var crumb = crumbs[i];
        var isLast = (i === crumbs.length - 1);

        if (i > 0) {
            var sep = document.createElement('span');
            sep.textContent = '\u203A';
            sep.style.cssText = 'opacity: 0.5; margin: 0 0.35em; font-size: 1.1em;';
            container.appendChild(sep);
        }

        if (isLast) {
            var span = document.createElement('span');
            span.textContent = crumb.label;
            span.style.cssText = 'opacity: 0.7;';
            container.appendChild(span);
        } else {
            var link = document.createElement('a');
            link.textContent = crumb.label;
            link.href = '#';
            link.style.cssText = 'color: inherit; text-decoration: none; border-bottom: 1px dotted currentColor; cursor: pointer;';
            link.setAttribute('data-page', crumb.page);
            link.setAttribute('data-params', JSON.stringify(crumb.params || {}));
            link.addEventListener('click', function (e) {
                e.preventDefault();
                var page = this.getAttribute('data-page');
                var params = JSON.parse(this.getAttribute('data-params'));
                segmentReportingNavigate(page, params);
            });
            link.addEventListener('mouseenter', function () { this.style.opacity = '0.7'; });
            link.addEventListener('mouseleave', function () { this.style.opacity = '1'; });
            container.appendChild(link);
        }
    }
}

function segmentReportingApplyTableStyles(tableElement) {
    if (!tableElement) return;
    var prefs = segmentReportingPreferencesCache || {};
    var showGridlines = prefs.tableGridlines === 'true';
    var showStriped = prefs.tableStripedRows === 'true';

    var cells = tableElement.querySelectorAll('th, td');
    for (var i = 0; i < cells.length; i++) {
        if (showGridlines) {
            cells[i].style.borderBottom = '1px solid rgba(128, 128, 128, 0.25)';
            cells[i].style.borderRight = '1px solid rgba(128, 128, 128, 0.15)';
        } else {
            cells[i].style.borderBottom = '';
            cells[i].style.borderRight = '';
        }
    }

    var rows = tableElement.querySelectorAll('tbody tr');
    for (var j = 0; j < rows.length; j++) {
        if (showStriped && j % 2 === 1) {
            rows[j].style.backgroundColor = 'rgba(128, 128, 128, 0.08)';
        } else if (!showStriped) {
            rows[j].style.backgroundColor = '';
        }
    }
}

function segmentReportingWithButtonLoading(btn, workingText, promise) {
    // Buttons with a <span> label swap only the span; plain-text buttons (the row "Actions"
    // buttons) swap their own text. Assuming a span threw on those buttons.
    var label = btn.querySelector('span') || btn;
    var original = label.textContent;
    btn.disabled = true;
    label.textContent = workingText;
    return promise.then(function (result) {
        btn.disabled = false;
        label.textContent = original;
        return result;
    }).catch(function (err) {
        btn.disabled = false;
        label.textContent = original;
        throw err;
    });
}

function segmentReportingGuardButton(btn, asyncFn) {
    if (btn.disabled) return Promise.resolve();
    btn.disabled = true;
    var result;
    try {
        result = asyncFn();
    } catch (e) {
        btn.disabled = false;
        return Promise.reject(e);
    }
    if (result && typeof result.then === 'function') {
        return result.then(
            function (v) { btn.disabled = false; return v; },
            function (e) { btn.disabled = false; throw e; }
        );
    }
    btn.disabled = false;
    return Promise.resolve(result);
}

function segmentReportingCreateSegmentChart(Chart, ctx, labels, segmentData, view, options) {
    options = options || {};
    var themeColors = segmentReportingGetThemeColors(view);
    var palette = themeColors.chart;
    var xTicks = { color: themeColors.text };
    if (options.xTickOptions) {
        var xKeys = Object.keys(options.xTickOptions);
        for (var xi = 0; xi < xKeys.length; xi++) {
            xTicks[xKeys[xi]] = options.xTickOptions[xKeys[xi]];
        }
    }
    if (ctx && ctx.canvas) {
        segmentReportingDescribeSegmentChart(ctx.canvas, options.ariaCaption || 'Segment coverage', labels, segmentData);
    }
    return new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                { label: 'Both Segments', data: segmentData.withBoth, backgroundColor: palette.bothSegments, borderColor: palette.bothSegments, borderWidth: 1 },
                { label: 'Intro Only', data: segmentData.introOnly, backgroundColor: palette.introOnly, borderColor: palette.introOnly, borderWidth: 1 },
                { label: 'Credits Only', data: segmentData.creditsOnly, backgroundColor: palette.creditsOnly, borderColor: palette.creditsOnly, borderWidth: 1 },
                { label: 'No Segments', data: segmentData.withNeither, backgroundColor: palette.noSegments, borderColor: palette.noSegments, borderWidth: 1 }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
                legend: { position: 'bottom', labels: { color: themeColors.text } },
                tooltip: {
                    mode: 'index',
                    intersect: false,
                    callbacks: options.tooltipCallbacks || {}
                }
            },
            scales: {
                x: { stacked: true, ticks: xTicks, grid: { color: themeColors.gridColor } },
                y: { stacked: true, ticks: { color: themeColors.text, beginAtZero: true }, grid: { color: themeColors.gridColor } }
            },
            onClick: options.onClick || undefined
        }
    });
}

function segmentReportingShowBulkResult(prefix, result) {
    if (!result) return;
    var resultMsg = prefix + ': ' + result.succeeded + ' succeeded';
    if (result.failed > 0) {
        resultMsg += ', ' + result.failed + ' failed';
        if (result.errors && result.errors.length > 0) {
            resultMsg += '\n\nErrors:\n' + result.errors.join('\n');
        }
        segmentReportingShowError(resultMsg);
    } else {
        segmentReportingShowSuccess(resultMsg);
    }
}

function segmentReportingBulkDelete(itemIds, markerTypes) {
    if (!itemIds || itemIds.length === 0) {
        segmentReportingShowError('No items to delete from.');
        return Promise.resolve(null);
    }

    var typeLabel = markerTypes.indexOf('CreditsStart') >= 0 ? 'credits' : 'intro';
    var msg = 'Delete all ' + typeLabel + ' segments from ' + itemIds.length + ' item(s)?\n\nThis cannot be undone.';
    if (!confirm(msg)) return Promise.resolve(null);

    segmentReportingShowLoading();

    return segmentReportingApiCall('bulk_delete', 'POST', JSON.stringify({
        ItemIds: itemIds.join(','),
        MarkerTypes: markerTypes.join(',')
    }))
    .then(function (result) {
        segmentReportingHideLoading();
        segmentReportingShowBulkResult('Bulk delete complete', result);
        return result;
    })
    .catch(function (error) {
        segmentReportingHideLoading();
        console.error('Bulk delete failed:', error);
        segmentReportingShowError('Bulk delete failed: ' + (error.message || 'Unknown error'));
        return null;
    });
}

function segmentReportingBulkSetCreditsEnd(itemIds, offsetTicks) {
    if (!itemIds || itemIds.length === 0) {
        segmentReportingShowError('No items to update.');
        return Promise.resolve(null);
    }

    var msg = 'Set CreditsStart to end of episode for ' + itemIds.length + ' item(s)?\n\nThis marks each item as having credits at its runtime end.';
    if (!confirm(msg)) return Promise.resolve(null);

    segmentReportingShowLoading();

    return segmentReportingApiCall('bulk_set_credits_from_end', 'POST', JSON.stringify({
        ItemIds: itemIds.join(','),
        OffsetTicks: offsetTicks || 0
    }))
    .then(function (result) {
        segmentReportingHideLoading();
        segmentReportingShowBulkResult('Set credits to end', result);
        return result;
    })
    .catch(function (error) {
        segmentReportingHideLoading();
        console.error('Bulk set credits to end failed:', error);
        segmentReportingShowError('Bulk set credits to end failed: ' + (error.message || 'Unknown error'));
        return null;
    });
}

function segmentReportingBulkDetectCredits(items) {
    if (!items || items.length === 0) {
        segmentReportingShowError('No items to detect credits for.');
        return Promise.resolve(null);
    }

    return segmentReportingGetCreditsProvider().then(function (provider) {
        if (!provider.available) {
            // Refuse before the confirm: nothing is sent, and the dialog names the real reason
            // instead of offering a detector that will not be used (#265 review).
            var reason = provider.reason || 'Credits detection is not available.';
            segmentReportingShowError(reason);
            return { succeeded: 0, failed: items.length, errors: [reason] };
        }
        var who = provider.name === 'emby' ? 'Emby\'s built-in credits detection' : 'EmbyCredits';
        var msg = 'Detect credits for ' + items.length + ' item(s) using ' + who + '? This runs in the background and may take a while.';
        if (!confirm(msg)) return null;

        if (provider.name === 'emby') {
            segmentReportingShowLoading();
            return segmentReportingEmbyDetectCredits(items).then(function (result) {
                segmentReportingHideLoading();
                segmentReportingShowBulkResult('Credits detection started', result);
                return result;
            }, function (err) {
                segmentReportingHideLoading();
                var result = { succeeded: 0, failed: items.length, errors: [(err && err.message) || 'Credits detection failed'] };
                segmentReportingShowBulkResult('Credits detection started', result);
                return result;
            });
        }
        return segmentReportingBulkDetectCreditsViaEmbyCredits(items);
    });
}

function segmentReportingBulkDetectCreditsViaEmbyCredits(items) {
    segmentReportingShowLoading();

    var succeeded = 0;
    var failed = 0;
    var errors = [];

    return Promise.all([segmentReportingResolveItemTypes(items), segmentReportingGetCreditsDetectorInfo()])
        .then(function (res) {
            var resolved = res[0];
            var info = res[1];
            var movies = resolved.filter(function (r) { return r.type === 'Movie'; });
            var episodes = resolved.filter(function (r) { return r.type && r.type !== 'Movie'; });
            resolved.filter(function (r) { return !r.type; }).forEach(function (r) {
                failed++;
                errors.push(r.name + ': Emby did not return this item, so its type is unknown; nothing was sent.');
            });

            // Episodes: one ProcessEpisode call each (EmbyCredits queues them).
            var chain = Promise.resolve();
            episodes.forEach(function (ep) {
                chain = chain.then(function () {
                    return segmentReportingCreditsDetectorCall('ProcessEpisode', { ItemId: ep.id })
                        .then(function () { succeeded++; })
                        .catch(function (err) {
                            failed++;
                            errors.push(ep.name + ': ' + (err.message || 'failed'));
                        });
                });
            });

            // Movies: one batched DetectMovies call, or a clear per-movie reason if unsupported.
            return chain.then(function () {
                if (movies.length === 0) return null;
                if (!info.supportsMovies) {
                    var reason = segmentReportingMoviesUnsupportedMessage(info);
                    movies.forEach(function (m) { failed++; errors.push(m.name + ': ' + reason); });
                    return null;
                }
                // EmbyCredits directly: this run was confirmed for EmbyCredits, and re-reading the
                // provider here could switch detectors mid-run (#265 review).
                return segmentReportingDetectMovieCreditsViaEmbyCredits(movies.map(function (m) { return m.id; }))
                    .then(function () { succeeded += movies.length; })
                    .catch(function (err) {
                        failed += movies.length;
                        errors.push(movies.length + ' movie(s): ' + (err.message || 'failed'));
                    });
            });
        })
        .catch(function (err) {
            failed = items.length - succeeded;
            errors.push(err.message || 'Credits detection failed');
        })
        .then(function () {
            segmentReportingHideLoading();
            var result = { succeeded: succeeded, failed: failed, errors: errors };
            segmentReportingShowBulkResult('Credits detection queued', result);
            return result;
        });
}

// ── Dropdown menu infrastructure (shared by series + custom query pages) ──

function segmentReportingGetMenuColors(viewEl) {
    var bg = segmentReportingDetectDropdownBg(viewEl);
    var isLight = segmentReportingIsLightBackground(bg);
    return {
        bg: bg,
        border: isLight ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.15)',
        hoverBg: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.1)',
        dimmed: isLight ? 'rgba(0,0,0,0.3)' : 'rgba(255,255,255,0.3)',
        divider: isLight ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.1)'
    };
}

function segmentReportingCreateMenuItem(label, enabled, colors, onClick) {
    var item = document.createElement('div');
    item.style.cssText = 'padding: 0.4em 1em; white-space: nowrap;' +
        (enabled ? ' cursor: pointer;' : ' opacity: 0.4; cursor: default;');
    item.textContent = label;
    if (enabled) {
        item.addEventListener('mouseenter', function () { this.style.backgroundColor = colors.hoverBg; });
        item.addEventListener('mouseleave', function () { this.style.backgroundColor = ''; });
        item.addEventListener('click', onClick);
    }
    return item;
}

function segmentReportingCreateMenuDivider(colors) {
    var div = document.createElement('div');
    div.style.cssText = 'height: 1px; margin: 0.3em 0; background-color: ' + colors.divider + ';';
    return div;
}

function segmentReportingCreateSubmenuItem(label, subItems, anyEnabled, colors) {
    var wrapper = document.createElement('div');
    wrapper.style.cssText = 'position: relative;';

    var item = document.createElement('div');
    item.style.cssText = 'padding: 0.4em 1em; white-space: nowrap; display: flex; justify-content: space-between; align-items: center;' +
        (anyEnabled ? ' cursor: pointer;' : ' opacity: 0.4; cursor: default;');

    var labelSpan = document.createElement('span');
    labelSpan.textContent = label;
    item.appendChild(labelSpan);

    var arrow = document.createElement('span');
    arrow.textContent = ' \u25B6';
    arrow.style.cssText = 'margin-left: 1.5em; font-size: 0.65em;';
    item.appendChild(arrow);

    wrapper.appendChild(item);

    if (!anyEnabled) return wrapper;

    var submenu = document.createElement('div');
    submenu.style.cssText = 'position: absolute; right: 100%; top: -0.3em; background: ' + colors.bg +
        '; border: 1px solid ' + colors.border +
        '; border-radius: 4px; padding: 0.3em 0; z-index: 101; min-width: 140px; box-shadow: 0 2px 8px rgba(0,0,0,0.3); display: none;';

    subItems.forEach(function (si) {
        submenu.appendChild(segmentReportingCreateMenuItem(si.label, si.enabled, colors, si.onClick));
    });

    wrapper.appendChild(submenu);

    var hideTimer = null;
    function showSub() {
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
        submenu.style.display = 'block';
        item.style.backgroundColor = colors.hoverBg;
        // Flip to right if submenu overflows left edge of viewport
        var rect = submenu.getBoundingClientRect();
        if (rect.left < 0) {
            submenu.style.right = 'auto';
            submenu.style.left = '100%';
        }
    }
    function scheduleSub() {
        hideTimer = setTimeout(function () {
            submenu.style.display = 'none';
            item.style.backgroundColor = '';
        }, 200);
    }

    item.addEventListener('mouseenter', showSub);
    item.addEventListener('mouseleave', scheduleSub);
    submenu.addEventListener('mouseenter', showSub);
    submenu.addEventListener('mouseleave', scheduleSub);

    // Toggle on click for touch
    item.addEventListener('click', function (e) {
        e.stopPropagation();
        if (submenu.style.display === 'block') {
            submenu.style.display = 'none';
            item.style.backgroundColor = '';
        } else {
            showSub();
        }
    });

    return wrapper;
}

function segmentReportingPositionMenuBelowButton(menu, buttonEl) {
    var parent = buttonEl.parentNode;
    parent.style.position = 'relative';
    parent.style.zIndex = '10'; // Elevate above sibling sticky cells
    parent.appendChild(menu);
    var btnRect = buttonEl.getBoundingClientRect();
    var parentRect = parent.getBoundingClientRect();
    menu.style.top = (btnRect.bottom - parentRect.top) + 'px';
    // Right-align the menu to the button to avoid overflowing the table
    menu.style.right = (parentRect.right - btnRect.right) + 'px';
}

function segmentReportingAttachMenuCloseHandler(menu) {
    var closeHandler = function (e) {
        if (!menu.contains(e.target)) {
            menu.remove();
            document.removeEventListener('click', closeHandler);
        }
    };
    setTimeout(function () {
        document.addEventListener('click', closeHandler);
    }, 0);
}

function segmentReportingCreateActionsMenu(colors) {
    var menu = document.createElement('div');
    menu.className = 'actions-menu';
    menu.style.cssText = 'position: absolute; background: ' + colors.bg +
        '; border: 1px solid ' + colors.border +
        '; border-radius: 4px; padding: 0.3em 0; z-index: 100; min-width: 180px; box-shadow: 0 2px 8px rgba(0,0,0,0.3);';

    // Override remove() so the parent cell's z-index is always restored,
    // regardless of which code path closes the menu (toggle, click-away, action).
    var origRemove = menu.remove.bind(menu);
    menu.remove = function () {
        if (menu.parentNode) menu.parentNode.style.zIndex = '';
        origRemove();
    };

    return menu;
}

function segmentReportingDetectDropdownBg(viewEl) {
    var el = viewEl;
    while (el) {
        var bg = getComputedStyle(el).backgroundColor;
        if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
            return bg;
        }
        el = el.parentElement;
    }
    return '#1a1a1a';
}

function segmentReportingIsLightBackground(bgColor) {
    var match = bgColor.match(/\d+/g);
    if (match && match.length >= 3) {
        var r = parseInt(match[0], 10);
        var g = parseInt(match[1], 10);
        var b = parseInt(match[2], 10);
        return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
    }
    return false;
}

function segmentReportingIsLightTheme(view) {
    var bg = segmentReportingDetectDropdownBg(view);
    if (bg.charAt(0) === '#') {
        var hex = bg.replace('#', '');
        var r = parseInt(hex.substr(0, 2), 16);
        var g = parseInt(hex.substr(2, 2), 16);
        var b = parseInt(hex.substr(4, 2), 16);
        return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
    }
    return segmentReportingIsLightBackground(bg);
}

function segmentReportingResolveColor(color, isLight) {
    if (typeof color === 'string') return color;
    if (color && typeof color === 'object') {
        return isLight ? (color.light || color.dark) : (color.dark || color.light);
    }
    return '#888888';
}

// ── Shared inline editing ──

function segmentReportingCreateInlineEditor(config) {
    // config (required):
    //   row             - the <tr> element to edit
    //   getCellValue    - function(cell) returning current tick value for a .tick-cell
    //   getItemId       - function() returning the ItemId for API calls
    //   restoreCell     - function(cell) to restore a tick-cell's display content
    //   restoreActions  - function(actionsCell) to restore action buttons
    // config (optional):
    //   allowDelete          - boolean, empty input = delete segment (default true)
    //   actionsCellSelector  - CSS selector for the actions cell (default 'td:last-child')
    //   getRowBackground     - function() returning background color for non-editing state
    //   onStart              - function() called after edit UI is set up
    //   onSaveComplete       - function(updates) called after API success
    //   onCancel             - function() called after cancel completes

    var row = config.row;
    var active = false;
    var saveInFlight = false;

    function getMarkerType(cell) {
        var marker = cell.getAttribute('data-marker');
        if (marker) return marker;
        var col = cell.getAttribute('data-column');
        if (col) return col.replace(/Ticks$/, '');
        return '';
    }

    function getActionsCell() {
        return row.querySelector(config.actionsCellSelector || 'td:last-child');
    }

    function restoreDisplay() {
        active = false;
        row.classList.remove('editing');
        row.style.backgroundColor = config.getRowBackground ? config.getRowBackground() : '';

        var tickCells = row.querySelectorAll('.tick-cell');
        for (var i = 0; i < tickCells.length; i++) {
            config.restoreCell(tickCells[i]);
        }

        var actionsCell = getActionsCell();
        if (actionsCell) {
            config.restoreActions(actionsCell);
        }
    }

    function start() {
        active = true;
        row.classList.add('editing');
        row.style.backgroundColor = 'rgba(255, 235, 59, 0.1)';

        var tickCells = row.querySelectorAll('.tick-cell');
        for (var i = 0; i < tickCells.length; i++) {
            var cell = tickCells[i];
            var currentTicks = config.getCellValue(cell);
            var currentDisplay = segmentReportingTicksToTime(currentTicks);

            cell.setAttribute('data-original-ticks', currentTicks || '');

            var input = document.createElement('input');
            input.type = 'text';
            input.value = currentTicks ? currentDisplay : '';
            input.placeholder = '00:00:00.000';
            input.style.cssText = 'width: 120px; text-align: center; font-size: inherit; font-family: inherit; color: inherit; background: transparent; border: 1px solid rgba(128,128,128,0.4); border-radius: 3px; padding: 0.1em 0.3em;';

            // M2 (issue #133): Enter saves the whole row, Escape cancels. Arrow
            // keys are deliberately NOT captured here so the native text caret
            // (Left/Right to move within the field, Up/Down as no-ops) keeps its
            // default behavior - per the resolved design, in-text-field nudging
            // is out of scope and arrows must never be hijacked on text inputs.
            input.addEventListener('keydown', function (e) {
                // Ignore Enter/Escape while a save is in flight so a held or
                // double Enter cannot enqueue duplicate writes and Escape cannot
                // cancel mid-write.
                if (saveInFlight) return;
                if (e.key === 'Enter') {
                    e.preventDefault();
                    save();
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancel();
                }
            });

            cell.innerHTML = '';
            cell.appendChild(input);
        }

        var actionsCell = getActionsCell();
        if (actionsCell) {
            actionsCell.innerHTML =
                '<button class="raised emby-button btn-save" style="margin: 0 0.2em; padding: 0.3em 0.6em; font-size: 0.85em; background-color: #4CAF50;">Save</button>' +
                '<button class="raised button-cancel emby-button btn-cancel" style="margin: 0 0.2em; padding: 0.3em 0.6em; font-size: 0.85em;">Cancel</button>';

            actionsCell.querySelector('.btn-save').addEventListener('click', function (e) {
                e.stopPropagation();
                save();
            });
            actionsCell.querySelector('.btn-cancel').addEventListener('click', function (e) {
                e.stopPropagation();
                cancel();
            });
        }

        if (config.onStart) config.onStart();
    }

    function setActionsDisabled(disabled) {
        var saveBtn = row.querySelector('.btn-save');
        var cancelBtn = row.querySelector('.btn-cancel');
        if (saveBtn) saveBtn.disabled = disabled;
        if (cancelBtn) cancelBtn.disabled = disabled;
    }

    function save() {
        // Guard against re-entry (held/double Enter, repeated clicks) so a save
        // already in flight cannot enqueue a duplicate set of write requests.
        if (saveInFlight) return;
        saveInFlight = true;
        setActionsDisabled(true);

        var inputs = row.querySelectorAll('.tick-cell input');
        var updates = [];
        var allowDelete = config.allowDelete !== false;

        for (var i = 0; i < inputs.length; i++) {
            var input = inputs[i];
            var cell = input.parentElement;
            var originalTicks = parseInt(cell.getAttribute('data-original-ticks'), 10) || 0;
            var newValue = input.value.trim();

            if (!newValue) {
                if (allowDelete && originalTicks > 0) {
                    updates.push({ cell: cell, type: 'delete', marker: getMarkerType(cell) });
                }
                continue;
            }

            var newTicks = segmentReportingTimeToTicks(newValue);
            if (newTicks === 0 && newValue !== '00:00:00.000') {
                saveInFlight = false;
                setActionsDisabled(false);
                segmentReportingShowError('Invalid time format for ' + getMarkerType(cell) + '. Use HH:MM:SS.fff');
                return;
            }

            if (newTicks !== originalTicks) {
                updates.push({ cell: cell, type: 'update', marker: getMarkerType(cell), ticks: newTicks });
            }
        }

        if (updates.length === 0) {
            // No effective changes: clear the in-flight flag (no write happens)
            // so cancel() runs and the row is restored instead of no-opping.
            saveInFlight = false;
            setActionsDisabled(false);
            cancel();
            return;
        }

        segmentReportingShowLoading();

        var itemId = config.getItemId();
        var chain = Promise.resolve();
        for (var j = 0; j < updates.length; j++) {
            (function (update) {
                chain = chain.then(function () {
                    if (update.type === 'delete') {
                        return segmentReportingApiWrite('delete_segment', JSON.stringify({
                            ItemId: itemId,
                            MarkerType: update.marker
                        }));
                    }
                    return segmentReportingApiWrite('update_segment', JSON.stringify({
                        ItemId: itemId,
                        MarkerType: update.marker,
                        Ticks: update.ticks
                    }));
                });
            })(updates[j]);
        }

        chain
            .then(function () {
                saveInFlight = false;
                setActionsDisabled(false);
                segmentReportingHideLoading();
                segmentReportingShowSuccess('Segments updated successfully.');
                if (config.onSaveComplete) config.onSaveComplete(updates);
            })
            .catch(function (error) {
                // Re-enable the buttons so the row (still in edit mode) can be
                // retried or cancelled, and clear the guard.
                saveInFlight = false;
                setActionsDisabled(false);
                segmentReportingHideLoading();
                console.error('Failed to save segments:', error);
                segmentReportingShowError(segmentReportingSaveErrorText(error));
            });
    }

    function cancel() {
        // Do not cancel while a write is in flight; the buttons are disabled in
        // that state, but guard the keyboard/programmatic paths too.
        if (saveInFlight) return;
        restoreDisplay();
        if (config.onCancel) config.onCancel();
    }

    return {
        start: start,
        save: save,
        cancel: cancel,
        restoreDisplay: restoreDisplay,
        isActive: function () { return active; }
    };
}

// ── Offset adjustment (issue #80) ──

var SEGMENT_REPORTING_OFFSET_STEP_TICKS = 2500000; // 250ms (fine step; matches the +/- buttons)

// Keyboard-nudge step sizes for the offset dialog spinbuttons (issue #133, M1).
// These are intentionally hardcoded constants, not user settings:
//   - Shift+Arrow nudges by a coarse 1s step.
//   - PageUp/PageDown nudge by a 5s step.
// One tick = 100ns, so 10,000,000 ticks = 1 second.
var SEGMENT_REPORTING_OFFSET_COARSE_STEP_TICKS = 10000000; // 1s
var SEGMENT_REPORTING_OFFSET_PAGE_STEP_TICKS = 50000000;   // 5s

// items: array of { ItemId, introStart, introEnd, credits } where each tick
// field is a number (absolute target) or null/undefined (leave untouched).
// Produces the index-aligned, comma-separated body for bulk_set_segments.
// A column that is untouched for ALL items is sent as an empty string.
function segmentReportingBuildBulkSetBody(items) {
    var ids = [];
    var intro = [];
    var introEnd = [];
    var credits = [];

    items.forEach(function (it) {
        ids.push(it.ItemId);
        intro.push(it.introStart != null ? String(it.introStart) : '');
        introEnd.push(it.introEnd != null ? String(it.introEnd) : '');
        credits.push(it.credits != null ? String(it.credits) : '');
    });

    function allEmpty(arr) {
        return arr.every(function (x) { return x === ''; });
    }

    return {
        ItemIds: ids.join(','),
        IntroStartTicks: allEmpty(intro) ? '' : intro.join(','),
        IntroEndTicks: allEmpty(introEnd) ? '' : introEnd.join(','),
        CreditsStartTicks: allEmpty(credits) ? '' : credits.join(',')
    };
}

function segmentReportingApplyBulkSet(items) {
    var body = segmentReportingBuildBulkSetBody(items);
    return segmentReportingApiCall('bulk_set_segments', 'POST', JSON.stringify(body))
        .then(function (res) {
            if (res && res.error) {
                return Promise.reject(new Error(res.error));
            }
            return res;
        });
}

// Strict variant for undo/restore flows. The main-apply callers inspect
// res.failed themselves (to show "Adjusted X, Y failed" partial-success
// messaging), but undo handlers rely on promise rejection to keep the
// snackbar open. This variant also rejects on in-band item failures so a
// failed restore cannot dismiss as if it succeeded.
function segmentReportingApplyBulkSetStrict(items) {
    return segmentReportingApplyBulkSet(items).then(function (res) {
        if (res && res.failed > 0) {
            var msg = res.errors && res.errors.length
                ? res.errors.join('; ')
                : res.failed + ' item(s) failed';
            return Promise.reject(new Error(msg));
        }
        return res;
    });
}

// config:
//   title    - string heading
//   mode     - 'individual' | 'bulk'
//   isLight  - boolean (theme)
//   current  - individual only: { introStart, introEnd, credits } absolute ticks
//              or null when that marker is absent (its row is disabled)
//   onApply  - function(result): may return a Promise. Modal closes on resolve.
//              individual result: { introStart, introEnd, credits } absolute (or null)
//              bulk result:       { introDelta, introEndDelta, creditsDelta } in ticks
//   onClose  - optional function() called after the modal is dismissed
//
// Keyboard accessibility (issue #133): milestones M1 (spinbutton nudging) and
// M3 (real modal: focus trap, initial/return focus, Enter=Apply, Escape=Cancel)
// are implemented here; M2 (inline-editor Enter/Escape) lives in
// segmentReportingCreateInlineEditor. M4 (in-table roving tabindex on marker
// rows) and M5 (page-level/global shortcuts) are DEFERRED to a follow-up - all
// nudging deliberately routes through this dialog (single commit/undo path) and
// no handler is ever attached at the document/window level.
function segmentReportingCreateOffsetModal(config) {
    if (document.querySelector('.segment-offset-overlay')) {
        return null;
    }
    var STEP = SEGMENT_REPORTING_OFFSET_STEP_TICKS;
    var isBulk = config.mode === 'bulk';

    // Remember the element that opened the dialog so focus can be returned to it
    // on close (issue #133, M3). Falls back to body if there is no active element.
    var triggerEl = document.activeElement;

    var overlay = document.createElement('div');
    overlay.className = 'segment-offset-overlay';
    overlay.style.cssText = 'position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.5); z-index: 1000; display: flex; align-items: center; justify-content: center;';

    // Real modal dialog semantics (issue #133, M3): role=dialog + aria-modal so
    // assistive tech treats it as a focus-trapped modal, labelled by its heading.
    var dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.style.cssText = 'background: ' + (config.isLight ? '#ffffff' : '#1f1f1f') +
        '; color: ' + (config.isLight ? '#000000' : '#ffffff') +
        '; border-radius: 6px; padding: 1.25em 1.5em; min-width: 360px; max-width: 90vw; box-shadow: 0 4px 24px rgba(0,0,0,0.4);';

    var headingId = 'segmentOffsetHeading_' + Date.now();
    var heading = document.createElement('h3');
    heading.id = headingId;
    heading.textContent = config.title;
    heading.style.cssText = 'margin: 0 0 0.75em 0; font-size: 1.1em;';
    dialog.setAttribute('aria-labelledby', headingId);
    dialog.appendChild(heading);

    var state;
    if (isBulk) {
        state = { introDelta: 0, introEndDelta: 0, creditsDelta: 0 };
    } else {
        var c = config.current || {};
        state = {
            introStart: c.introStart != null ? c.introStart : null,
            introEnd: c.introEnd != null ? c.introEnd : null,
            credits: c.credits != null ? c.credits : null
        };
    }

    function fmtDelta(ticks) {
        if (!ticks) { return '0'; }
        return (ticks < 0 ? '-' : '+') + segmentReportingTicksToTime(Math.abs(ticks));
    }

    // Each row's step(d, stepTicks) nudges by `d` (-1 earlier / +1 later) times
    // `stepTicks`. The +/- buttons pass the fine STEP; the keyboard handler
    // (issue #133, M1) passes the fine, coarse (Shift), or page (PageUp/Down)
    // step. valueNow()/valueMin() back the spinbutton ARIA state so screen
    // readers announce the current target value as it changes.
    var rows = [];
    if (isBulk) {
        rows.push({ label: 'Intro', hint: 'moves whole intro', enabled: true,
            step: function (d, stepTicks) { state.introDelta += d * stepTicks; },
            leftDisabled: function () { return false; },
            valueNow: function () { return state.introDelta; },
            valueMin: function () { return null; },
            display: function () { return fmtDelta(state.introDelta); } });
        rows.push({ label: 'Intro end', hint: 'trim / extend end', enabled: true,
            step: function (d, stepTicks) { state.introEndDelta += d * stepTicks; },
            leftDisabled: function () { return false; },
            valueNow: function () { return state.introEndDelta; },
            valueMin: function () { return null; },
            display: function () { return fmtDelta(state.introEndDelta); } });
        rows.push({ label: 'Credits', hint: '', enabled: true,
            step: function (d, stepTicks) { state.creditsDelta += d * stepTicks; },
            leftDisabled: function () { return false; },
            valueNow: function () { return state.creditsDelta; },
            valueMin: function () { return null; },
            display: function () { return fmtDelta(state.creditsDelta); } });
    } else {
        var hasIntro = state.introStart != null && state.introEnd != null;
        rows.push({ label: 'Intro', hint: 'moves whole intro, keeps length', enabled: hasIntro,
            step: function (d, stepTicks) {
                var delta = d * stepTicks;
                if (delta < 0) {
                    var present = [];
                    if (state.introStart != null) { present.push(state.introStart); }
                    if (state.introEnd != null) { present.push(state.introEnd); }
                    var floor = present.length ? Math.min.apply(null, present) : 0;
                    if (delta < -floor) { delta = -floor; }
                }
                if (state.introStart != null) { state.introStart += delta; }
                if (state.introEnd != null) { state.introEnd += delta; }
            },
            leftDisabled: function () {
                var vals = [];
                if (state.introStart != null) { vals.push(state.introStart); }
                if (state.introEnd != null) { vals.push(state.introEnd); }
                return vals.length === 0 || Math.min.apply(null, vals) <= 0;
            },
            valueNow: function () { return state.introStart != null ? state.introStart : state.introEnd; },
            valueMin: function () { return 0; },
            display: function () {
                return segmentReportingTicksToTime(state.introStart) + ' -> ' + segmentReportingTicksToTime(state.introEnd);
            } });
        rows.push({ label: 'Intro end', hint: 'trim / extend the end only', enabled: state.introEnd != null,
            step: function (d, stepTicks) {
                if (state.introEnd != null) {
                    var floor = state.introStart != null ? state.introStart : 0;
                    state.introEnd = Math.max(floor, state.introEnd + d * stepTicks);
                }
            },
            leftDisabled: function () {
                var floor = state.introStart != null ? state.introStart : 0;
                return state.introEnd == null || state.introEnd <= floor;
            },
            valueNow: function () { return state.introEnd; },
            valueMin: function () { return state.introStart != null ? state.introStart : 0; },
            display: function () { return segmentReportingTicksToTime(state.introEnd); } });
        rows.push({ label: 'Credits', hint: '', enabled: state.credits != null,
            step: function (d, stepTicks) { if (state.credits != null) { state.credits = Math.max(0, state.credits + d * stepTicks); } },
            leftDisabled: function () { return state.credits == null || state.credits <= 0; },
            valueNow: function () { return state.credits; },
            valueMin: function () { return 0; },
            display: function () { return segmentReportingTicksToTime(state.credits); } });
    }

    var refreshers = [];
    rows.forEach(function (r) {
        var rowEl = document.createElement('div');
        rowEl.style.cssText = 'display: flex; align-items: center; gap: 0.5em; margin: 0.5em 0; flex-wrap: wrap;' + (r.enabled ? '' : ' opacity: 0.4;');

        var labelEl = document.createElement('div');
        labelEl.textContent = r.label;
        labelEl.style.cssText = 'width: 5.5em; flex: 0 0 auto;';

        var leftBtn = document.createElement('button');
        leftBtn.type = 'button';
        leftBtn.className = 'raised emby-button';
        leftBtn.innerHTML = '&#8592;';
        leftBtn.style.cssText = 'padding: 0.1em 0.6em; font-size: 1.1em;';

        // The value display doubles as an ARIA spinbutton (issue #133, M1): it is
        // focusable and accepts arrow-key nudging. Each enabled spinbutton joins
        // the dialog's tab order so Tab / Shift+Tab moves between marker rows.
        var valueEl = document.createElement('div');
        valueEl.style.cssText = 'flex: 1 1 auto; text-align: center; font-family: monospace; min-width: 9em; border-radius: 3px; outline-offset: 2px;';
        valueEl.setAttribute('role', 'spinbutton');
        valueEl.setAttribute('aria-label', r.label + (config.title ? ' (' + config.title + ')' : ''));
        if (r.enabled) {
            valueEl.tabIndex = 0;
        } else {
            valueEl.setAttribute('aria-disabled', 'true');
        }

        var rightBtn = document.createElement('button');
        rightBtn.type = 'button';
        rightBtn.className = 'raised emby-button';
        rightBtn.innerHTML = '&#8594;';
        rightBtn.style.cssText = 'padding: 0.1em 0.6em; font-size: 1.1em;';

        function refresh() {
            var text = r.display();
            valueEl.textContent = text;
            valueEl.setAttribute('aria-valuetext', text);
            var now = r.valueNow();
            if (now != null) {
                valueEl.setAttribute('aria-valuenow', String(now));
            } else {
                valueEl.removeAttribute('aria-valuenow');
            }
            var min = r.valueMin();
            if (min != null) {
                valueEl.setAttribute('aria-valuemin', String(min));
            } else {
                valueEl.removeAttribute('aria-valuemin');
            }
            leftBtn.disabled = !r.enabled || r.leftDisabled();
        }

        if (r.enabled) {
            leftBtn.addEventListener('click', function () { r.step(-1, STEP); refreshAll(); valueEl.focus(); });
            rightBtn.addEventListener('click', function () { r.step(1, STEP); refreshAll(); valueEl.focus(); });

            // Arrow-key nudging, scoped to this focused spinbutton only (never
            // document/window level), so it cannot conflict with the Emby
            // dashboard shell. ARIA-conventional direction: Up/Right = later,
            // Down/Left = earlier. Shift = coarse 1s step; PageUp/Down = 5s.
            // preventDefault fires only when the handler actually consumes the
            // key, leaving Tab and everything else to the browser.
            valueEl.addEventListener('keydown', function (e) {
                var dir = 0;
                var stepTicks = e.shiftKey ? SEGMENT_REPORTING_OFFSET_COARSE_STEP_TICKS : STEP;
                switch (e.key) {
                    case 'ArrowUp':
                    case 'ArrowRight':
                        dir = 1;
                        break;
                    case 'ArrowDown':
                    case 'ArrowLeft':
                        dir = -1;
                        break;
                    case 'PageUp':
                        dir = 1;
                        stepTicks = SEGMENT_REPORTING_OFFSET_PAGE_STEP_TICKS;
                        break;
                    case 'PageDown':
                        dir = -1;
                        stepTicks = SEGMENT_REPORTING_OFFSET_PAGE_STEP_TICKS;
                        break;
                    default:
                        return; // not a key we handle; let it bubble
                }
                e.preventDefault();
                r.step(dir, stepTicks);
                refreshAll();
            });
        } else {
            leftBtn.disabled = true;
            rightBtn.disabled = true;
        }

        rowEl.appendChild(labelEl);
        rowEl.appendChild(leftBtn);
        rowEl.appendChild(valueEl);
        rowEl.appendChild(rightBtn);

        if (r.hint) {
            var hintEl = document.createElement('div');
            hintEl.textContent = r.hint;
            hintEl.style.cssText = 'flex-basis: 100%; font-size: 0.75em; opacity: 0.6; padding-left: 6em;';
            rowEl.appendChild(hintEl);
        }

        dialog.appendChild(rowEl);
        refreshers.push(refresh);
    });

    function refreshAll() {
        refreshers.forEach(function (fn) { fn(); });
    }
    refreshAll();

    var footer = document.createElement('div');
    footer.style.cssText = 'display: flex; justify-content: flex-end; gap: 0.5em; margin-top: 1em;';

    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'raised button-cancel emby-button';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.cssText = 'padding: 0.4em 1em;';

    var applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'raised emby-button';
    applyBtn.textContent = 'Apply';
    applyBtn.style.cssText = 'padding: 0.4em 1em; background-color: #4CAF50;';

    footer.appendChild(cancelBtn);
    footer.appendChild(applyBtn);
    dialog.appendChild(footer);

    var applyInFlight = false;
    function close() {
        dialog.removeEventListener('keydown', onDialogKeydown);
        overlay.remove();
        // Return focus to whatever opened the dialog (issue #133, M3).
        if (triggerEl && typeof triggerEl.focus === 'function' && document.contains(triggerEl)) {
            triggerEl.focus();
        }
        if (config.onClose) { config.onClose(); }
    }

    // Collect the dialog's focusable controls for the focus trap. Recomputed on
    // each Tab so disabled buttons (e.g. a left-nudge at the floor) are skipped.
    function focusableEls() {
        var nodes = dialog.querySelectorAll(
            'button:not([disabled]), [role="spinbutton"][tabindex="0"], a[href], input:not([disabled])'
        );
        return Array.prototype.slice.call(nodes);
    }

    // Dialog-scoped key handling (issue #133, M3):
    //   - Escape cancels (unless an apply is in flight).
    //   - Enter applies, EXCEPT when focus is on a button (let the button's own
    //     activation handle Enter/Space) so Enter on Cancel does not apply.
    //   - Tab / Shift+Tab is trapped within the dialog.
    // Arrow keys are intentionally NOT handled here; they are consumed by the
    // focused spinbutton's own listener, so this never interferes with nudging.
    function onDialogKeydown(e) {
        if (e.key === 'Escape') {
            if (applyInFlight) { return; }
            e.preventDefault();
            close();
            return;
        }
        if (e.key === 'Enter') {
            var tag = (e.target.tagName || '').toLowerCase();
            if (tag === 'button') { return; } // let the focused button activate
            e.preventDefault();
            applyBtn.click();
            return;
        }
        if (e.key === 'Tab') {
            var els = focusableEls();
            if (!els.length) { return; }
            var first = els[0];
            var last = els[els.length - 1];
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        }
    }
    dialog.addEventListener('keydown', onDialogKeydown);

    cancelBtn.addEventListener('click', function () { if (applyInFlight) { return; } close(); });
    overlay.addEventListener('click', function (e) { if (applyInFlight) { return; } if (e.target === overlay) { close(); } });

    applyBtn.addEventListener('click', function () {
        var result;
        if (isBulk) {
            result = { introDelta: state.introDelta, introEndDelta: state.introEndDelta, creditsDelta: state.creditsDelta };
            if (!result.introDelta && !result.introEndDelta && !result.creditsDelta) { close(); return; }
        } else {
            result = { introStart: state.introStart, introEnd: state.introEnd, credits: state.credits };
        }
        applyBtn.disabled = true;
        applyInFlight = true;
        var ret = config.onApply(result);
        if (ret && typeof ret.then === 'function') {
            ret.then(close, function () { applyInFlight = false; applyBtn.disabled = false; });
        } else {
            close();
        }
    });

    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    // Initial focus into the dialog (issue #133, M3): the first enabled
    // spinbutton if any, otherwise the Apply button, so a keyboard user lands
    // inside the modal rather than behind it.
    var firstSpin = dialog.querySelector('[role="spinbutton"][tabindex="0"]');
    (firstSpin || applyBtn).focus();

    return { close: close };
}

// message - text shown in the snackbar
// onUndo  - function(): may return a Promise; the snackbar dismisses on resolve
function segmentReportingShowOffsetSnackbar(message, onUndo) {
    var existing = document.querySelector('.segment-offset-snackbar');
    if (existing) { existing.remove(); }

    var bar = document.createElement('div');
    bar.className = 'segment-offset-snackbar';
    // role=status (issue #133, M3) so screen readers announce the result, with a
    // keyboard-focusable Undo control (a real <button>, see below).
    bar.setAttribute('role', 'status');
    bar.setAttribute('aria-live', 'polite');
    bar.style.cssText = 'position: fixed; bottom: 1.5em; left: 50%; transform: translateX(-50%); background: #323232; color: #fff; padding: 0.75em 1.25em; border-radius: 4px; box-shadow: 0 2px 10px rgba(0,0,0,0.4); z-index: 1100; display: flex; align-items: center; gap: 1em;';

    var msgEl = document.createElement('span');
    msgEl.textContent = message;
    bar.appendChild(msgEl);

    var undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'emby-button';
    undoBtn.textContent = 'Undo';
    undoBtn.style.cssText = 'background: transparent; color: #80cbc4; font-weight: bold; padding: 0.2em 0.6em; cursor: pointer;';
    bar.appendChild(undoBtn);

    var timer = setTimeout(function () { bar.remove(); }, 12000);

    undoBtn.addEventListener('click', function () {
        clearTimeout(timer);
        undoBtn.disabled = true;
        Promise.resolve(onUndo()).then(function () {
            bar.remove();
        }, function () {
            undoBtn.disabled = false;
        });
    });

    document.body.appendChild(bar);
    return bar;
}

// ── Accessibility (a11y) helpers ──

// Standard "visually hidden" style: content stays in the accessibility tree
// (readable by screen readers) but is removed from the visual layout.
var SEGMENT_REPORTING_SR_ONLY_STYLE = 'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;';

// Find (or lazily create) the page-level polite live region used to announce
// dynamic changes (filtering, sorting, bulk actions) to screen readers.
function segmentReportingGetLiveRegion(view) {
    if (!view) return null;
    var region = view.querySelector('#srLiveRegion');
    if (!region) {
        region = document.createElement('div');
        region.id = 'srLiveRegion';
        region.setAttribute('role', 'status');
        region.setAttribute('aria-live', 'polite');
        region.setAttribute('aria-atomic', 'true');
        region.style.cssText = SEGMENT_REPORTING_SR_ONLY_STYLE;
        var host = view.querySelector('.content-primary') || view;
        host.appendChild(region);
    }
    return region;
}

// Announce a message to screen readers via the polite live region. The text is
// cleared first and re-set on a short delay so identical consecutive messages
// are still announced.
function segmentReportingAnnounce(view, message) {
    if (!view || !message) return;
    var region = segmentReportingGetLiveRegion(view);
    if (!region) return;
    // Cancel any pending announcement so back-to-back calls can't fire stale text
    // after a newer message (the clear-then-set delay otherwise races).
    if (region._srAnnounceTimer) {
        clearTimeout(region._srAnnounceTimer);
    }
    region.textContent = '';
    region._srAnnounceTimer = setTimeout(function () {
        region.textContent = message;
        region._srAnnounceTimer = null;
    }, 60);
}

// Monotonic counter for synthesizing canvas ids when a chart canvas has none,
// so aria-describedby always references a valid, unique id.
var segmentReportingChartDescSeq = 0;

// Mark a <canvas> chart as an image with a concise label, and optionally link a
// visually-hidden data table (or summary element) via aria-describedby so the
// chart's data is available to screen readers.
function segmentReportingDescribeChart(canvas, ariaLabel, describeEl) {
    if (!canvas) return;
    canvas.setAttribute('role', 'img');
    if (ariaLabel) canvas.setAttribute('aria-label', ariaLabel);

    // All current callers pass a canvas with an id, but guard against an
    // id-less canvas so describeId can never become "undefinedDesc" (which
    // would collide across canvases and break the aria-describedby linkage).
    if (!canvas.id) {
        segmentReportingChartDescSeq += 1;
        canvas.id = 'srChart' + segmentReportingChartDescSeq;
    }
    var describeId = canvas.id + 'Desc';
    var existing = document.getElementById(describeId);
    if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
    }
    if (describeEl && canvas.parentNode) {
        describeEl.id = describeId;
        describeEl.style.cssText = SEGMENT_REPORTING_SR_ONLY_STYLE;
        canvas.parentNode.appendChild(describeEl);
        canvas.setAttribute('aria-describedby', describeId);
    } else {
        // No description element: drop any stale aria-describedby so the canvas
        // does not reference an id we just removed (or never created).
        canvas.removeAttribute('aria-describedby');
    }
}

// Build a visually-hidden data table from column headers and rows for use as a
// screen-reader-accessible alternative to a chart. caption gives the table an
// accessible name; columns is an array of header strings; rows is an array of
// arrays of cell strings (the first cell is treated as the row header).
function segmentReportingBuildDataTable(caption, columns, rows) {
    var table = document.createElement('table');

    if (caption) {
        var cap = document.createElement('caption');
        cap.textContent = caption;
        table.appendChild(cap);
    }

    var thead = document.createElement('thead');
    var headRow = document.createElement('tr');
    for (var c = 0; c < columns.length; c++) {
        var th = document.createElement('th');
        th.setAttribute('scope', 'col');
        th.textContent = columns[c];
        headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    for (var r = 0; r < rows.length; r++) {
        var tr = document.createElement('tr');
        var cells = rows[r];
        for (var k = 0; k < cells.length; k++) {
            var cell;
            if (k === 0) {
                cell = document.createElement('th');
                cell.setAttribute('scope', 'row');
            } else {
                cell = document.createElement('td');
            }
            cell.textContent = cells[k];
            tr.appendChild(cell);
        }
        tbody.appendChild(tr);
    }
    table.appendChild(tbody);

    return table;
}

// Describe a stacked segment-coverage chart (the Both / Intro Only / Credits
// Only / No Segments bar charts) for screen readers: sets a concise summary
// label and links a hidden per-category data table.
function segmentReportingDescribeSegmentChart(canvas, caption, labels, segmentData) {
    if (!canvas) return;
    var columns = ['Item', 'Both Segments', 'Intro Only', 'Credits Only', 'No Segments'];
    var rows = [];
    for (var i = 0; i < labels.length; i++) {
        rows.push([
            String(labels[i]),
            String((segmentData.withBoth && segmentData.withBoth[i]) || 0),
            String((segmentData.introOnly && segmentData.introOnly[i]) || 0),
            String((segmentData.creditsOnly && segmentData.creditsOnly[i]) || 0),
            String((segmentData.withNeither && segmentData.withNeither[i]) || 0)
        ]);
    }
    var table = segmentReportingBuildDataTable(caption, columns, rows);
    var label = caption + '. Stacked bar chart of segment coverage across ' +
        labels.length + ' item' + (labels.length === 1 ? '' : 's') +
        '. A data table with the same values follows for screen readers.';
    segmentReportingDescribeChart(canvas, label, table);
}

// Inline-editor save failure text: apiWrite carries the server's reason (for example a
// CreditsEnd ordering rule, #260), so the admin is told WHY the save was refused.
function segmentReportingSaveErrorText(error) {
    var reason = error && error.message ? String(error.message) : '';
    return 'Failed to save segment changes.' + (reason ? ' ' + reason : '');
}

function getSegmentReportingHelpers() {
    return {
        ticksToTime: segmentReportingTicksToTime,
        timeToTicks: segmentReportingTimeToTicks,
        pad: segmentReportingPad,
        percentage: segmentReportingPercentage,
        relativeTime: segmentReportingRelativeTime,
        navigate: segmentReportingNavigate,
        getQueryParam: segmentReportingGetQueryParam,
        apiCall: segmentReportingApiCall,
        apiWrite: segmentReportingApiWrite,
        getCapabilities: segmentReportingGetCapabilities,
        showLoading: segmentReportingShowLoading,
        hideLoading: segmentReportingHideLoading,
        showError: segmentReportingShowError,
        showSuccess: segmentReportingShowSuccess,
        escHtml: segmentReportingEscHtml,
        launchPlayback: segmentReportingLaunchPlayback,
        detectAccentColor: segmentReportingDetectAccentColor,
        rgbToHex: segmentReportingRgbToHex,
        hexToRgb: segmentReportingHexToRgb,
        rgbToHsl: segmentReportingRgbToHsl,
        hslToRgb: segmentReportingHslToRgb,
        hslToHexString: segmentReportingHslToHexString,
        chartPalettes: segmentReportingChartPalettes,
        getPaletteByName: segmentReportingGetPaletteByName,
        generateChartPalette: segmentReportingGenerateChartPalette,
        getThemeColors: segmentReportingGetThemeColors,
        formatBytes: segmentReportingFormatBytes,
        formatDuration: segmentReportingFormatDuration,
        renderTimestamp: segmentReportingRenderTimestamp,
        apiCallWithLoading: segmentReportingApiCallWithLoading,
        attachHoverEffect: segmentReportingAttachHoverEffect,
        createEmptyRow: segmentReportingCreateEmptyRow,
        registerChartCleanup: segmentReportingRegisterChartCleanup,
        withButtonLoading: segmentReportingWithButtonLoading,
        guardButton: segmentReportingGuardButton,
        createSegmentChart: segmentReportingCreateSegmentChart,
        checkCreditsDetector: segmentReportingCheckCreditsDetector,
        getCreditsDetectorInfo: segmentReportingGetCreditsDetectorInfo,
        getCreditsProvider: segmentReportingGetCreditsProvider,
        serverSupportsCreditsDetection: segmentReportingServerSupportsCreditsDetection,
        getServerCreditsSupport: segmentReportingGetServerCreditsSupport,
        creditsDetectorCall: segmentReportingCreditsDetectorCall,
        detectMovieCredits: segmentReportingDetectMovieCredits,
        loadPreferences: segmentReportingLoadPreferences,
        invalidatePreferencesCache: segmentReportingInvalidatePreferencesCache,
        getPreference: segmentReportingGetPreference,
        applyTableStyles: segmentReportingApplyTableStyles,
        renderBreadcrumbs: segmentReportingRenderBreadcrumbs,
        showBulkResult: segmentReportingShowBulkResult,
        bulkDelete: segmentReportingBulkDelete,
        bulkSetCreditsEnd: segmentReportingBulkSetCreditsEnd,
        bulkDetectCredits: segmentReportingBulkDetectCredits,
        detectDropdownBg: segmentReportingDetectDropdownBg,
        isLightBackground: segmentReportingIsLightBackground,
        isLightTheme: segmentReportingIsLightTheme,
        resolveColor: segmentReportingResolveColor,
        getMenuColors: segmentReportingGetMenuColors,
        createMenuItem: segmentReportingCreateMenuItem,
        createMenuDivider: segmentReportingCreateMenuDivider,
        createSubmenuItem: segmentReportingCreateSubmenuItem,
        positionMenuBelowButton: segmentReportingPositionMenuBelowButton,
        attachMenuCloseHandler: segmentReportingAttachMenuCloseHandler,
        createActionsMenu: segmentReportingCreateActionsMenu,
        createInlineEditor: segmentReportingCreateInlineEditor,
        buildBulkSetBody: segmentReportingBuildBulkSetBody,
        applyBulkSet: segmentReportingApplyBulkSet,
        applyBulkSetStrict: segmentReportingApplyBulkSetStrict,
        createOffsetModal: segmentReportingCreateOffsetModal,
        showOffsetSnackbar: segmentReportingShowOffsetSnackbar,
        announce: segmentReportingAnnounce,
        getLiveRegion: segmentReportingGetLiveRegion,
        describeChart: segmentReportingDescribeChart,
        buildDataTable: segmentReportingBuildDataTable,
        describeSegmentChart: segmentReportingDescribeSegmentChart
    };
}

// Build-patched version constant (scripts/build-js.mjs replaces this during Release builds)
var SEGMENT_REPORTING_PLUGIN_VERSION = '__PLUGIN_VERSION__';

// Auto-check for stale cached resources on every page load
(function segmentReportingCheckPluginVersion() {
    if (SEGMENT_REPORTING_PLUGIN_VERSION.indexOf('__') === 0) return; // dev build, skip check

    var reloadKey = 'sr_version_reload';

    try {
        var url = ApiClient.getUrl('segment_reporting/version');
        ApiClient.ajax({ type: 'GET', url: url, dataType: 'json' }).then(function (data) {
            if (!data || !data.version) return;
            if (data.version === SEGMENT_REPORTING_PLUGIN_VERSION) return; // loaded JS already matches the server
            // Guard keyed to the SERVER target version: reload once per real version change,
            // so a single soft reload that fails to refresh does not permanently disarm the check.
            if (sessionStorage.getItem(reloadKey) === data.version) return;
            sessionStorage.setItem(reloadKey, data.version);
            location.reload();
        });
    } catch (_e) {
        // Version check is best-effort
    }
})();
