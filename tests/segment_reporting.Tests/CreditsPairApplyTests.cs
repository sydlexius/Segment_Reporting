using System.Collections.Generic;
using System.Linq;
using segment_reporting.Data;
using Xunit;

namespace segment_reporting.Tests
{
    // #267 review: a paired CreditsStart + CreditsEnd bulk apply writes only the markers the source
    // has, and counts each requested type the way the single-marker path does.
    public class CreditsPairApplyTests
    {
        private const long S = 10_000_000; // one second in ticks

        private static string[] Types(long? start, long? end)
        {
            return CreditsPairApply.Changes(start, end).Select(c => c.Key).ToArray();
        }

        [Fact]
        public void Changes_BothMarkers_StartThenEnd()
        {
            var changes = CreditsPairApply.Changes(600 * S, 650 * S);
            Assert.Equal(new[] { MarkerTypes.CreditsStart, MarkerTypes.CreditsEnd }, changes.Select(c => c.Key));
            Assert.Equal(new long?[] { 600 * S, 650 * S }, changes.Select(c => c.Value));
        }

        [Fact]
        public void Changes_OneMarkerSource_WritesOnlyThatMarker()
        {
            Assert.Equal(new[] { MarkerTypes.CreditsStart }, Types(600 * S, null));
            Assert.Equal(new[] { MarkerTypes.CreditsEnd }, Types(null, 650 * S));
            Assert.Empty(Types(null, null));
        }

        // The case from the review: source has only CreditsStart, both types requested.
        // Single-marker counting would give succeeded 1 (start) and skip end: the pair must match.
        [Fact]
        public void Count_OneMarkerSource_CountsOnlyTheWrittenType()
        {
            var written = new HashSet<string>(Types(600 * S, null));
            Assert.Equal(CreditsPairApply.Result.Succeeded, CreditsPairApply.Count(MarkerTypes.CreditsStart, written, false));
            Assert.Equal(CreditsPairApply.Result.Skipped, CreditsPairApply.Count(MarkerTypes.CreditsEnd, written, false));
        }

        [Fact]
        public void Count_OneMarkerSource_FailedWrite_FailsOnlyTheWrittenType()
        {
            var written = new HashSet<string>(Types(950 * S, null));
            Assert.Equal(CreditsPairApply.Result.Failed, CreditsPairApply.Count(MarkerTypes.CreditsStart, written, true));
            Assert.Equal(CreditsPairApply.Result.Skipped, CreditsPairApply.Count(MarkerTypes.CreditsEnd, written, true));
        }

        [Theory]
        [InlineData(false, CreditsPairApply.Result.Succeeded)]
        [InlineData(true, CreditsPairApply.Result.Failed)]
        public void Count_BothMarkers_BothShareTheWriteOutcome(bool failed, CreditsPairApply.Result expected)
        {
            var written = new HashSet<string>(Types(600 * S, 650 * S));
            Assert.Equal(expected, CreditsPairApply.Count(MarkerTypes.CreditsStart, written, failed));
            Assert.Equal(expected, CreditsPairApply.Count(MarkerTypes.CreditsEnd, written, failed));
        }

        [Fact]
        public void Count_NothingWritten_SkipsEverything()
        {
            Assert.Equal(CreditsPairApply.Result.Skipped, CreditsPairApply.Count(MarkerTypes.CreditsStart, new HashSet<string>(), false));
            Assert.Equal(CreditsPairApply.Result.Skipped, CreditsPairApply.Count(MarkerTypes.CreditsEnd, null, true));
        }
    }
}
