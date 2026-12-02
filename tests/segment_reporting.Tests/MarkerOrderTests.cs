using segment_reporting.Data;
using Xunit;

namespace segment_reporting.Tests
{
    // #260: ordering rules across all four marker types, including Emby 4.11's CreditsEnd.
    public class MarkerOrderTests
    {
        private const long S = 10_000_000; // one second in ticks

        private static string All(long? iS, long? iE, long? cS, long? cE)
        {
            return MarkerOrder.Validate(iS, iE, cS, cE, true, true, true, true);
        }

        [Fact]
        public void FullyOrdered_IsValid()
        {
            Assert.Null(All(5 * S, 35 * S, 480 * S, 570 * S));
        }

        [Fact]
        public void AllNull_IsValid()
        {
            Assert.Null(All(null, null, null, null));
        }

        [Fact]
        public void EqualValues_AreAllowed()
        {
            Assert.Null(All(5 * S, 5 * S, 5 * S, 5 * S));
        }

        [Fact]
        public void IntroEnd_BeforeIntroStart_Rejected()
        {
            Assert.Equal("IntroEnd must be greater than or equal to IntroStart", All(35 * S, 5 * S, null, null));
        }

        [Fact]
        public void CreditsStart_BeforeIntroEnd_Rejected()
        {
            Assert.Equal("CreditsStart must be greater than or equal to IntroEnd", All(null, 500 * S, 480 * S, null));
        }

        // Moving CreditsStart past an existing CreditsEnd would invert the credits span.
        [Fact]
        public void CreditsStart_AfterCreditsEnd_Rejected()
        {
            Assert.Equal("CreditsEnd must be greater than or equal to CreditsStart", All(null, null, 590 * S, 570 * S));
        }

        // Deleting CreditsStart would leave an orphan CreditsEnd.
        [Fact]
        public void CreditsEnd_WithoutCreditsStart_Rejected()
        {
            Assert.Equal(
                "CreditsEnd needs a CreditsStart before it; delete CreditsEnd first or set CreditsStart",
                All(null, null, null, 570 * S));
        }

        [Fact]
        public void UntouchedPair_IsNotEnforced()
        {
            // A pre-existing inverted intro must not block a credits-only edit...
            Assert.Null(MarkerOrder.Validate(35 * S, 5 * S, 480 * S, 570 * S, false, false, true, false));
            // ...and a pre-existing orphan CreditsEnd must not block an intro-only edit.
            Assert.Null(MarkerOrder.Validate(5 * S, 35 * S, null, 570 * S, true, false, false, false));
        }

        [Fact]
        public void TouchingCreditsStart_EnforcesCreditsEndRule()
        {
            Assert.Equal(
                "CreditsEnd must be greater than or equal to CreditsStart",
                MarkerOrder.Validate(null, null, 590 * S, 570 * S, false, false, true, false));
        }

        [Theory]
        [InlineData(480L, 570L, true, null)]
        [InlineData(null, null, true, null)]
        [InlineData(480L, null, true, null)]
        [InlineData(null, 570L, false, null)]
        [InlineData(null, 570L, true, "CreditsEnd needs a CreditsStart before it; delete CreditsEnd first or set CreditsStart")]
        [InlineData(590L, 570L, true, "CreditsEnd must be greater than or equal to CreditsStart")]
        public void ValidateCreditsEnd_SingleMarkerPath(long? creditsStartSec, long? creditsEndSec, bool touched, string? expected)
        {
            Assert.Equal(expected, MarkerOrder.ValidateCreditsEnd(creditsStartSec * S, creditsEndSec * S, touched));
        }

        // #260 review: bulk "Delete > Credits / Both" must remove CreditsEnd before CreditsStart.
        // The order helper never adds or drops a type (counts stay per requested type), moves a
        // requested CreditsEnd ahead of CreditsStart, and canonicalizes case: the Emby writer
        // switches on the exact constants, so "creditsstart" must arrive as "CreditsStart".
        [Theory]
        [InlineData("CreditsStart", "CreditsStart")]
        [InlineData("IntroStart,IntroEnd,CreditsStart", "IntroStart,IntroEnd,CreditsStart")]
        [InlineData("CreditsStart,CreditsEnd", "CreditsEnd,CreditsStart")]
        [InlineData("creditsend,CreditsStart", "CreditsEnd,CreditsStart")]
        [InlineData("creditsstart", "CreditsStart")]
        [InlineData("introstart,INTROEND", "IntroStart,IntroEnd")]
        [InlineData("CreditsEnd", "CreditsEnd")]
        [InlineData("Bogus", "Bogus")]
        public void BulkDeleteOrder_ReordersAndCanonicalizes(string requested, string expected)
        {
            Assert.Equal(expected.Split(','), MarkerOrder.BulkDeleteOrder(requested.Split(',')));
        }

        [Fact]
        public void BulkDeleteOrder_Null_IsEmpty()
        {
            Assert.Empty(MarkerOrder.BulkDeleteOrder(null));
        }

        [Theory]
        [InlineData("CreditsStart", true, true)]
        [InlineData("creditsstart", true, true)]
        [InlineData("IntroStart,IntroEnd,CreditsStart", true, true)]
        [InlineData("CreditsStart", false, false)]
        [InlineData("CreditsStart,CreditsEnd", true, false)]
        [InlineData("CREDITSEND,CreditsStart", true, false)]
        [InlineData("CreditsEnd", true, false)]
        [InlineData("IntroStart,IntroEnd", true, false)]
        public void CascadesCreditsEnd_OnlyForCreditsStartWithoutCreditsEnd(string requested, bool supported, bool expected)
        {
            Assert.Equal(expected, MarkerOrder.CascadesCreditsEnd(requested.Split(','), supported));
        }

        [Fact]
        public void CascadesCreditsEnd_Null_IsFalse()
        {
            Assert.False(MarkerOrder.CascadesCreditsEnd(null, true));
        }
    }
}
