namespace segment_reporting.Data
{
    /// <summary>
    /// Ordering rules for one item's markers: IntroStart &lt;= IntroEnd &lt;= CreditsStart &lt;= CreditsEnd,
    /// and a CreditsEnd never stands without a CreditsStart (#260). Pure, so it is unit-tested.
    /// Callers pass the item's combined (new + existing) values. A rule is enforced only when the
    /// request touches one of its markers, so a pre-existing inconsistency (for example one written
    /// by a detector) never blocks an unrelated edit.
    /// </summary>
    public static class MarkerOrder
    {
        /// <summary>
        /// Full check used by multi-marker writes (bulk set). Returns null when consistent, otherwise
        /// the error message.
        /// </summary>
        public static string Validate(
            long? introStart, long? introEnd, long? creditsStart, long? creditsEnd,
            bool touchesIntroStart, bool touchesIntroEnd, bool touchesCreditsStart, bool touchesCreditsEnd)
        {
            if ((touchesIntroStart || touchesIntroEnd)
                && introStart.HasValue && introEnd.HasValue && introEnd.Value < introStart.Value)
            {
                return "IntroEnd must be greater than or equal to IntroStart";
            }
            if ((touchesIntroEnd || touchesCreditsStart)
                && introEnd.HasValue && creditsStart.HasValue && creditsStart.Value < introEnd.Value)
            {
                return "CreditsStart must be greater than or equal to IntroEnd";
            }
            return ValidateCreditsEnd(creditsStart, creditsEnd, touchesCreditsStart || touchesCreditsEnd);
        }

        /// <summary>
        /// Bulk delete order (#260 review): the request's types as canonical constants, with any
        /// requested CreditsEnd moved ahead of CreditsStart (a CreditsEnd may not outlive its
        /// CreditsStart, so the reverse order would be refused). Nothing is added or dropped, so
        /// result counts stay one per requested type.
        /// </summary>
        public static string[] BulkDeleteOrder(string[] requested)
        {
            if (requested == null)
            {
                return System.Array.Empty<string>();
            }
            var result = new System.Collections.Generic.List<string>(requested.Length);
            foreach (var t in requested)
            {
                if (MarkerTypes.IsCreditsEnd(t))
                {
                    result.Add(MarkerTypes.CreditsEnd);
                }
            }
            foreach (var t in requested)
            {
                if (!MarkerTypes.IsCreditsEnd(t))
                {
                    result.Add(MarkerTypes.Canonical(t));
                }
            }
            return result.ToArray();
        }

        /// <summary>
        /// True when a bulk delete of CreditsStart must also remove the item's CreditsEnd first:
        /// CreditsEnd is supported, CreditsStart is requested, and CreditsEnd is not (when it is,
        /// <see cref="BulkDeleteOrder"/> already deletes it first). Deleting the credits means
        /// deleting the whole credits span; deleting an absent CreditsEnd is a no-op.
        /// </summary>
        public static bool CascadesCreditsEnd(string[] requested, bool creditsEndSupported)
        {
            if (!creditsEndSupported || requested == null)
            {
                return false;
            }
            bool hasStart = false, hasEnd = false;
            foreach (var t in requested)
            {
                hasStart |= string.Equals(t, MarkerTypes.CreditsStart, System.StringComparison.OrdinalIgnoreCase);
                hasEnd |= MarkerTypes.IsCreditsEnd(t);
            }
            return hasStart && !hasEnd;
        }

        /// <summary>
        /// The CreditsEnd rules alone, for single-marker writes (update, delete, bulk apply/delete,
        /// set-from-end). Those paths never enforced the intro rules, and #260 does not change that.
        /// </summary>
        public static string ValidateCreditsEnd(long? creditsStart, long? creditsEnd, bool touchesCredits)
        {
            if (!touchesCredits || !creditsEnd.HasValue)
            {
                return null;
            }
            if (!creditsStart.HasValue)
            {
                return "CreditsEnd needs a CreditsStart before it; delete CreditsEnd first or set CreditsStart";
            }
            if (creditsEnd.Value < creditsStart.Value)
            {
                return "CreditsEnd must be greater than or equal to CreditsStart";
            }
            return null;
        }
    }
}
