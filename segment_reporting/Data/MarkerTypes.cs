using System;
using System.Collections.Generic;

namespace segment_reporting.Data
{
    public static class MarkerTypes
    {
        public const string IntroStart = "IntroStart";
        public const string IntroEnd = "IntroEnd";
        public const string CreditsStart = "CreditsStart";

        // Emby 4.11 added MarkerType.CreditsEnd = 4. Whether the running server has it is a
        // runtime fact (EmbyMarkerSupport), passed in here so this class stays free of Emby
        // assembly references and is unit-testable for both server generations (#260).
        public const string CreditsEnd = "CreditsEnd";
        public const int CreditsEndValue = 4;

        /// <summary>
        /// The marker types every supported Emby server has. CreditsEnd is deliberately not here:
        /// use <see cref="IsValid"/> for request validation.
        /// </summary>
        public static readonly HashSet<string> Valid = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            IntroStart, IntroEnd, CreditsStart
        };

        /// <summary>Request-validation whitelist: the universal types, plus CreditsEnd when the server supports it.</summary>
        public static bool IsValid(string markerType, bool creditsEndSupported)
        {
            if (markerType == null)
            {
                return false;
            }
            return Valid.Contains(markerType)
                || (creditsEndSupported && IsCreditsEnd(markerType));
        }

        /// <summary>
        /// The canonical constant for a marker type matched case-insensitively (the whitelist ignores
        /// case, but the Emby writer switches on the exact constants), or the input unchanged when it
        /// is not a known type.
        /// </summary>
        public static string Canonical(string markerType)
        {
            foreach (var known in new[] { IntroStart, IntroEnd, CreditsStart, CreditsEnd })
            {
                if (string.Equals(markerType, known, StringComparison.OrdinalIgnoreCase))
                {
                    return known;
                }
            }
            return markerType;
        }

        public static bool IsCreditsEnd(string markerType)
        {
            return string.Equals(markerType, CreditsEnd, StringComparison.OrdinalIgnoreCase);
        }

        public static string GetColumnName(string markerType)
        {
            // Normalize to the canonical constant so the column name is stable
            // regardless of the caller's casing (e.g. "introstart" -> "IntroStartTicks").
            if (string.Equals(markerType, IntroStart, StringComparison.OrdinalIgnoreCase))
            {
                return IntroStart + "Ticks";
            }
            if (string.Equals(markerType, IntroEnd, StringComparison.OrdinalIgnoreCase))
            {
                return IntroEnd + "Ticks";
            }
            if (string.Equals(markerType, CreditsStart, StringComparison.OrdinalIgnoreCase))
            {
                return CreditsStart + "Ticks";
            }
            if (string.Equals(markerType, CreditsEnd, StringComparison.OrdinalIgnoreCase))
            {
                return CreditsEnd + "Ticks";
            }
            throw new ArgumentException("Unknown marker type: " + markerType, nameof(markerType));
        }

        public static bool IsIntroType(string markerType)
        {
            return string.Equals(markerType, IntroStart, StringComparison.OrdinalIgnoreCase)
                || string.Equals(markerType, IntroEnd, StringComparison.OrdinalIgnoreCase);
        }
    }
}
