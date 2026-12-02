using System;

namespace segment_reporting.Data
{
    /// <summary>
    /// Path checks for deprecated route aliases. Pure (no Emby types) so it is unit-testable;
    /// the API DTOs cannot be loaded in the test host.
    /// </summary>
    public static class DeprecatedRoutes
    {
        /// <summary>Old name of bulk_set_credits_from_end (#258); removal tracked in #262.</summary>
        public const string BulkSetCreditsEnd = "/segment_reporting/bulk_set_credits_end";

        /// <summary>
        /// True when a request path (with or without the /emby prefix, any case, with or without a
        /// trailing slash) addresses the deprecated bulk_set_credits_end route.
        /// </summary>
        public static bool IsBulkSetCreditsEnd(string pathInfo)
        {
            if (string.IsNullOrEmpty(pathInfo))
            {
                return false;
            }
            return pathInfo.TrimEnd('/').EndsWith(BulkSetCreditsEnd, StringComparison.OrdinalIgnoreCase);
        }
    }
}
