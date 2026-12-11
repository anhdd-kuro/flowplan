import type { AiFeature, AiStatus } from "@/modules/shared/features";

// Whether the feature can be used (boot.ai from the bootstrap). Cut verbatim
// out of modules/ai/client.ts, which re-exports it: the setup link dialog of
// admin shows the feature assistant only for a usable one.
export const aiUsable = (status: AiStatus | null | undefined, feature: AiFeature) => !!status?.features[feature]?.ok;

// Whether the AI may read this page (false: show "KI hat keinen Zugriff"). Cut verbatim out of
// modules/ai/client.ts, which re-exports it, for the on-device routes and the AI context that
// notebooks and whiteboards show.
export const aiPageReadable = (status: AiStatus | null | undefined, pageId: string) => !!status?.enabled && !status.excludedPages.includes(pageId);
