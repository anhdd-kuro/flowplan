import { HttpError } from "@/modules/platform/http-error";
import { addresses, parseHeaders, parseMime, parseDate, type MimeAttachment } from "./mime-parse";
import { mailVerdict, sendgridVerdict, type MailVerdict } from "./mail-auth";

export type InboundMail = {
  from: string;
  to: string[];
  subject: string;
  text: string;
  html: string;
  messageId: string;
  date: Date | null;
  attachments: MimeAttachment[];
  // The sender check of the receiving server or provider (modules/capture/mail-auth.ts).
  auth?: MailVerdict;
};

export type SignatureFields = { timestamp: string; token: string; signature: string };

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const list = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap((x) => addresses(str(x))) : addresses(str(v)));
const fromBase64 = (v: unknown) => Buffer.from(str(v), "base64");
const cid = (v: unknown) => str(v).trim().replace(/^<|>$/g, "");
const toAttachment = (filename: string, contentType: string, data: Buffer, contentId = "", inline = false): MimeAttachment => ({
  filename: filename || "attachment",
  contentType: (contentType || "application/octet-stream").split(";")[0].trim().toLowerCase(),
  data,
  contentId,
  inline: inline || !!contentId,
});
export function fromMime(raw: Buffer | string): InboundMail {
  const m = parseMime(raw);
  return { from: m.from, to: [...m.to, ...m.cc, ...envelopeRecipients(m.headers)], subject: m.subject, text: m.text, html: m.html, messageId: m.messageId, date: m.date, attachments: m.attachments, auth: mailVerdict(m.headers, m.from) };
}
function envelopeRecipients(headers: Map<string, string[]>) {
  return ["delivered-to", "x-original-to", "envelope-to", "x-envelope-to"].flatMap((name) => (headers.get(name) || []).flatMap(addresses));
}

// Postmark inbound JSON.
function postmark(b: Record<string, unknown>): InboundMail {
  const headers = Array.isArray(b.Headers) ? (b.Headers as { Name?: string; Value?: string }[]) : [];
  const head = (name: string) => headers.find((h) => str(h.Name).toLowerCase() === name)?.Value || "";
  const full = (v: unknown) => (Array.isArray(v) ? (v as { Email?: string }[]).map((x) => str(x.Email).toLowerCase()).filter(Boolean) : []);
  const from = str((b.FromFull as { Email?: string } | undefined)?.Email).toLowerCase() || addresses(str(b.From))[0] || "";
  return {
    auth: mailVerdict(headers.map((h) => [str(h.Name), str(h.Value)] as [string, string]), from),
    from,
    to: [...(full(b.ToFull).length ? full(b.ToFull) : list(b.To)), ...full(b.CcFull), ...list(b.OriginalRecipient)],
    subject: str(b.Subject),
    text: str(b.TextBody),
    html: str(b.HtmlBody),
    messageId: cid(head("message-id")) || str(b.MessageID),
    date: parseDate(str(b.Date)),
    attachments: (Array.isArray(b.Attachments) ? (b.Attachments as Record<string, unknown>[]) : []).map((a) =>
      toAttachment(str(a.Name), str(a.ContentType), fromBase64(a.Content), cid(a.ContentID)),
    ),
  };
}
// The generic JSON format (also what a Cloudflare Email Worker can send):
// either `raw` (the whole message, as text or base64 in `rawBase64`) or the
// parsed fields.
function genericJson(b: Record<string, unknown>): InboundMail {
  if (typeof b.raw === "string" && b.raw) return fromMime(b.raw);
  if (typeof b.rawBase64 === "string" && b.rawBase64) return fromMime(fromBase64(b.rawBase64));
  const from = addresses(str(b.from))[0] || "";
  return {
    auth: typeof b.authenticationResults === "string" ? mailVerdict([["authentication-results", b.authenticationResults]], from) : "unknown",
    from,
    to: [...list(b.to), ...list(b.cc)],
    subject: str(b.subject),
    text: str(b.text),
    html: str(b.html),
    messageId: cid(b.messageId ?? b["message-id"] ?? b.messageID),
    date: parseDate(str(b.date)),
    attachments: (Array.isArray(b.attachments) ? (b.attachments as Record<string, unknown>[]) : []).map((a) =>
      toAttachment(str(a.filename ?? a.name), str(a.contentType ?? a.type), fromBase64(a.content ?? a.data), cid(a.contentId ?? a.cid), a.inline === true),
    ),
  };
}

const formText = (form: FormData, ...names: string[]) => {
  for (const name of names) {
    const v = form.get(name);
    if (typeof v === "string" && v) return v;
  }
  return "";
};
// Mailgun "store and notify"/forward: body-plain, body-html, attachment-N,
// content-id-map; body-mime for the MIME route.
async function mailgun(form: FormData): Promise<InboundMail> {
  const mime = formText(form, "body-mime");
  if (mime) return fromMime(mime);
  let headers: [string, string][] = [];
  try {
    headers = JSON.parse(formText(form, "message-headers") || "[]");
  } catch {
    headers = [];
  }
  const head = (name: string) => headers.find((h) => Array.isArray(h) && str(h[0]).toLowerCase() === name)?.[1] || "";
  let cidMap: Record<string, string> = {};
  try {
    cidMap = JSON.parse(formText(form, "content-id-map") || "{}");
  } catch {
    cidMap = {};
  }
  const byField = new Map(Object.entries(cidMap).map(([c, field]) => [field, cid(c)]));
  const attachments: MimeAttachment[] = [];
  for (const [name, value] of form.entries()) {
    if (!/^attachment-\d+$/.test(name) || typeof value === "string") continue;
    attachments.push(toAttachment(value.name, value.type, Buffer.from(await value.arrayBuffer()), byField.get(name) || ""));
  }
  const from = addresses(formText(form, "from", "From", "sender"))[0] || "";
  return {
    auth: mailVerdict(headers.filter((h) => Array.isArray(h)).map((h) => [str(h[0]), str(h[1])] as [string, string]), from),
    from,
    to: [...addresses(formText(form, "To", "to")), ...addresses(formText(form, "Cc", "cc")), ...addresses(formText(form, "recipient"))],
    subject: formText(form, "subject", "Subject"),
    text: formText(form, "body-plain", "stripped-text"),
    html: formText(form, "body-html", "stripped-html"),
    messageId: cid(formText(form, "Message-Id", "message-id") || head("message-id")),
    date: parseDate(formText(form, "Date", "date") || head("date")),
    attachments,
  };
}
// SendGrid Inbound Parse: from, to, subject, text, html, headers,
// attachment-info and attachmentN files; `email` in raw mode.
async function sendgrid(form: FormData): Promise<InboundMail> {
  const raw = formText(form, "email");
  if (raw) return fromMime(raw);
  const headers = parseHeaders(formText(form, "headers"));
  let info: Record<string, { filename?: string; name?: string; type?: string; "content-id"?: string }> = {};
  try {
    info = JSON.parse(formText(form, "attachment-info") || "{}");
  } catch {
    info = {};
  }
  let envelope: { to?: string[] } = {};
  try {
    envelope = JSON.parse(formText(form, "envelope") || "{}");
  } catch {
    envelope = {};
  }
  const attachments: MimeAttachment[] = [];
  for (const [name, value] of form.entries()) {
    if (!/^attachment\d+$/.test(name) || typeof value === "string") continue;
    const meta = info[name] || {};
    attachments.push(
      toAttachment(meta.filename || meta.name || value.name, meta.type || value.type, Buffer.from(await value.arrayBuffer()), cid(meta["content-id"])),
    );
  }
  const from = addresses(formText(form, "from"))[0] || "";
  return {
    auth: headers.get("authentication-results")?.length ? mailVerdict(headers, from) : sendgridVerdict(formText(form, "SPF"), formText(form, "dkim"), from),
    from,
    to: [...addresses(formText(form, "to")), ...addresses(formText(form, "cc")), ...(envelope.to || []).flatMap((t) => addresses(str(t)))],
    subject: formText(form, "subject"),
    text: formText(form, "text"),
    html: formText(form, "html"),
    messageId: cid(headers.get("message-id")?.[0]),
    date: parseDate(headers.get("date")?.[0] || ""),
    attachments,
  };
}
async function genericForm(form: FormData): Promise<InboundMail> {
  const raw = formText(form, "raw");
  if (raw) return fromMime(raw);
  const attachments: MimeAttachment[] = [];
  for (const [, value] of form.entries()) {
    if (typeof value === "string") continue;
    attachments.push(toAttachment(value.name, value.type, Buffer.from(await value.arrayBuffer())));
  }
  return {
    from: addresses(formText(form, "from"))[0] || "",
    to: [...addresses(formText(form, "to")), ...addresses(formText(form, "cc"))],
    subject: formText(form, "subject"),
    text: formText(form, "text"),
    html: formText(form, "html"),
    messageId: cid(formText(form, "messageId", "message-id")),
    date: parseDate(formText(form, "date")),
    attachments,
  };
}

export type InboundPayload = { mail: InboundMail; provider: string; signature?: SignatureFields };
// Turns a provider's POST into one mail. The format is recognised from the
// content type and the field names.
export async function parseInboundPayload(contentType: string, body: Buffer): Promise<InboundPayload> {
  const type = contentType.split(";")[0].trim().toLowerCase();
  if (type === "message/rfc822" || type === "text/plain") return { mail: fromMime(body), provider: "mime" };
  if (type === "application/json" || type.endsWith("+json")) {
    let b: unknown;
    try {
      b = JSON.parse(body.toString("utf8"));
    } catch {
      throw new HttpError(400, "Ungültige Anfrage.");
    }
    if (!b || typeof b !== "object" || Array.isArray(b)) throw new HttpError(400, "Ungültige Anfrage.");
    const o = b as Record<string, unknown>;
    if ("FromFull" in o || "TextBody" in o || "HtmlBody" in o || "MessageID" in o) return { mail: postmark(o), provider: "postmark" };
    return { mail: genericJson(o), provider: "generic" };
  }
  if (type === "multipart/form-data" || type === "application/x-www-form-urlencoded") {
    let form: FormData;
    try {
      form = await new Response(new Uint8Array(body), { headers: { "content-type": contentType } }).formData();
    } catch {
      throw new HttpError(400, "Ungültige Anfrage.");
    }
    const signature = form.get("signature")
      ? { timestamp: formText(form, "timestamp"), token: formText(form, "token"), signature: formText(form, "signature") }
      : undefined;
    if (form.has("body-plain") || form.has("body-html") || form.has("body-mime") || form.has("recipient") || form.has("attachment-count"))
      return { mail: await mailgun(form), provider: "mailgun", signature };
    if (form.has("envelope") || form.has("attachment-info") || form.has("email") || form.has("charsets"))
      return { mail: await sendgrid(form), provider: "sendgrid", signature };
    return { mail: await genericForm(form), provider: "generic", signature };
  }
  throw new HttpError(415, "Format nicht unterstützt.");
}
