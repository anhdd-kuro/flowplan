import { formatTimestamp } from "./format-timestamp";

// 1 → "①" … 50 → "㊿", beyond that "(51)". Only the fallback of chips
// stored with a number whose segment is gone.
export function circled(n: number) {
  if (!Number.isInteger(n) || n < 1) return "";
  if (n <= 20) return String.fromCodePoint(0x2460 + n - 1);
  if (n <= 35) return String.fromCodePoint(0x3251 + n - 21);
  if (n <= 50) return String.fromCodePoint(0x32b1 + n - 36);
  return `(${n})`;
}

// A chip's text: the start of its segment as the transcript shows it
// ("08:17", "1:02:05" from an hour on; the segment's own time, counted from
// the meeting's start).
export const citeTime = (seconds: number) => formatTimestamp(seconds);
// What a chip shows: its segment's time when the segment is known (`segment`
// – looked up by the chip's sid in its meeting), else the time stored on the
// chip, else (older chips without a time) its number.
export function citeLabel(attrs: { n?: unknown; start?: unknown }, segment?: { start: number } | null) {
  if (segment && Number.isFinite(segment.start)) return citeTime(segment.start);
  const stored = attrs.start === null || attrs.start === undefined || attrs.start === "" ? NaN : Number(attrs.start);
  if (Number.isFinite(stored) && stored >= 0) return citeTime(stored);
  return circled(Number(attrs.n));
}
