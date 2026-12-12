// The five kinds of GitHub alerts (also Forgejo, Obsidian). Older callouts
// (data-callout="true") are notes.
export const CALLOUT_TYPES = ["note", "tip", "important", "warning", "caution"] as const;

export type CalloutType = (typeof CALLOUT_TYPES)[number];
