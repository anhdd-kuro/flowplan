// Verified pages (#806): building on owner and review date
// (modules/documents/page-review.ts). When the owner confirms a review ("Als geprüft
// markieren"), readers see "Geprüft bis <review date>"; once that date has
// come the badge turns into "Überprüfung fällig". A one-off review (no next
// date) shows "Geprüft am <day>". Pure, so the browser and the server
// answer alike (tests/page-verification.test.ts).

export type VerificationPage = {
  owner_id?: string | null;
  review_at?: string | null;
  verified_at?: string | null;
};
export type Verification =
  | { state: "none" }
  // Confirmed by the owner, valid until the next review date.
  | { state: "verified"; until: string; at: string }
  // Confirmed by the owner, no further review planned.
  | { state: "verified"; until: null; at: string }
  // The review date of a confirmed page has come: "Überprüfung fällig".
  | { state: "expired"; until: string; at: string };

// `today` as YYYY-MM-DD in the reader's calendar.
export function verificationOf(page: VerificationPage, today: string): Verification {
  if (!page.verified_at || !page.owner_id) return { state: "none" };
  const at = page.verified_at.slice(0, 10);
  if (!page.review_at) return { state: "verified", until: null, at };
  if (page.review_at <= today) return { state: "expired", until: page.review_at, at };
  return { state: "verified", until: page.review_at, at };
}

// Whether a page's review is overdue (the content manager's
// "Überfällige Prüfungen", the hint on the page).
export const reviewOverdue = (page: { review_at?: string | null }, today: string) => !!page.review_at && page.review_at <= today;

// Review dates and stored timestamps refer to their original calendar day.
export function dayLabel(day: string, _tag: string) {
  return /^\d{4}-\d{2}-\d{2}/.test(day) ? day.slice(0, 10) : day;
}
