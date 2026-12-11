// A blocked SSRF attempt (modules/platform/safe-fetch.ts) is a security
// event (modules/auth/security-events.ts), but platform sits below auth:
// the recorder registers its note here when it loads, and safe-fetch
// reports through it, so platform imports no auth module. Without a
// registration the attempt is still refused; only the event is missing.
// On globalThis because bundles may hold this module more than once: the
// last registration wins (as with the audit listeners in
// modules/platform/db.ts).
export type BlockedSsrfNote = (detail: string) => void;

const holder = globalThis as unknown as { flowplanBlockedSsrfNote?: BlockedSsrfNote };

export function registerBlockedSsrfNote(note: BlockedSsrfNote): void {
  holder.flowplanBlockedSsrfNote = note;
}

export function blockedSsrfNote(detail: string): void {
  holder.flowplanBlockedSsrfNote?.(detail);
}
