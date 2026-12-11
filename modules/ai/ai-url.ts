// The address check for AI providers: which provider addresses are
// allowed (https only, never private or special addresses, unless an
// administrator configured the address). Cut out of transport.ts, whose
// HTTP client settings and resolve only need the check, not a request.
import { isIP } from "node:net";
import { HttpError } from "@/modules/platform/http-error";
import { privateAddress } from "@/modules/platform/ip-address";

// 502/504: the AI provider (or Ollama) failed – a failing third-party
// service, counted apart from Flowplan's own errors (#514); `host` where
// the address is known.
export class AiError extends HttpError {
  constructor(status: number, message: string, host?: string | URL | null) {
    super(status, message, status >= 502 && status <= 504 ? { service: "ai", host } : undefined);
  }
}

export const AI_MESSAGES = {
  unreachable: "Der KI-Anbieter ist nicht erreichbar.",
  timeout: "Der KI-Anbieter antwortet nicht rechtzeitig.",
  tooLarge: "Die Antwort des KI-Anbieters ist zu groß.",
  redirect: "Der KI-Anbieter leitet weiter. Weiterleitungen sind nicht erlaubt.",
  httpsOnly: "Nur https-Adressen ohne Zugangsdaten sind erlaubt.",
  internal: "Interne Adressen sind für eigene KI-Anbieter nicht erlaubt.",
  badUrl: "Ungültige Adresse des KI-Anbieters.",
  aborted: "Die KI-Anfrage wurde abgebrochen.",
  garbled: "Die Antwort des KI-Anbieters ist unverständlich.",
} as const;

export function checkAiUrl(raw: string, trusted: boolean): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AiError(400, AI_MESSAGES.badUrl);
  }
  if (url.username || url.password || !(url.protocol === "https:" || (trusted && url.protocol === "http:")))
    throw new AiError(400, AI_MESSAGES.httpsOnly);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!trusted && isIP(host) && privateAddress(host)) throw new AiError(400, AI_MESSAGES.internal);
  return url;
}
