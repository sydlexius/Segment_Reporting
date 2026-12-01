using segment_reporting.Data;
using Xunit;

namespace segment_reporting.Tests
{
    // #258: the deprecated bulk_set_credits_end alias must warn however the path arrives,
    // and must never fire for the new bulk_set_credits_from_end route.
    public class DeprecatedRoutesTests
    {
        [Theory]
        [InlineData("/segment_reporting/bulk_set_credits_end", true)]
        [InlineData("/emby/segment_reporting/bulk_set_credits_end", true)]
        [InlineData("/EMBY/Segment_Reporting/Bulk_Set_Credits_End", true)]
        [InlineData("/emby/segment_reporting/bulk_set_credits_end/", true)]
        [InlineData("/segment_reporting/bulk_set_credits_end//", true)]
        [InlineData("/segment_reporting/bulk_set_credits_from_end", false)]
        [InlineData("/emby/segment_reporting/bulk_set_credits_from_end/", false)]
        [InlineData("/segment_reporting/bulk_set_credits_end_extra", false)]
        [InlineData("", false)]
        [InlineData(null, false)]
        public void IsBulkSetCreditsEnd_MatchesOnlyTheDeprecatedRoute(string? path, bool expected)
        {
            Assert.Equal(expected, DeprecatedRoutes.IsBulkSetCreditsEnd(path));
        }
    }
}
