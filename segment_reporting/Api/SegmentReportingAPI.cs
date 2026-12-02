/*
Copyright(C) 2024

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

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using MediaBrowser.Controller.Configuration;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Net;
using MediaBrowser.Controller.Persistence;
using MediaBrowser.Model.Entities;
using MediaBrowser.Model.Logging;
using MediaBrowser.Model.Services;
using MediaBrowser.Model.Tasks;
using segment_reporting.Data;
using segment_reporting.Tasks;

namespace segment_reporting.Api
{
    // http(s)://<host>:<port>/emby/segment_reporting/library_summary
    [Route("/segment_reporting/library_summary", "GET", Summary = "Gets per-library coverage stats")]
    [Authenticated(Roles = "admin")]
    public class GetLibrarySummary : IReturn<object>
    {
    }

    // http(s)://<host>:<port>/emby/segment_reporting/series_list?libraryId=X&search=&filter=
    [Route("/segment_reporting/series_list", "GET", Summary = "Gets series/movies in a library with coverage stats")]
    [Authenticated(Roles = "admin")]
    public class GetSeriesList : IReturn<object>
    {
        [ApiMember(Name = "libraryId", Description = "Library ID", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "GET")]
        public string LibraryId { get; set; }

        [ApiMember(Name = "search", Description = "Search term", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "GET")]
        public string Search { get; set; }

        [ApiMember(Name = "filter", Description = "Comma-separated filters (missing_intro, missing_credits)", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "GET")]
        public string Filter { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/season_list?seriesId=X
    [Route("/segment_reporting/season_list", "GET", Summary = "Gets seasons for a series with coverage stats")]
    [Authenticated(Roles = "admin")]
    public class GetSeasonList : IReturn<object>
    {
        [ApiMember(Name = "seriesId", Description = "Series ID", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "GET")]
        public string SeriesId { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/episode_list?seasonId=X or ?seriesId=X
    [Route("/segment_reporting/episode_list", "GET", Summary = "Gets episodes with full segment tick values")]
    [Authenticated(Roles = "admin")]
    public class GetEpisodeList : IReturn<object>
    {
        [ApiMember(Name = "seasonId", Description = "Season ID", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "GET")]
        public string SeasonId { get; set; }

        [ApiMember(Name = "seriesId", Description = "Series ID (alternative to seasonId for flat view)", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "GET")]
        public string SeriesId { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/item_segments?itemId=X
    [Route("/segment_reporting/item_segments", "GET", Summary = "Gets segment detail for a single item")]
    [Authenticated(Roles = "admin")]
    public class GetItemSegments : IReturn<object>
    {
        [ApiMember(Name = "itemId", Description = "Item ID", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "GET")]
        public string ItemId { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/update_segment
    [Route("/segment_reporting/update_segment", "POST", Summary = "Updates or adds a segment on one item")]
    [Authenticated(Roles = "admin")]
    public class UpdateSegment : IReturn<object>
    {
        [ApiMember(Name = "ItemId", Description = "Item ID", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string ItemId { get; set; }

        [ApiMember(Name = "MarkerType", Description = "Segment type (IntroStart, IntroEnd, CreditsStart)", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string MarkerType { get; set; }

        [ApiMember(Name = "Ticks", Description = "Timestamp in ticks", IsRequired = true, DataType = "long", ParameterType = "query", Verb = "POST")]
        public long Ticks { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/delete_segment
    [Route("/segment_reporting/delete_segment", "POST", Summary = "Removes a segment marker from an item")]
    [Authenticated(Roles = "admin")]
    public class DeleteSegmentRequest : IReturn<object>
    {
        [ApiMember(Name = "ItemId", Description = "Item ID", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string ItemId { get; set; }

        [ApiMember(Name = "MarkerType", Description = "Segment type (IntroStart, IntroEnd, CreditsStart)", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string MarkerType { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/bulk_apply
    [Route("/segment_reporting/bulk_apply", "POST", Summary = "Copies segments from source item to target items")]
    [Authenticated(Roles = "admin")]
    public class BulkApply : IReturn<object>
    {
        [ApiMember(Name = "SourceItemId", Description = "Source item ID to copy segments from", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string SourceItemId { get; set; }

        [ApiMember(Name = "TargetItemIds", Description = "Comma-separated target item IDs", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string TargetItemIds { get; set; }

        [ApiMember(Name = "MarkerTypes", Description = "Comma-separated marker types (IntroStart, IntroEnd, CreditsStart)", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string MarkerTypes { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/bulk_delete
    [Route("/segment_reporting/bulk_delete", "POST", Summary = "Removes segment types from multiple items")]
    [Authenticated(Roles = "admin")]
    public class BulkDelete : IReturn<object>
    {
        [ApiMember(Name = "ItemIds", Description = "Comma-separated item IDs", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string ItemIds { get; set; }

        [ApiMember(Name = "MarkerTypes", Description = "Comma-separated marker types (IntroStart, IntroEnd, CreditsStart)", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string MarkerTypes { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/bulk_set_credits_from_end
    // Places CreditsStart relative to the END of each item (runtime minus offset). It does not
    // touch the CreditsEnd marker type; the old route name read that way, hence the rename (#258).
    // The old route stays as a deprecated alias for one release; removal is tracked in #262.
    [Route("/segment_reporting/bulk_set_credits_from_end", "POST", Summary = "Sets CreditsStart to runtime minus offset for items")]
    [Route(BulkSetCreditsFromEnd.DeprecatedRoute, "POST", Summary = "DEPRECATED alias of bulk_set_credits_from_end")]
    [Authenticated(Roles = "admin")]
    public class BulkSetCreditsFromEnd : IReturn<object>
    {
        public const string DeprecatedRoute = DeprecatedRoutes.BulkSetCreditsEnd;

        [ApiMember(Name = "ItemIds", Description = "Comma-separated item IDs", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string ItemIds { get; set; }

        [ApiMember(Name = "OffsetTicks", Description = "Offset from end in ticks (default 0)", IsRequired = false, DataType = "long", ParameterType = "query", Verb = "POST")]
        public long OffsetTicks { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/bulk_set_segments
    [Route("/segment_reporting/bulk_set_segments", "POST", Summary = "Sets absolute marker ticks per item (offset apply and undo)")]
    [Authenticated(Roles = "admin")]
    public class BulkSetSegments : IReturn<object>
    {
        [ApiMember(Name = "ItemIds", Description = "Comma-separated item IDs", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string ItemIds { get; set; }

        [ApiMember(Name = "IntroStartTicks", Description = "Comma-separated IntroStart ticks aligned to ItemIds; empty token leaves it untouched", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string IntroStartTicks { get; set; }

        [ApiMember(Name = "IntroEndTicks", Description = "Comma-separated IntroEnd ticks aligned to ItemIds; empty token leaves it untouched", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string IntroEndTicks { get; set; }

        [ApiMember(Name = "CreditsStartTicks", Description = "Comma-separated CreditsStart ticks aligned to ItemIds; empty token leaves it untouched", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string CreditsStartTicks { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/sync_now
    [Route("/segment_reporting/sync_now", "POST", Summary = "Trigger immediate full sync")]
    [Authenticated(Roles = "admin")]
    public class SyncNow : IReturn<object>
    {
    }

    // http(s)://<host>:<port>/emby/segment_reporting/sync_status
    [Route("/segment_reporting/sync_status", "GET", Summary = "Get last sync time, items scanned, duration")]
    [Authenticated(Roles = "admin")]
    public class GetSyncStatus : IReturn<object>
    {
    }

    // http(s)://<host>:<port>/emby/segment_reporting/force_rescan
    [Route("/segment_reporting/force_rescan", "POST", Summary = "Drop and rebuild entire cache from scratch")]
    [Authenticated(Roles = "admin")]
    public class ForceRescan : IReturn<object>
    {
    }

    // http(s)://<host>:<port>/emby/segment_reporting/vacuum
    [Route("/segment_reporting/vacuum", "POST", Summary = "Run VACUUM on the cache database to reclaim disk space")]
    [Authenticated(Roles = "admin")]
    public class VacuumDatabase : IReturn<object>
    {
    }

    // http(s)://<host>:<port>/emby/segment_reporting/cache_stats
    [Route("/segment_reporting/cache_stats", "GET", Summary = "Get cache row count, DB file size, and last sync info")]
    [Authenticated(Roles = "admin")]
    public class GetCacheStats : IReturn<object>
    {
    }

    // http(s)://<host>:<port>/emby/segment_reporting/submit_custom_query
    [Route("/segment_reporting/submit_custom_query", "POST", Summary = "Execute read-only SQL against the cache")]
    [Authenticated(Roles = "admin")]
    public class SubmitCustomQuery : IReturn<object>
    {
        [ApiMember(Name = "query", Description = "SQL query to execute", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string Query { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/distinct_values?field=SeriesName
    [Route("/segment_reporting/distinct_values", "GET", Summary = "Get distinct values for a field from the cache")]
    [Authenticated(Roles = "admin")]
    public class GetDistinctValues : IReturn<object>
    {
        [ApiMember(Name = "field", Description = "Field name (ItemType, SeriesName, or LibraryName)", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "GET")]
        public string Field { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/canned_queries
    [Route("/segment_reporting/canned_queries", "GET", Summary = "Return list of built-in queries")]
    [Authenticated(Roles = "admin")]
    public class GetCannedQueries : IReturn<object>
    {
    }

    // http(s)://<host>:<port>/emby/segment_reporting/plugin_info
    [Route("/segment_reporting/plugin_info", "GET", Summary = "Get plugin name, version, description, and server capabilities")]
    [Authenticated(Roles = "admin")]
    public class GetPluginInfo : IReturn<object>
    {
    }

    // http(s)://<host>:<port>/emby/segment_reporting/preferences
    [Route("/segment_reporting/preferences", "GET", Summary = "Get all display preferences")]
    [Authenticated(Roles = "admin")]
    public class GetPreferences : IReturn<object>
    {
    }

    // http(s)://<host>:<port>/emby/segment_reporting/preferences
    [Route("/segment_reporting/preferences", "POST", Summary = "Save display preferences")]
    [Authenticated(Roles = "admin")]
    public class SavePreferences : IReturn<object>
    {
        [ApiMember(Name = "chartPalette", Description = "Palette name or 'auto'/'custom'", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string ChartPalette { get; set; }

        [ApiMember(Name = "customColorBoth", Description = "Custom hex color for Both Segments", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string CustomColorBoth { get; set; }

        [ApiMember(Name = "customColorIntro", Description = "Custom hex color for Intro Only", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string CustomColorIntro { get; set; }

        [ApiMember(Name = "customColorCredits", Description = "Custom hex color for Credits Only", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string CustomColorCredits { get; set; }

        [ApiMember(Name = "customColorNone", Description = "Custom hex color for No Segments", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string CustomColorNone { get; set; }

        [ApiMember(Name = "tableGridlines", Description = "Show table gridlines", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string TableGridlines { get; set; }

        [ApiMember(Name = "tableStripedRows", Description = "Show alternating row colors", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string TableStripedRows { get; set; }

        [ApiMember(Name = "hideMovieLibraries", Description = "Hide Movie libraries from dashboard", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string HideMovieLibraries { get; set; }

        [ApiMember(Name = "hideMixedLibraries", Description = "Hide Mixed libraries from dashboard", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string HideMixedLibraries { get; set; }

        [ApiMember(Name = "excludedLibraryIds", Description = "Comma-separated library IDs to exclude from dashboard", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string ExcludedLibraryIds { get; set; }

        [ApiMember(Name = "creditsDetectionProvider", Description = "Credits detector the Detect Credits actions use: 'embycredits' (default) or 'emby' (Emby 4.11+ built-in)", IsRequired = false, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string CreditsDetectionProvider { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/saved_queries
    [Route("/segment_reporting/saved_queries", "GET", Summary = "Get all saved queries")]
    [Authenticated(Roles = "admin")]
    public class GetSavedQueries : IReturn<object>
    {
    }

    // http(s)://<host>:<port>/emby/segment_reporting/saved_queries
    [Route("/segment_reporting/saved_queries", "POST", Summary = "Save a custom query")]
    [Authenticated(Roles = "admin")]
    public class AddSavedQuery : IReturn<object>
    {
        [ApiMember(Name = "name", Description = "Query name", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string Name { get; set; }

        [ApiMember(Name = "sql", Description = "SQL query text", IsRequired = true, DataType = "string", ParameterType = "query", Verb = "POST")]
        public string Sql { get; set; }

        [ApiMember(Name = "id", Description = "Existing query ID to update (optional)", IsRequired = false, DataType = "long", ParameterType = "query", Verb = "POST")]
        public long? Id { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/saved_queries/{Id}
    [Route("/segment_reporting/saved_queries/{Id}", "DELETE", Summary = "Delete a saved query")]
    [Authenticated(Roles = "admin")]
    public class DeleteSavedQuery : IReturn<object>
    {
        [ApiMember(Name = "Id", Description = "Query ID to delete", IsRequired = true, DataType = "long", ParameterType = "path", Verb = "DELETE")]
        public long Id { get; set; }
    }

    // http(s)://<host>:<port>/emby/segment_reporting/version
    [Route("/segment_reporting/version", "GET", Summary = "Returns the plugin assembly version for cache validation")]
    [Authenticated(Roles = "admin")]
    public class GetPluginVersion : IReturn<object>
    {
    }

    public class SegmentReportingAPI : IService, IRequiresRequest
    {
        private readonly ILogger _logger;
        private readonly IServerConfigurationManager _config;
        private readonly ILibraryManager _libraryManager;
        private readonly IItemRepository _itemRepository;
        private readonly ITaskManager _taskManager;

        private const int MaxBulkItems = 500;
        private static readonly char[] _commaSeparator = new[] { ',' };

        public SegmentReportingAPI(ILogManager logger,
            IServerConfigurationManager config,
            ILibraryManager libraryManager,
            IItemRepository itemRepository,
            ITaskManager taskManager)
        {
            _logger = logger.GetLogger("SegmentReporting - API");
            _config = config;
            _libraryManager = libraryManager;
            _itemRepository = itemRepository;
            _taskManager = taskManager;
        }

        public IRequest Request { get; set; }

        private void DisableResponseCache()
        {
            Request?.Response?.AddHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        }

        private string GetDbPath()
        {
            return Path.Combine(_config.ApplicationPaths.DataPath, SegmentRepository.DbFileName);
        }

        private SegmentRepository GetRepository()
        {
            return SegmentRepository.GetInstance(GetDbPath(), _logger);
        }

        private static bool IsJsNullString(string value)
        {
            return string.Equals(value, "null", StringComparison.OrdinalIgnoreCase) ||
                   string.Equals(value, "undefined", StringComparison.OrdinalIgnoreCase);
        }

        private static string[] SplitAndTrim(string input)
        {
            if (string.IsNullOrEmpty(input))
                return Array.Empty<string>();
            return input.Split(_commaSeparator, StringSplitOptions.RemoveEmptyEntries)
                        .Select(x => x.Trim())
                        .ToArray();
        }

        private object ValidateMarkerTypes(params string[] types)
        {
            foreach (var t in types)
            {
                if (!MarkerTypes.IsValid(t, EmbyMarkerSupport.IsCreditsEndSupported))
                {
                    if (MarkerTypes.IsCreditsEnd(t))
                    {
                        return new { error = "CreditsEnd markers need Emby Server 4.11 or newer" };
                    }
                    return new { error = "Invalid markerType: " + t };
                }
            }

            return null;
        }

        private object ExecuteBulkOperation(
            string itemIdsStr,
            string markerTypesStr,
            Func<string, string, bool> perItemAction,
            string operationName)
        {
            var itemIds = SplitAndTrim(itemIdsStr);

            if (itemIds.Length > MaxBulkItems)
            {
                return new { error = "Maximum " + MaxBulkItems + " items per batch" };
            }

            string[] markerTypes = null;
            if (markerTypesStr != null)
            {
                markerTypes = SplitAndTrim(markerTypesStr);
                var validationError = ValidateMarkerTypes(markerTypes);
                if (validationError != null)
                    return validationError;

                // Validation ignores case but the writer and the source lookups switch on the
                // exact constants, so canonicalize once here for every bulk operation (#267 review).
                markerTypes = markerTypes.Select(MarkerTypes.Canonical).ToArray();
            }

            int succeeded = 0;
            int failed = 0;
            var errors = new List<string>();

            foreach (var itemId in itemIds)
            {
                if (markerTypes != null)
                {
                    foreach (var markerType in markerTypes)
                    {
                        try
                        {
                            if (perItemAction(itemId, markerType))
                                succeeded++;
                        }
                        catch (Exception ex)
                        {
                            failed++;
                            errors.Add(itemId + "/" + markerType + ": " + ex.Message);
                            _logger.Warn("{0}: Failed for item {1} marker {2}: {3}",
                                operationName, itemId, markerType, ex.Message);
                        }
                    }
                }
                else
                {
                    try
                    {
                        if (perItemAction(itemId, null))
                            succeeded++;
                    }
                    catch (Exception ex)
                    {
                        failed++;
                        errors.Add(itemId + ": " + ex.Message);
                        _logger.Warn("{0}: Failed for item {1}: {2}",
                            operationName, itemId, ex.Message);
                    }
                }
            }

            return new { succeeded, failed, errors };
        }

        public object Get(GetPluginVersion request)
        {
            DisableResponseCache();
            var v = GetType().Assembly.GetName().Version;
            return new { version = v.ToString() };
        }

        public object Get(GetLibrarySummary request)
        {
            _logger.Info("GetLibrarySummary");

            SegmentRepository repo = GetRepository();

            List<LibrarySummaryItem> summary = repo.GetLibrarySummary();

            return summary;
        }

        public object Get(GetSeriesList request)
        {
            _logger.Info("GetSeriesList: libraryId={0}, search={1}, filter={2}",
                request.LibraryId, request.Search, request.Filter);

            if (string.IsNullOrEmpty(request.LibraryId))
            {
                return new { error = "libraryId is required" };
            }

            SegmentRepository repo = GetRepository();

            string[] filters = SplitAndTrim(request.Filter);
            string contentType = repo.GetLibraryContentType(request.LibraryId);

            List<SeriesListItem> seriesList = null;
            List<SegmentInfo> movieList = null;

            if (contentType != "movies")
            {
                seriesList = repo.GetSeriesList(request.LibraryId, request.Search, filters);
            }
            if (contentType != "series")
            {
                movieList = repo.GetMovieList(request.LibraryId, request.Search, filters);
            }

            return new { contentType = contentType, series = seriesList, movies = movieList };
        }

        public object Get(GetSeasonList request)
        {
            _logger.Info("GetSeasonList: seriesId={0}", request.SeriesId);

            if (string.IsNullOrEmpty(request.SeriesId))
            {
                return new { error = "seriesId is required" };
            }

            SegmentRepository repo = GetRepository();

            List<SeasonListItem> seasonList = repo.GetSeasonList(request.SeriesId);

            return seasonList;
        }

        public object Get(GetEpisodeList request)
        {
            _logger.Info("GetEpisodeList: seasonId={0}, seriesId={1}", request.SeasonId, request.SeriesId);

            SegmentRepository repo = GetRepository();

            List<SegmentInfo> episodes;

            if (!string.IsNullOrEmpty(request.SeasonId))
            {
                // JS encodeURIComponent(null) sends literal "null" - treat as NULL SeasonId
                string seasonId = IsJsNullString(request.SeasonId) ? null : request.SeasonId;
                string seriesScope = IsJsNullString(request.SeriesId) ? null : request.SeriesId;

                // Null-season queries MUST be scoped to a series to avoid cross-series results
                if (seasonId == null && string.IsNullOrEmpty(seriesScope))
                {
                    _logger.Warn("GetEpisodeList: null seasonId without seriesId - returning empty");
                    return new List<SegmentInfo>();
                }

                episodes = repo.GetEpisodeList(seasonId, seriesScope);
            }
            else if (!string.IsNullOrEmpty(request.SeriesId))
            {
                episodes = repo.GetEpisodeListBySeries(request.SeriesId);
            }
            else
            {
                return new { error = "Either seasonId or seriesId is required" };
            }

            return episodes;
        }

        public object Get(GetItemSegments request)
        {
            _logger.Info("GetItemSegments: itemId={0}", request.ItemId);

            if (string.IsNullOrEmpty(request.ItemId))
            {
                return new { error = "itemId is required" };
            }

            SegmentRepository repo = GetRepository();

            SegmentInfo segment = repo.GetItemSegments(request.ItemId);

            if (segment == null)
            {
                return new { error = "Item not found" };
            }

            return segment;
        }

        public object Post(UpdateSegment request)
        {
            _logger.Info("UpdateSegment: itemId={0}, markerType={1}, ticks={2}",
                request.ItemId, request.MarkerType, request.Ticks);

            if (string.IsNullOrEmpty(request.ItemId))
            {
                return new { error = "itemId is required" };
            }
            var validationError = ValidateMarkerTypes(request.MarkerType);
            if (validationError != null)
                return validationError;
            if (request.Ticks < 0)
            {
                return new { error = "ticks must be non-negative" };
            }
            string markerType = MarkerTypes.Canonical(request.MarkerType);

            try
            {
                long internalId = long.Parse(request.ItemId);
                WriteSegmentToEmby(internalId, markerType, request.Ticks);

                SegmentRepository repo = GetRepository();
                repo.UpdateSegmentTicks(request.ItemId, markerType, request.Ticks);

                return new { success = true };
            }
            catch (Exception ex)
            {
                _logger.ErrorException("UpdateSegment failed for item {0}", ex, request.ItemId);
                return new { error = ex.Message };
            }
        }

        public object Post(DeleteSegmentRequest request)
        {
            _logger.Info("DeleteSegment: itemId={0}, markerType={1}",
                request.ItemId, request.MarkerType);

            if (string.IsNullOrEmpty(request.ItemId))
            {
                return new { error = "itemId is required" };
            }
            var validationError = ValidateMarkerTypes(request.MarkerType);
            if (validationError != null)
                return validationError;
            string markerType = MarkerTypes.Canonical(request.MarkerType);

            try
            {
                long internalId = long.Parse(request.ItemId);
                WriteSegmentToEmby(internalId, markerType, null);

                SegmentRepository repo = GetRepository();
                repo.DeleteSegment(request.ItemId, markerType);

                return new { success = true };
            }
            catch (Exception ex)
            {
                _logger.ErrorException("DeleteSegment failed for item {0}", ex, request.ItemId);
                return new { error = ex.Message };
            }
        }

        public object Post(BulkApply request)
        {
            _logger.Info("BulkApply: sourceItemId={0}, targetItemIds={1}, markerTypes={2}",
                request.SourceItemId, request.TargetItemIds, request.MarkerTypes);

            if (string.IsNullOrEmpty(request.SourceItemId))
            {
                return new { error = "sourceItemId is required" };
            }
            if (string.IsNullOrEmpty(request.TargetItemIds))
            {
                return new { error = "targetItemIds is required" };
            }
            if (string.IsNullOrEmpty(request.MarkerTypes))
            {
                return new { error = "markerTypes is required" };
            }

            SegmentRepository repo = GetRepository();

            SegmentInfo sourceSegment = repo.GetItemSegments(request.SourceItemId);
            if (sourceSegment == null)
            {
                return new { error = "Source item not found in cache" };
            }

            // A requested CreditsStart + CreditsEnd pair is applied to each target in ONE write and
            // validated on the combined values (#267 review): applied one at a time, the start could
            // be refused against the target's old end while the end still saved, leaving a pair the
            // request never asked for. Each requested type still counts once.
            var requested = SplitAndTrim(request.MarkerTypes).Select(MarkerTypes.Canonical).ToArray();
            bool pairCredits = EmbyMarkerSupport.IsCreditsEndSupported
                && requested.Contains(MarkerTypes.CreditsStart)
                && requested.Contains(MarkerTypes.CreditsEnd);
            var pairOutcome = new Dictionary<string, CreditsPairOutcome>();

            return ExecuteBulkOperation(request.TargetItemIds, request.MarkerTypes,
                (targetId, markerType) =>
                {
                    bool isCreditsType = markerType == MarkerTypes.CreditsStart || markerType == MarkerTypes.CreditsEnd;
                    if (pairCredits && isCreditsType)
                    {
                        return ApplyCreditsPair(repo, sourceSegment, targetId, markerType, pairOutcome);
                    }

                    long? sourceTicks = GetTicksForMarkerType(sourceSegment, markerType);
                    if (!sourceTicks.HasValue)
                        return false;

                    long targetInternalId = long.Parse(targetId);
                    WriteSegmentToEmby(targetInternalId, markerType, sourceTicks.Value);
                    repo.UpdateSegmentTicks(targetId, markerType, sourceTicks.Value);
                    return true;
                },
                "BulkApply");
        }

        public object Post(BulkDelete request)
        {
            _logger.Info("BulkDelete: itemIds={0}, markerTypes={1}",
                request.ItemIds, request.MarkerTypes);

            if (string.IsNullOrEmpty(request.ItemIds))
            {
                return new { error = "itemIds is required" };
            }
            if (string.IsNullOrEmpty(request.MarkerTypes))
            {
                return new { error = "markerTypes is required" };
            }

            SegmentRepository repo = GetRepository();
            bool creditsEndSupported = EmbyMarkerSupport.IsCreditsEndSupported;

            // Deleting an item's credits deletes the whole credits span (#260 review): on 4.11+,
            // removing CreditsStart first removes the item's CreditsEnd, because the single-marker
            // rule refuses to leave a CreditsEnd behind. That runs INSIDE the CreditsStart action so
            // succeeded/failed still count one per REQUESTED type (UI totals unchanged), and a
            // CreditsEnd failure is reported against the CreditsStart it blocked. Order, including an
            // explicitly requested CreditsEnd, comes from MarkerOrder.BulkDeleteOrder, which also
            // canonicalizes case: the writer switches on the exact constants, so a lower-case type
            // must never reach the cascade and then fail after CreditsEnd is already gone.
            var requested = SplitAndTrim(request.MarkerTypes);

            // Validate the request AS SENT, before reordering, so the first bad type is the one named.
            var validationError = ValidateMarkerTypes(requested);
            if (validationError != null)
            {
                return validationError;
            }
            bool cascade = MarkerOrder.CascadesCreditsEnd(requested, creditsEndSupported);
            string requestedInOrder = string.Join(",", MarkerOrder.BulkDeleteOrder(requested));

            return ExecuteBulkOperation(request.ItemIds, requestedInOrder,
                (itemId, markerType) =>
                {
                    long internalId = long.Parse(itemId);
                    if (cascade && markerType == MarkerTypes.CreditsStart)
                    {
                        WriteSegmentToEmby(internalId, MarkerTypes.CreditsEnd, null);
                        repo.DeleteSegment(itemId, MarkerTypes.CreditsEnd);
                    }
                    WriteSegmentToEmby(internalId, markerType, null);
                    repo.DeleteSegment(itemId, markerType);
                    return true;
                },
                "BulkDelete");
        }

        public object Post(BulkSetCreditsFromEnd request)
        {
            _logger.Info("BulkSetCreditsFromEnd: itemIds={0}, offsetTicks={1}",
                request.ItemIds, request.OffsetTicks);

            if (DeprecatedRoutes.IsBulkSetCreditsEnd(Request?.PathInfo))
            {
                _logger.Warn("BulkSetCreditsFromEnd: called via the deprecated route {0}; use /segment_reporting/bulk_set_credits_from_end (the old name will be removed in a future release)",
                    BulkSetCreditsFromEnd.DeprecatedRoute);
            }

            if (string.IsNullOrEmpty(request.ItemIds))
            {
                return new { error = "itemIds is required" };
            }

            SegmentRepository repo = GetRepository();

            return ExecuteBulkOperation(request.ItemIds, null,
                (itemId, _) =>
                {
                    long internalId = long.Parse(itemId);
                    var item = _libraryManager.GetItemById(internalId);
                    if (item == null)
                        throw new InvalidOperationException("Item not found");

                    long? runtimeTicks = item.RunTimeTicks;
                    if (!runtimeTicks.HasValue || runtimeTicks.Value <= 0)
                        throw new InvalidOperationException("No runtime available");

                    long creditsStartTicks = runtimeTicks.Value - request.OffsetTicks;
                    if (creditsStartTicks < 0)
                        creditsStartTicks = 0;

                    WriteSegmentToEmby(internalId, MarkerTypes.CreditsStart, creditsStartTicks);
                    repo.UpdateSegmentTicks(itemId, MarkerTypes.CreditsStart, creditsStartTicks);
                    return true;
                },
                "BulkSetCreditsFromEnd");
        }

        public object Post(BulkSetSegments request)
        {
            _logger.Info("BulkSetSegments: itemIds={0}", request.ItemIds);

            var parsed = BulkSetParser.Parse(
                request.ItemIds,
                request.IntroStartTicks,
                request.IntroEndTicks,
                request.CreditsStartTicks,
                MaxBulkItems);

            if (parsed.Error != null)
            {
                return new { error = parsed.Error };
            }

            return ExecuteBulkValueSet(parsed.Items);
        }

        private object ExecuteBulkValueSet(List<BulkSetItem> items)
        {
            int succeeded = 0;
            int failed = 0;
            var errors = new List<string>();

            foreach (var item in items)
            {
                int markerCount = (item.IntroStartTicks.HasValue ? 1 : 0)
                    + (item.IntroEndTicks.HasValue ? 1 : 0)
                    + (item.CreditsStartTicks.HasValue ? 1 : 0);
                if (markerCount == 0)
                {
                    continue;
                }

                try
                {
                    WriteItemSegments(item);
                    succeeded += markerCount;
                }
                catch (Exception ex)
                {
                    failed += markerCount;
                    errors.Add(item.ItemId + ": " + ex.Message);
                    _logger.Warn("BulkSetSegments: Failed for item {0}: {1}", item.ItemId, ex.Message);
                }
            }

            return new { succeeded, failed, errors };
        }

        // Writes all provided markers for one item to Emby in a single SaveChapters
        // call (so a partial failure cannot leave Emby half-updated), validating
        // cross-marker ordering against the combined (new + existing) values first,
        // then updates the SQLite cache.
        private void WriteItemSegments(BulkSetItem item)
        {
            long internalId = long.Parse(item.ItemId);
            var embyItem = _libraryManager.GetItemById(internalId);
            if (embyItem == null)
            {
                throw new ArgumentException("Item not found: " + internalId);
            }

            var chapters = _itemRepository.GetChapters(embyItem);
            var chapterList = chapters != null
                ? new List<ChapterInfo>(chapters)
                : new List<ChapterInfo>();

            if (item.IntroStartTicks.HasValue)
            {
                UpsertChapter(chapterList, MarkerType.IntroStart, item.IntroStartTicks.Value);
            }
            if (item.IntroEndTicks.HasValue)
            {
                UpsertChapter(chapterList, MarkerType.IntroEnd, item.IntroEndTicks.Value);
            }
            if (item.CreditsStartTicks.HasValue)
            {
                UpsertChapter(chapterList, MarkerType.CreditsStart, item.CreditsStartTicks.Value);
            }

            ValidateMarkerOrder(chapterList, item);

            _itemRepository.SaveChapters(embyItem.InternalId, chapterList);

            // Emby is the source of truth and is now updated. A cache-write failure
            // is reconciled by the next sync, so do not fail the operation here.
            try
            {
                SegmentRepository repo = GetRepository();
                if (item.IntroStartTicks.HasValue)
                {
                    repo.UpdateSegmentTicks(item.ItemId, MarkerTypes.IntroStart, item.IntroStartTicks.Value);
                }
                if (item.IntroEndTicks.HasValue)
                {
                    repo.UpdateSegmentTicks(item.ItemId, MarkerTypes.IntroEnd, item.IntroEndTicks.Value);
                }
                if (item.CreditsStartTicks.HasValue)
                {
                    repo.UpdateSegmentTicks(item.ItemId, MarkerTypes.CreditsStart, item.CreditsStartTicks.Value);
                }
            }
            catch (Exception ex)
            {
                _logger.Warn("BulkSetSegments: cache update failed for item {0} after Emby save: {1}", item.ItemId, ex.Message);
            }
        }

        private static void UpsertChapter(List<ChapterInfo> chapterList, MarkerType markerType, long ticks)
        {
            int existing = chapterList.FindIndex(c => c.MarkerType == markerType);
            if (existing >= 0)
            {
                chapterList[existing].StartPositionTicks = ticks;
            }
            else
            {
                chapterList.Add(new ChapterInfo { StartPositionTicks = ticks, MarkerType = markerType });
            }
        }

        // Enforces IntroStart <= IntroEnd <= CreditsStart <= CreditsEnd (MarkerOrder), but only
        // for a pair whose markers this request actually touches (so a pre-existing inversion
        // does not block an unrelated edit). Bulk set never writes CreditsEnd itself, but moving
        // CreditsStart is checked against the item's existing CreditsEnd (#260).
        private static void ValidateMarkerOrder(List<ChapterInfo> chapterList, BulkSetItem item)
        {
            string error = MarkerOrder.Validate(
                FindMarkerTicks(chapterList, MarkerType.IntroStart),
                FindMarkerTicks(chapterList, MarkerType.IntroEnd),
                FindMarkerTicks(chapterList, MarkerType.CreditsStart),
                FindCreditsEndTicks(chapterList),
                item.IntroStartTicks.HasValue,
                item.IntroEndTicks.HasValue,
                item.CreditsStartTicks.HasValue,
                false);
            if (error != null)
            {
                throw new ArgumentException(error);
            }
        }

        private static long? FindCreditsEndTicks(List<ChapterInfo> chapterList)
        {
            return EmbyMarkerSupport.IsCreditsEndSupported
                ? FindMarkerTicks(chapterList, EmbyMarkerSupport.CreditsEndMarkerType)
                : null;
        }

        private static long? FindMarkerTicks(List<ChapterInfo> chapterList, MarkerType markerType)
        {
            int idx = chapterList.FindIndex(c => c.MarkerType == markerType);
            return idx >= 0 ? chapterList[idx].StartPositionTicks : (long?)null;
        }

        public object Post(SyncNow request)
        {
            _logger.Info("SyncNow: Triggering sync task");

            try
            {
                _taskManager.QueueScheduledTask<TaskSyncSegments>();
                return new { success = true, message = "Sync task queued" };
            }
            catch (Exception ex)
            {
                _logger.ErrorException("SyncNow: Failed to queue sync task", ex);
                return new { error = ex.Message };
            }
        }

        public object Get(GetSyncStatus request)
        {
            _logger.Info("GetSyncStatus");

            SegmentRepository repo = GetRepository();

            SyncStatusInfo status = repo.GetSyncStatus();

            if (status == null)
            {
                return new
                {
                    lastFullSync = (DateTime?)null,
                    itemsScanned = 0,
                    syncDuration = 0,
                    message = "No sync has been performed yet"
                };
            }

            return new
            {
                lastFullSync = status.LastFullSync,
                itemsScanned = status.ItemsScanned,
                syncDuration = status.SyncDuration
            };
        }

        public object Post(ForceRescan request)
        {
            _logger.Info("ForceRescan: Dropping and rebuilding cache");

            try
            {
                SegmentRepository repo = GetRepository();

                repo.DeleteAllData();

                _taskManager.QueueScheduledTask<TaskSyncSegments>();

                return new { success = true, message = "Cache dropped and sync task queued" };
            }
            catch (Exception ex)
            {
                _logger.ErrorException("ForceRescan: Failed", ex);
                return new { error = ex.Message };
            }
        }

        public object Post(VacuumDatabase request)
        {
            _logger.Info("VacuumDatabase: Running VACUUM");

            try
            {
                SegmentRepository repo = GetRepository();
                repo.VacuumDatabase();

                long dbFileSize = 0;
                string dbPath = GetDbPath();
                if (File.Exists(dbPath))
                {
                    dbFileSize = new FileInfo(dbPath).Length;
                }

                return new { success = true, dbFileSize };
            }
            catch (Exception ex)
            {
                _logger.ErrorException("VacuumDatabase: Failed", ex);
                return new { error = ex.Message };
            }
        }

        public object Get(GetCacheStats request)
        {
            _logger.Info("GetCacheStats");

            SegmentRepository repo = GetRepository();

            int rowCount = repo.GetRowCount();
            SyncStatusInfo syncStatus = repo.GetSyncStatus();

            long dbFileSize = 0;
            string dbPath = GetDbPath();
            if (File.Exists(dbPath))
            {
                dbFileSize = new FileInfo(dbPath).Length;
            }

            return new
            {
                rowCount,
                dbFileSize,
                lastFullSync = syncStatus?.LastFullSync,
                itemsScanned = syncStatus?.ItemsScanned ?? 0,
                syncDuration = syncStatus?.SyncDuration ?? 0
            };
        }

        public object Post(SubmitCustomQuery request)
        {
            _logger.Info("SubmitCustomQuery: query={0}", request.Query);

            if (string.IsNullOrWhiteSpace(request.Query))
            {
                return new { error = "query is required" };
            }

            SegmentRepository repo = GetRepository();

            QueryResult result = repo.RunCustomQuery(request.Query);

            return result;
        }

        public object Get(GetDistinctValues request)
        {
            if (string.IsNullOrWhiteSpace(request.Field))
            {
                return new { error = "field is required" };
            }

            SegmentRepository repo = GetRepository();
            var values = repo.GetDistinctValues(request.Field);

            if (values == null)
            {
                return new { error = "Invalid field. Allowed: ItemType, SeriesName, LibraryName" };
            }

            return new { values };
        }

        public object Get(GetCannedQueries request)
        {
            _logger.Info("GetCannedQueries");

            var queries = new List<object>
            {
                new
                {
                    name = "All movies missing intros",
                    sql = "SELECT * FROM MediaSegments WHERE ItemType = 'Movie' AND HasIntro = 0"
                },
                new
                {
                    name = "All movies missing credits",
                    sql = "SELECT * FROM MediaSegments WHERE ItemType = 'Movie' AND HasCredits = 0"
                },
                new
                {
                    name = "All episodes missing intros",
                    sql = "SELECT * FROM MediaSegments WHERE ItemType = 'Episode' AND HasIntro = 0"
                },
                new
                {
                    name = "All episodes missing credits",
                    sql = "SELECT * FROM MediaSegments WHERE ItemType = 'Episode' AND HasCredits = 0"
                },
                new
                {
                    name = "Longest intros",
                    sql = "SELECT ItemName, SeriesName, (IntroEndTicks - IntroStartTicks) / 10000000.0 AS DurationSec FROM MediaSegments WHERE HasIntro = 1 ORDER BY DurationSec DESC LIMIT 50"
                },
                new
                {
                    name = "Coverage summary by library",
                    sql = "SELECT LibraryName, COUNT(*) AS Total, SUM(HasIntro) AS WithIntro, SUM(HasCredits) AS WithCredits FROM MediaSegments GROUP BY LibraryName"
                }
            };

            return queries;
        }

        public object Get(GetPluginInfo request)
        {
            DisableResponseCache();
            var plugin = Plugin.Instance;
            var version = plugin.GetType().Assembly.GetName().Version;

            return new
            {
                name = plugin.Name,
                version = version.ToString(),
                description = plugin.Description,
                capabilities = new
                {
                    // Emby 4.11+ CreditsEnd markers are cached, returned, and deletable (#260).
                    creditsEnd = EmbyMarkerSupport.IsCreditsEndSupported
                }
            };
        }

        public object Get(GetPreferences request)
        {
            _logger.Info("GetPreferences");

            SegmentRepository repo = GetRepository();
            return repo.GetAllPreferences();
        }

        public object Post(SavePreferences request)
        {
            _logger.Info("SavePreferences");

            SegmentRepository repo = GetRepository();

            var entries = new Dictionary<string, string>
            {
                { "chartPalette", request.ChartPalette },
                { "customColorBoth", request.CustomColorBoth },
                { "customColorIntro", request.CustomColorIntro },
                { "customColorCredits", request.CustomColorCredits },
                { "customColorNone", request.CustomColorNone },
                { "tableGridlines", request.TableGridlines },
                { "tableStripedRows", request.TableStripedRows },
                { "hideMovieLibraries", request.HideMovieLibraries },
                { "hideMixedLibraries", request.HideMixedLibraries },
                { "excludedLibraryIds", request.ExcludedLibraryIds },
                { "creditsDetectionProvider", request.CreditsDetectionProvider }
            };

            if (request.CreditsDetectionProvider != null
                && request.CreditsDetectionProvider != "embycredits"
                && request.CreditsDetectionProvider != "emby")
            {
                return new { error = "creditsDetectionProvider must be 'embycredits' or 'emby'" };
            }

            foreach (var entry in entries)
            {
                if (entry.Value != null)
                {
                    repo.SetPreference(entry.Key, entry.Value);
                }
            }

            return new { success = true };
        }

        public object Get(GetSavedQueries request)
        {
            _logger.Info("GetSavedQueries");
            SegmentRepository repo = GetRepository();
            return repo.GetSavedQueries();
        }

        public object Post(AddSavedQuery request)
        {
            _logger.Info("AddSavedQuery: {0}", request.Name);
            SegmentRepository repo = GetRepository();

            if (request.Id.HasValue && request.Id.Value > 0)
            {
                repo.UpdateSavedQuery(request.Id.Value, request.Name, request.Sql);
                return new { success = true, id = request.Id.Value };
            }

            long newId = repo.AddSavedQuery(request.Name, request.Sql);
            return new { success = true, id = newId };
        }

        public object Delete(DeleteSavedQuery request)
        {
            _logger.Info("DeleteSavedQuery: {0}", request.Id);
            SegmentRepository repo = GetRepository();
            repo.DeleteSavedQuery(request.Id);
            return new { success = true };
        }

        private sealed class CreditsPairOutcome
        {
            public HashSet<string> Written { get; } = new HashSet<string>();

            public Exception Error { get; set; }
        }

        /// <summary>
        /// Applies the source's credits markers to one target in a single write. The first requested
        /// credits type does the write and records it; later calls replay that record. Each type is
        /// counted like the single-marker path: a type the source lacks is skipped (false), and a
        /// written type succeeds or fails with the shared write.
        /// </summary>
        private bool ApplyCreditsPair(SegmentRepository repo, SegmentInfo source, string targetId, string markerType, Dictionary<string, CreditsPairOutcome> outcomes)
        {
            if (!outcomes.TryGetValue(targetId, out var outcome))
            {
                outcome = new CreditsPairOutcome();
                outcomes[targetId] = outcome;

                var changes = CreditsPairApply.Changes(source.CreditsStartTicks, source.CreditsEndTicks);
                foreach (var change in changes)
                {
                    outcome.Written.Add(change.Key);
                }

                if (changes.Count > 0)
                {
                    try
                    {
                        WriteSegmentsToEmby(long.Parse(targetId), changes);
                        foreach (var change in changes)
                        {
                            repo.UpdateSegmentTicks(targetId, change.Key, change.Value.Value);
                        }
                    }
                    catch (Exception ex)
                    {
                        outcome.Error = ex;
                    }
                }
            }

            switch (CreditsPairApply.Count(markerType, outcome.Written, outcome.Error != null))
            {
                case CreditsPairApply.Result.Skipped:
                    return false;
                case CreditsPairApply.Result.Failed:
                    throw new ArgumentException(outcome.Error.Message, outcome.Error);
                default:
                    return true;
            }
        }

        private void WriteSegmentToEmby(long internalId, string markerType, long? ticks)
        {
            WriteSegmentsToEmby(internalId, new[] { new KeyValuePair<string, long?>(markerType, ticks) });
        }

        /// <summary>
        /// Applies several marker changes (null ticks = delete) to one item, validates the credits
        /// ordering ONCE on the combined result, and saves once. Nothing reaches Emby when the
        /// result is refused, and nothing is saved when no change modified the list.
        /// </summary>
        private void WriteSegmentsToEmby(long internalId, IEnumerable<KeyValuePair<string, long?>> changes)
        {
            var item = _libraryManager.GetItemById(internalId);
            if (item == null)
            {
                throw new ArgumentException("Item not found: " + internalId);
            }

            var chapters = _itemRepository.GetChapters(item);
            var chapterList = chapters != null
                ? new List<ChapterInfo>(chapters)
                : new List<ChapterInfo>();

            bool modified = false;
            bool touchesCredits = false;
            foreach (var change in changes)
            {
                MarkerType embyMarkerType = ToEmbyMarkerType(change.Key);
                touchesCredits |= embyMarkerType == MarkerType.CreditsStart
                    || (EmbyMarkerSupport.IsCreditsEndSupported && embyMarkerType == EmbyMarkerSupport.CreditsEndMarkerType);
                var existing = chapterList.FindIndex(c => c.MarkerType == embyMarkerType);

                if (change.Value.HasValue)
                {
                    if (existing >= 0)
                    {
                        chapterList[existing].StartPositionTicks = change.Value.Value;
                    }
                    else
                    {
                        chapterList.Add(new ChapterInfo
                        {
                            StartPositionTicks = change.Value.Value,
                            MarkerType = embyMarkerType
                        });
                    }
                    modified = true;
                }
                else if (existing >= 0)
                {
                    chapterList.RemoveAt(existing);
                    modified = true;
                }
            }

            if (!modified)
            {
                // Only deletes of markers the item does not have: no write to Emby (a bulk credits
                // delete probes CreditsEnd on every item). An untouched list cannot break ordering.
                return;
            }

            // Checked on the post-edit list, so a delete of CreditsStart that would orphan a
            // CreditsEnd, or a move past it, is refused before anything reaches Emby (#260).
            string orderError = MarkerOrder.ValidateCreditsEnd(
                FindMarkerTicks(chapterList, MarkerType.CreditsStart),
                FindCreditsEndTicks(chapterList),
                touchesCredits);
            if (orderError != null)
            {
                throw new ArgumentException(orderError);
            }

            _itemRepository.SaveChapters(item.InternalId, chapterList);
        }

        private static MarkerType ToEmbyMarkerType(string markerType)
        {
            switch (markerType)
            {
                case MarkerTypes.IntroStart:
                    return MarkerType.IntroStart;
                case MarkerTypes.IntroEnd:
                    return MarkerType.IntroEnd;
                case MarkerTypes.CreditsStart:
                    return MarkerType.CreditsStart;
                case MarkerTypes.CreditsEnd when EmbyMarkerSupport.IsCreditsEndSupported:
                    return EmbyMarkerSupport.CreditsEndMarkerType;
                default:
                    throw new ArgumentException("Invalid marker type: " + markerType);
            }
        }

        private static long? GetTicksForMarkerType(SegmentInfo segment, string markerType)
        {
            switch (markerType)
            {
                case MarkerTypes.IntroStart:
                    return segment.IntroStartTicks;
                case MarkerTypes.IntroEnd:
                    return segment.IntroEndTicks;
                case MarkerTypes.CreditsStart:
                    return segment.CreditsStartTicks;
                case MarkerTypes.CreditsEnd:
                    return segment.CreditsEndTicks;
                default:
                    return null;
            }
        }
    }
}
