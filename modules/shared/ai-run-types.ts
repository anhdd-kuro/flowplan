// The shapes of an AI request that the prompts (modules/shared/prompts.ts) build and the
// server runs, cut verbatim out of modules/ai/links.ts (PromptLink), modules/ai/providers.ts
// (ChatImage, ChatMessage) and modules/ai/run.ts (AiRunInput), which re-export them, so the
// prompts and the on-device AI of the browser need nothing of the ai module.

// What the prompt shows of a page: no id.
export type PromptLink = { handle: string; title: string; excerpt: string };

// Pictures go with a user message to models that understand images
// (handwriting recognition, modules/ai/handwriting.ts): base64 without a
// data: prefix. A model without vision answers with an error or ignores them.
export type ChatImage = { mime: "image/png" | "image/jpeg"; data: string };
export type ChatMessage = { role: "user" | "assistant"; content: string; images?: ChatImage[] };

export type AiRunInput = {
  system?: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
};
