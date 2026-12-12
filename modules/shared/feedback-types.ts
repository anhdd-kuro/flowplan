export const FEEDBACK_TARGETS = ["github", "form", "off"] as const;

export type FeedbackTarget = (typeof FEEDBACK_TARGETS)[number];

// What each person's boot data says (modules/admin-console/feedback-target.ts feedbackFor):
// with a form, its token – null when this person may not fill it in.
export type FeedbackView = { target: "github" } | { target: "off" } | { target: "form"; token: string | null };
