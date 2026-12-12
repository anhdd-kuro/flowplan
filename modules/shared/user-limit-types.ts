export const USER_LIMIT_FIELDS = ["storageMb", "workspaces", "uploadMb", "transcriptionMinutes", "recordingMaxMinutes", "liveTranscription", "mediaServer", "publicMinAgeDays", "publicDaily"] as const;

export type UserLimitField = (typeof USER_LIMIT_FIELDS)[number];

// Where a value comes from: the account, a group (its key) or the default.
// For storage also the add-on groups added on top (`addons`, only when
// there are any; `base` is then the value before them) and, with an own
// value, the add-ons that were not added (`ignoredAddons`).
export type LimitAddon = { group: string; mb: number };

export type LimitSource = { from: "user" | "group" | "default"; group: string | null; base?: number; addons?: LimitAddon[]; ignoredAddons?: LimitAddon[] };
