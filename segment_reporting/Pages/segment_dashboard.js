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

define([Dashboard.getConfigurationResourceUrl('segment_reporting_helpers.js')], function () {
    'use strict';

    return function (view, params) {

        var helpers = getSegmentReportingHelpers();
        var libraryData = [];
        var chart = null;
        var listenersAttached = false;
        var creditsDetectorAvailable = false;

        /**
         * Load library summary data from API
         */
        function loadLibrarySummary() {
            helpers.apiCallWithLoading('library_summary', 'GET')
                .then(function (data) {
                    libraryData = data || [];

                    // Filter hidden library types based on preferences
                    var hideMovies = helpers.getPreference('hideMovieLibraries') === 'true';
                    var hideMixed = helpers.getPreference('hideMixedLibraries') === 'true';
                    var excludedRaw = helpers.getPreference('excludedLibraryIds') || '';
                    var excludedIds = excludedRaw ? excludedRaw.split(',').map(function (s) { return s.trim(); }).filter(Boolean) : [];

                    if (hideMovies || hideMixed || excludedIds.length > 0) {
                        libraryData = libraryData.filter(function (lib) {
                            if (hideMovies && lib.ContentType === 'movies') return false;
                            if (hideMixed && lib.ContentType === 'mixed') return false;
                            if (excludedIds.length > 0 && excludedIds.indexOf(lib.LibraryId) >= 0) return false;
                            return true;
                        });
                    }

                    updateSummaryCards();
                    updateChart();
                    updateTable();
                })
                .catch(function () {});
        }

        /**
         * Load sync status from API
         */
        function loadSyncStatus() {
            helpers.apiCall('sync_status', 'GET')
                .then(function (data) {
                    var statusText = 'Last synced: ';
                    if (data && data.lastFullSync) {
                        statusText += helpers.relativeTime(data.lastFullSync);
                        statusText += ' (' + (data.itemsScanned || 0) + ' items scanned';
                        if (data.syncDuration) {
                            var durationSec = (data.syncDuration / 1000).toFixed(1);
                            statusText += ', took ' + durationSec + 's';
                        }
                        statusText += ')';
                    } else {
                        statusText += data.message || 'Never';
                    }
                    view.querySelector('#syncStatusText').textContent = statusText;
                })
                .catch(function (error) {
                    console.error('Failed to load sync status:', error);
                    view.querySelector('#syncStatusText').textContent = 'Unable to load sync status';
                });
        }

        /**
         * Calculate totals across all libraries and update summary cards
         */
        function updateSummaryCards() {
            var totalItems = 0;
            var totalWithIntro = 0;
            var totalWithCredits = 0;
            var totalWithBoth = 0;
            var totalWithNeither = 0;

            libraryData.forEach(function (lib) {
                totalItems += lib.TotalItems || 0;
                totalWithIntro += lib.WithIntro || 0;
                totalWithCredits += lib.WithCredits || 0;
                totalWithBoth += lib.WithBoth || 0;
                totalWithNeither += lib.WithNeither || 0;
            });

            // Apply theme-derived colors to summary cards
            var themeColors = helpers.getThemeColors(view);
            var palette = themeColors.chart;

            view.querySelector('#cardTotalItems').textContent = totalItems.toLocaleString();

            var cardIntro = view.querySelector('#cardIntroCoverage');
            cardIntro.textContent = helpers.percentage(totalWithIntro, totalItems);
            cardIntro.style.color = palette.introOnly;

            var cardCredits = view.querySelector('#cardCreditsCoverage');
            cardCredits.textContent = helpers.percentage(totalWithCredits, totalItems);
            cardCredits.style.color = palette.creditsOnly;

            var cardBoth = view.querySelector('#cardBothCoverage');
            cardBoth.textContent = helpers.percentage(totalWithBoth, totalItems);
            cardBoth.style.color = palette.bothSegments;

            var cardNeither = view.querySelector('#cardNeitherCoverage');
            cardNeither.textContent = helpers.percentage(totalWithNeither, totalItems);
            cardNeither.style.color = palette.noSegments;
        }

        /**
         * Create or update the stacked bar chart
         */
        function updateChart() {
            require([Dashboard.getConfigurationResourceUrl('segment_reporting_chart.min.js')], function (Chart) {
                var ctx = view.querySelector('#libraryChart').getContext('2d');

                var labels = libraryData.map(function (lib) {
                    return lib.LibraryName || 'Unknown';
                });

                var introOnly = libraryData.map(function (lib) {
                    return (lib.WithIntro || 0) - (lib.WithBoth || 0);
                });

                var creditsOnly = libraryData.map(function (lib) {
                    return (lib.WithCredits || 0) - (lib.WithBoth || 0);
                });

                var withBoth = libraryData.map(function (lib) {
                    return lib.WithBoth || 0;
                });

                var withNeither = libraryData.map(function (lib) {
                    return lib.WithNeither || 0;
                });

                if (chart) {
                    chart.destroy();
                }

                chart = helpers.createSegmentChart(Chart, ctx, labels,
                    { withBoth: withBoth, introOnly: introOnly, creditsOnly: creditsOnly, withNeither: withNeither },
                    view, {
                        ariaCaption: 'Coverage by library',
                        tooltipCallbacks: {
                            footer: function (tooltipItems) {
                                var index = tooltipItems[0].dataIndex;
                                var lib = libraryData[index];
                                return 'Total: ' + (lib.TotalItems || 0) + ' items';
                            }
                        },
                        onClick: function (event, elements) {
                            if (elements && elements.length > 0) {
                                var index = elements[0].index;
                                var lib = libraryData[index];
                                if (lib && lib.LibraryId) {
                                    helpers.navigate('segment_library', { libraryId: lib.LibraryId, libraryName: lib.LibraryName });
                                }
                            }
                        }
                    }
                );
            });
        }

        /**
         * Update the library table
         */
        function updateTable() {
            var tbody = view.querySelector('#libraryTableBody');
            tbody.innerHTML = '';

            // Show/hide the Actions column based on EmbyCredits availability
            var thActions = view.querySelector('#thLibraryActions');
            if (thActions) {
                thActions.style.display = creditsDetectorAvailable ? '' : 'none';
            }

            if (libraryData.length === 0) {
                tbody.appendChild(helpers.createEmptyRow('No library data available. Click "Sync Now" to populate the cache.', creditsDetectorAvailable ? 9 : 8));
                return;
            }

            libraryData.forEach(function (lib) {
                var row = document.createElement('tr');
                row.style.cursor = 'pointer';
                row.setAttribute('data-library-id', lib.LibraryId);

                var totalItems = lib.TotalItems || 0;
                var withIntro = lib.WithIntro || 0;
                var withCredits = lib.WithCredits || 0;
                var withBoth = lib.WithBoth || 0;
                var withNeither = lib.WithNeither || 0;
                var introPct = helpers.percentage(withIntro, totalItems);
                var creditsPct = helpers.percentage(withCredits, totalItems);

                var html =
                    '<td>' + helpers.escHtml(lib.LibraryName || 'Unknown') + '</td>' +
                    '<td>' + totalItems.toLocaleString() + '</td>' +
                    '<td>' + withIntro.toLocaleString() + '</td>' +
                    '<td>' + withCredits.toLocaleString() + '</td>' +
                    '<td>' + withBoth.toLocaleString() + '</td>' +
                    '<td>' + withNeither.toLocaleString() + '</td>' +
                    '<td><strong>' + introPct + '</strong></td>' +
                    '<td><strong>' + creditsPct + '</strong></td>';

                if (creditsDetectorAvailable) {
                    html += '<td style="text-align: center;"><button class="raised emby-button btn-detect-library" style="padding: 0.3em 0.8em; font-size: 0.85em;">Detect Credits</button></td>';
                }

                row.innerHTML = html;

                row.addEventListener('click', function (e) {
                    // Don't navigate if user clicked the Detect button
                    if (e.target.closest('.btn-detect-library')) return;
                    helpers.navigate('segment_library', { libraryId: lib.LibraryId, libraryName: lib.LibraryName });
                });

                if (creditsDetectorAvailable) {
                    var btnDetect = row.querySelector('.btn-detect-library');
                    if (btnDetect) {
                        btnDetect.addEventListener('click', function (e) {
                            e.stopPropagation();
                            detectCreditsForLibrary(lib, btnDetect);
                        });
                    }
                }

                helpers.attachHoverEffect(row);

                tbody.appendChild(row);
            });

            helpers.applyTableStyles(view.querySelector('#libraryTable'));
        }

        /**
         * Handle Detect All Credits button click (EmbyCredits integration)
         */
        function handleDetectAllCredits() {
            if (!confirm('This will trigger EmbyCredits to detect credits for all episodes in the library. This runs in the background and may take a while. Continue?')) {
                return;
            }

            var btn = view.querySelector('#btnDetectAllCredits');
            helpers.withButtonLoading(btn, 'Detecting...',
                helpers.creditsDetectorCall('TriggerDetection')
                    .then(function () {
                        helpers.showSuccess('Credits detection has been queued for all episodes. Results will appear after the next sync.');
                    })
                    .catch(function (error) {
                        console.error('Credits detection failed:', error);
                        helpers.showError('Credits detection failed (' + ((error && error.message) || 'no response') + '). Is EmbyCredits running?');
                    })
            );
        }

        /**
         * Detect credits for a single library (series + movies missing credits)
         */
        function detectCreditsForLibrary(lib, btn) {
            helpers.withButtonLoading(btn, '...',
                helpers.apiCall('series_list?libraryId=' + encodeURIComponent(lib.LibraryId) + '&filter=missing_credits', 'GET')
                    .then(function (data) {
                        var seriesList = data.series || [];
                        var movieList = data.movies || [];

                        if (seriesList.length === 0 && movieList.length === 0) {
                            helpers.showSuccess('No items missing credits in "' + (lib.LibraryName || 'this library') + '".');
                            return;
                        }

                        var totalItems = seriesList.length + movieList.length;
                        var itemLabel = seriesList.length > 0 && movieList.length > 0
                            ? seriesList.length + ' series and ' + movieList.length + ' movies'
                            : seriesList.length > 0
                                ? seriesList.length + ' series'
                                : movieList.length + ' movies';

                        if (!confirm('Detect credits for ' + itemLabel + ' missing credits in "' + (lib.LibraryName || 'this library') + '"? This runs in the background and may take a while.')) {
                            return;
                        }

                        helpers.showLoading();

                        var succeeded = 0;
                        var failed = 0;
                        var errors = [];

                        var chain = Promise.resolve();

                        // Process series via ProcessSeries (more efficient than per-episode)
                        seriesList.forEach(function (s) {
                            chain = chain.then(function () {
                                return helpers.creditsDetectorCall('ProcessSeries', { SeriesId: s.SeriesId })
                                    .then(function () { succeeded++; })
                                    .catch(function (err) {
                                        failed++;
                                        errors.push((s.SeriesName || s.SeriesId) + ': ' + (err.message || 'failed'));
                                    });
                            });
                        });

                        // Movies: one batched DetectMovies run (EmbyCredits 2.9.3.3+). EmbyCredits
                        // rejects a second movie run while one is in progress, so never per-movie.
                        if (movieList.length > 0) {
                            chain = chain.then(function () {
                                return helpers.detectMovieCredits(movieList.map(function (m) { return m.ItemId; }))
                                    .then(function () { succeeded += movieList.length; })
                                    .catch(function (err) {
                                        failed += movieList.length;
                                        errors.push(movieList.length + ' movie(s): ' + (err.message || 'failed'));
                                    });
                            });
                        }

                        return chain.then(function () {
                            helpers.hideLoading();
                            var resultMsg = 'Credits detection queued: ' + succeeded + ' of ' + totalItems + ' succeeded';
                            if (failed > 0) {
                                resultMsg += ', ' + failed + ' failed';
                                if (errors.length > 0) {
                                    resultMsg += '\n\nErrors:\n' + errors.join('\n');
                                }
                                helpers.showError(resultMsg);
                            } else {
                                helpers.showSuccess(resultMsg + '. Results will appear after the next sync.');
                            }
                        });
                    })
                    .catch(function (error) {
                        console.error('Failed to detect credits for library:', error);
                        helpers.showError('Failed to detect credits for this library.');
                    })
            );
        }

        /**
         * Handle Sync Now button click
         */
        function handleSyncNow() {
            if (!confirm('This will trigger a full sync of all media segments from Emby. This may take several minutes on large libraries. Continue?')) {
                return;
            }

            helpers.showLoading();
            var btn = view.querySelector('#btnSyncNow');
            btn.disabled = true;
            btn.querySelector('span').textContent = 'Syncing...';

            helpers.apiCall('sync_now', 'POST')
                .then(function (response) {
                    if (response && response.success) {
                        helpers.showSuccess('Sync task has been queued. The page will refresh when sync is complete.');

                        setTimeout(function () {
                            loadLibrarySummary();
                            loadSyncStatus();
                            helpers.hideLoading();
                            btn.disabled = false;
                            btn.querySelector('span').textContent = 'Sync Now';
                        }, 5000);
                    } else {
                        helpers.showError(response.error || 'Failed to start sync.');
                        helpers.hideLoading();
                        btn.disabled = false;
                        btn.querySelector('span').textContent = 'Sync Now';
                    }
                })
                .catch(function (error) {
                    console.error('Sync failed:', error);
                    helpers.showError('Failed to start sync: ' + error);
                    helpers.hideLoading();
                    btn.disabled = false;
                    btn.querySelector('span').textContent = 'Sync Now';
                });
        }

        view.addEventListener('viewshow', function (e) {
            if (!listenersAttached) {
                listenersAttached = true;

                var btnSyncNow = view.querySelector('#btnSyncNow');
                if (btnSyncNow) {
                    btnSyncNow.addEventListener('click', handleSyncNow);
                }

                var btnDetectAll = view.querySelector('#btnDetectAllCredits');
                if (btnDetectAll) {
                    btnDetectAll.addEventListener('click', handleDetectAllCredits);
                }

                var btnCustomQuery = view.querySelector('#btnCustomQuery');
                if (btnCustomQuery) {
                    btnCustomQuery.addEventListener('click', function () {
                        helpers.navigate('segment_custom_query');
                    });
                }

                var btnSettings = view.querySelector('#btnSettings');
                if (btnSettings) {
                    btnSettings.addEventListener('click', function () {
                        helpers.navigate('segment_settings');
                    });
                }

                var btnAbout = view.querySelector('#btnAbout');
                if (btnAbout) {
                    btnAbout.addEventListener('click', function () {
                        helpers.navigate('segment_about');
                    });
                }
            }

            // Library-wide detect buttons drive EmbyCredits' own bulk endpoints (TriggerDetection,
            // ProcessSeries), so they only show with the EmbyCredits provider selected (#259).
            helpers.getCreditsProvider().then(function (provider) {
                var available = provider.name === 'embycredits' && provider.available;
                creditsDetectorAvailable = available;
                var btnDetect = view.querySelector('#btnDetectAllCredits');
                if (btnDetect) {
                    btnDetect.style.display = available ? '' : 'none';
                }
            });

            // Load preferences first so library filtering and theme colors work
            helpers.loadPreferences().then(function () {
                loadLibrarySummary();
            });
            loadSyncStatus();
        });

        helpers.registerChartCleanup(view, function () { return chart; }, function (v) { chart = v; });
    };
});
