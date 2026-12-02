using System;
using MediaBrowser.Model.Entities;

namespace segment_reporting.Data
{
    /// <summary>
    /// Runtime probe of the MarkerType enum in the Emby server actually loaded (#260). The plugin
    /// compiles against an SDK older than 4.11, so CreditsEnd is referenced by value, never by name.
    /// </summary>
    public static class EmbyMarkerSupport
    {
        private static readonly Lazy<bool> _creditsEndSupported = new Lazy<bool>(
            () => string.Equals(
                Enum.GetName(typeof(MarkerType), MarkerTypes.CreditsEndValue),
                MarkerTypes.CreditsEnd,
                StringComparison.Ordinal));

        /// <summary>
        /// True when the running server defines MarkerType.CreditsEnd (Emby 4.11+). Checks the
        /// value's NAME, not just that the value is defined, so a renumbering can never make the
        /// plugin read or write some other marker type as CreditsEnd.
        /// </summary>
        public static bool IsCreditsEndSupported => _creditsEndSupported.Value;

        /// <summary>The Emby MarkerType for CreditsEnd. Only meaningful when <see cref="IsCreditsEndSupported"/>.</summary>
        public static MarkerType CreditsEndMarkerType => (MarkerType)MarkerTypes.CreditsEndValue;
    }
}
