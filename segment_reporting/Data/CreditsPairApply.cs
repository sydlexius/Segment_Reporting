using System.Collections.Generic;

namespace segment_reporting.Data
{
    /// <summary>
    /// Bulk apply of a CreditsStart + CreditsEnd pair (#267 review): which changes one shared write
    /// makes, and how each requested type is counted afterwards. Pure, so it is unit-tested; the API
    /// does the Emby write and the cache update.
    /// </summary>
    public static class CreditsPairApply
    {
        /// <summary>How one requested credits type is reported in the bulk result.</summary>
        public enum Result
        {
            /// <summary>The source has no such marker: not written, not counted (as in the single-marker path).</summary>
            Skipped,

            /// <summary>Written by the shared write, which succeeded.</summary>
            Succeeded,

            /// <summary>Written by the shared write, which failed.</summary>
            Failed,
        }

        /// <summary>
        /// The changes one write makes: each credits marker the source actually has, start first.
        /// </summary>
        public static List<KeyValuePair<string, long?>> Changes(long? sourceCreditsStart, long? sourceCreditsEnd)
        {
            var changes = new List<KeyValuePair<string, long?>>();
            if (sourceCreditsStart.HasValue)
            {
                changes.Add(new KeyValuePair<string, long?>(MarkerTypes.CreditsStart, sourceCreditsStart));
            }
            if (sourceCreditsEnd.HasValue)
            {
                changes.Add(new KeyValuePair<string, long?>(MarkerTypes.CreditsEnd, sourceCreditsEnd));
            }
            return changes;
        }

        /// <summary>How the requested type counts, given what the shared write covered and whether it failed.</summary>
        public static Result Count(string markerType, ICollection<string> written, bool writeFailed)
        {
            if (written == null || !written.Contains(markerType))
            {
                return Result.Skipped;
            }
            return writeFailed ? Result.Failed : Result.Succeeded;
        }
    }
}
