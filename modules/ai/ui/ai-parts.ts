// Classes shared by the AI's views (Tailwind unit U4+; the rules of
// app/globals.css they replace are in .claude/skills/sync-upstream/rewrites.json).

// "Thinking …" while an answer or a plan is on its way (Ask, actions): the
// text shimmers (keyframes ai-ask-shimmer); with reduced motion it is muted.
export const THINKING =
  "m-0 text-transparent bg-[linear-gradient(90deg,var(--muted)_0%,var(--muted)_35%,var(--text)_50%,var(--muted)_65%,var(--muted)_100%)] bg-size-[300%_100%] bg-clip-text animate-ai-shimmer motion-reduce:animate-none motion-reduce:bg-none motion-reduce:text-muted-foreground";
// The shimmering placeholder of a proposal that is still loading (Ask, AI fields).
export const PROPOSAL_LOADING =
  "h-16 rounded-md bg-[linear-gradient(90deg,var(--surface)_0%,var(--hover)_50%,var(--surface)_100%)] bg-size-[300%_100%] animate-ai-shimmer motion-reduce:animate-none";
