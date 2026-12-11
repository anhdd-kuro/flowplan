// Security events facade: the recorder (modules/platform/security-recorder.ts)
// writes, logs and counts every event and registers the audit listener at
// load; this file registers the detection rules
// (modules/auth/security-detect.ts) with it, so importing this facade alone
// still detects every event in write order, exactly as the single file did.
// modules/workflows/notices.ts imports the recorder leaf directly: its
// kinds (workflow.limit, workflow.auto_paused) have no detection rule.
import { detectSecurity } from "./security-detect";
import { setSecurityDetector } from "@/modules/platform/security-recorder";

export * from "@/modules/platform/security-recorder";

setSecurityDetector(detectSecurity);
