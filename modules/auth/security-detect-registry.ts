// The detection rules over the security events
// (modules/auth/security-detect.ts): the recorder
// (modules/auth/security-events.ts) writes an event and hands it to the
// detector registered here, so it does not import the rules – that import
// was the only path from the recorder back to the rules and held both, with
// everything that writes an event, in one import cycle. The rules file
// registers itself when it loads; every entry point loads it
// (docs/architecture/modules.md, "Security detection"). Without a
// registration the event is still stored and logged; only the detection
// (the incidents) is missing. On globalThis because bundles may hold this
// module more than once: the last registration wins, so an event is
// detected once, not once per bundle (as with the audit listeners in
// modules/platform/db.ts).
import type { SecurityEvent } from "./security-events";

export type SecurityDetector = (event: SecurityEvent) => Promise<unknown>;

const holder = globalThis as unknown as { flowplanSecurityDetector?: SecurityDetector };

export function registerSecurityDetector(detector: SecurityDetector): void {
  holder.flowplanSecurityDetector = detector;
}

export function registeredSecurityDetector(): SecurityDetector | undefined {
  return holder.flowplanSecurityDetector;
}
