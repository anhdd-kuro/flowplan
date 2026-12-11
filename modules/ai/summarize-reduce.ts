// The map-reduce of a long text and its limits (modules/ai/summarize.ts):
// out of the summary so a caller that only condenses a text – a recording's
// transcript (modules/calls/recording.ts), a board (modules/ai/whiteboard.ts),
// a journal review (modules/ai/journal-summary.ts) – does not import the
// whole summary, which loads the page content and the link candidates.
// Only the prompts and the shared mapLimited; summarize re-exports these
// names for its other callers.
import { mapLimited } from "@/modules/shared/each-async";
import { chunkSummaryPrompt, chunkText, cleanAnswer, combineSummaryPrompt, summaryLanguage, type AiLocale, type SummaryKind, type TextLanguage } from "./prompts";

export const SUMMARY_LIMITS = {
  // Characters per part: small for models on the own server (their context
  // is often only a few thousand tokens), larger for hosted ones.
  chunkChars: { local: 12_000, remote: 48_000 },
  // Parts at most (each one a request, see the rate limit in
  // modules/platform/action-limits.ts); beyond that the content is cut.
  maxChunks: 12,
  // Part summaries summarised at the same time.
  parallel: 2,
  // Database views.
  maxRecords: 300,
  recordDocumentChars: 1_200,
  // Transcripts and text sent from the browser.
  maxText: 200_000,
} as const;

export type SummaryPlan = {
  kind: SummaryKind;
  content: string;
  title?: string;
  note?: string;
  locale: AiLocale;
  // A fixed answer language (journal reviews: the interface's), else the
  // content's.
  language?: TextLanguage;
};

// The final prompt's input: the content itself, or – when it is longer than
// one part – the summaries of its parts, merged until they fit. `complete`
// answers one prompt (aiComplete in production, a stub in tests).
export async function reduceContent(
  plan: SummaryPlan,
  chunkChars: number,
  complete: (input: Awaited<ReturnType<typeof chunkSummaryPrompt>>) => Promise<string>,
) {
  const language = plan.language || summaryLanguage(plan.content, plan.locale);
  let content = plan.content.trim();
  let truncated = false;
  const max = chunkChars * SUMMARY_LIMITS.maxChunks;
  if (content.length > max) {
    content = content.slice(0, max);
    truncated = true;
  }
  let chunks = chunkText(content, chunkChars);
  if (chunks.length > SUMMARY_LIMITS.maxChunks) {
    chunks = chunks.slice(0, SUMMARY_LIMITS.maxChunks);
    truncated = true;
  }
  if (chunks.length <= 1) return { content, partial: false, parts: chunks.length, truncated, language };
  let partials = (
    await mapLimited(chunks, SUMMARY_LIMITS.parallel, (chunk, i) =>
      complete(chunkSummaryPrompt({ kind: plan.kind, content: chunk, part: i + 1, parts: chunks.length, language, title: plan.title })),
    )
  ).map((text, i) => `#### ${i + 1}/${chunks.length}\n${cleanAnswer(text)}`);
  // Still too long for one prompt: merge neighbours, level by level.
  for (let level = 0; level < 4 && partials.join("\n\n").length > chunkChars && partials.length > 1; level++) {
    const groups: string[][] = [[]];
    for (const partial of partials) {
      const group = groups[groups.length - 1];
      if (group.length >= 2 && [...group, partial].join("\n\n").length > chunkChars) groups.push([partial]);
      else group.push(partial);
    }
    partials = (
      await mapLimited(groups, SUMMARY_LIMITS.parallel, (group) =>
        group.length === 1 ? Promise.resolve(group[0]) : complete(combineSummaryPrompt({ kind: plan.kind, content: group.join("\n\n"), language })),
      )
    ).map(cleanAnswer);
  }
  return { content: partials.join("\n\n").slice(0, chunkChars * 2), partial: true, parts: chunks.length, truncated, language };
}
