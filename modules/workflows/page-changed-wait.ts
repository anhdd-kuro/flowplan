// How long a page-changed trigger waits after the last change of a burst
// (#829) – cut out of modules/workflows/nodes/triggers.ts so the event
// hooks (modules/workflows/hooks.ts) need not load the trigger outputs.

type Payload = Record<string, unknown>;

// "Wait after the last change" of a page-changed trigger (#829): the
// choices in seconds (0 = right away, still debounced by a second), and
// the defaults without one – 10 s while only the title changed, 2 minutes
// as soon as the content changed (typing).
export const PAGE_CHANGED_WAITS = [0, 10, 60, 120, 300] as const;
export const PAGE_CHANGED_TITLE_WAIT_MS = 10_000;
export const PAGE_CHANGED_CONTENT_WAIT_MS = 2 * 60_000;
export const PAGE_CHANGED_MIN_WAIT_MS = 1_000;
// How long a trigger waits after a burst of `changes` (all changes since its
// last run, not only the latest): null when none of them is one it watches.
export function pageChangedWait(config: Payload, changes: string[]): number | null {
  const what = (config.what as string[]) || ["title", "content"];
  const relevant = changes.filter((c) => what.includes(c));
  if (!relevant.length) return null;
  const wait = config.wait;
  if (typeof wait === "number" && (PAGE_CHANGED_WAITS as readonly number[]).includes(wait)) return Math.max(PAGE_CHANGED_MIN_WAIT_MS, wait * 1000);
  return relevant.includes("content") ? PAGE_CHANGED_CONTENT_WAIT_MS : PAGE_CHANGED_TITLE_WAIT_MS;
}
