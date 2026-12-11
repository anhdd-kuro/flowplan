// Stored AI settings: the instance's (Administration → KI) and each
// person's (Settings → KI). API keys are kept only sealed (modules/platform/secrets.ts)
// in their own columns, are written but never read back by any view, and
// are deleted whenever the provider's kind or address changes – a stored
// key can never be sent to another host.
//
// Environment variables are the defaults until an administrator saves:
//   FLOWPLAN_AI=on                      master switch
//   FLOWPLAN_AI_PROVIDER=ollama|openai|anthropic|gemini
//   FLOWPLAN_AI_BASE_URL / OLLAMA_URL   address of the provider
//   FLOWPLAN_AI_MODEL, FLOWPLAN_AI_EMBEDDING_MODEL
//   FLOWPLAN_AI_REASONING_EFFORT        OpenAI-compatible only: reasoning_effort
//                                       of every chat request (none, low, …)
//   FLOWPLAN_AI_API_KEY / _FILE         never stored; used only while the
//                                       provider equals the one from the environment
//   FLOWPLAN_AI_ACCESS=everyone|selected, FLOWPLAN_AI_GUESTS=on,
//   FLOWPLAN_AI_USER_PROVIDERS=on, FLOWPLAN_AI_FEATURES=write,summarize,…
//   FLOWPLAN_AI_SEMANTIC_SEARCH=on      semantic search ("ask") with the
//                                       instance's embedding model
//   FLOWPLAN_AI_DEVICE=off              no on-device AI in the apps (Apple's
//                                       model; on unless switched off)
//   FLOWPLAN_AI_TOKENS=off              API tokens never reach AI and
//                                       transcription, even with the
//                                       "KI und Transkription" permission
import { readFileSync } from "node:fs";
import { z } from "zod";
import { HttpError } from "@/modules/platform/http-error";
import { and, eq, sql } from "drizzle-orm";
import { audit } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { aiInstanceTable } from "./db-schema/ai-instance";
import { aiUserPolicyTable } from "./db-schema/ai-user-policy";
import { aiUserSettingsTable } from "@/modules/platform/db-schema/ai-user-settings";
import { usersTable } from "@/modules/platform/db-schema/users";
import { requireAdmin } from "@/modules/workspaces/permissions";
import type { Identity } from "@/modules/shared/types";
import { AI_DEFAULTS, AI_FEATURE_IDS, AI_PROVIDER_KINDS, DEVICE_AI_MODES, FEATURE_DEFAULTS, REASONING_EFFORT_MAX, reasoningEffortValue, withFeatureDefaults, withoutDerivedFeatures, type AiFeature, type AiProviderKind } from "@/modules/shared/features";
import { keyHint, openSecret, sealSecret, secretsKeySource } from "@/modules/platform/secrets";
import { checkAiUrl } from "./transport";

export const aiProviderSchema = z.object({
  kind: z.enum(AI_PROVIDER_KINDS),
  baseUrl: z.string().trim().max(500),
  model: z.string().trim().max(200),
  embeddingModel: z.string().trim().max(200).default(""),
  // OpenAI-compatible only (#1048): `reasoning_effort` of every chat
  // request; empty or absent: not sent, the request stays as before.
  reasoningEffort: z
    .string()
    .trim()
    .toLowerCase()
    .max(REASONING_EFFORT_MAX, "Ungültiger Wert für reasoning_effort.")
    .regex(/^[a-z_-]*$/, "Ungültiger Wert für reasoning_effort.")
    .optional(),
});
export type AiProviderSettings = z.infer<typeof aiProviderSchema>;
export const AI_CURRENCIES = ["EUR", "USD", "CHF", "GBP"] as const;
export const aiPriceSchema = z.object({
  model: z.string().trim().min(1).max(120),
  input: z.number().min(0).max(100_000),
  output: z.number().min(0).max(100_000),
});
export type AiPrice = z.infer<typeof aiPriceSchema>;
// The cost of tokens of a model with its price per million tokens; null
// without a price. Model names compare ignoring case and the "models/" prefix.
export const priceKey = (model: string) => model.trim().toLowerCase().replace(/^models\//, "");
export function costOf(prices: AiPrice[], model: string, tokensIn: number, tokensOut: number): number | null {
  const key = priceKey(model);
  const price = key ? prices.find((p) => priceKey(p.model) === key) : undefined;
  return price ? (tokensIn / 1e6) * price.input + (tokensOut / 1e6) * price.output : null;
}
// How capable a model counts: its price for a million tokens in and out,
// -1 without one (unpriced below priced).
export const priceRank = (prices: AiPrice[], model: string) => costOf(prices, model, 1e6, 1e6) ?? -1;
export const aiFeatureFlags = z.object(Object.fromEntries(AI_FEATURE_IDS.map((id) => [id, z.boolean().optional()])) as Record<AiFeature, z.ZodOptional<z.ZodBoolean>>);
// Also the shape of the instance settings file's "ai" section (modules/admin/settings-file.ts).
export const aiInstanceSchema = z.object({
  enabled: z.boolean(),
  provider: aiProviderSchema.nullable(),
  access: z.enum(["everyone", "selected"]),
  guests: z.boolean(),
  userProviders: z.boolean(),
  features: aiFeatureFlags,
  // Semantic search for "ask": embeddings of the workspace content with the
  // instance's embedding model (modules/ai/semantic.ts). Off unless switched on.
  semanticSearch: z.boolean().default(false),
  // Apple's on-device model in the apps for the light actions (modules/ai/
  // device.ts): independent of the switch above – nothing reaches this
  // server or a provider. On unless switched off.
  device: z.boolean().default(true),
  // API tokens with the "KI und Transkription" permission (#199,
  // modules/auth/api-tokens.ts) may use AI, transcription and meeting notes. On
  // unless switched off; each token still needs the permission.
  tokens: z.boolean().default(true),
  // Prices per million input and output tokens per model, entered by the
  // administrators (no price list is fetched) – for the estimated costs of
  // the AI statistics (modules/ai/ai-statistics.ts). Without a price: tokens only.
  prices: z.array(aiPriceSchema).max(50).default([]),
  currency: z.enum(AI_CURRENCIES).default("EUR"),
});
export type AiInstanceSettings = z.infer<typeof aiInstanceSchema>;
const userSchema = z.object({
  enabled: z.boolean(),
  features: aiFeatureFlags,
  source: z.enum(["instance", "user"]),
  scope: z.enum(["all", "selected"]),
  provider: aiProviderSchema.nullable(),
  // The on-device model (features.ts DEVICE_AI_MODES).
  device: z.enum(DEVICE_AI_MODES).default("prefer"),
  // The model of the instance's provider this person picked among those
  // their groups and roles allow (#538, modules/ai/model-policy.ts); '' = the
  // default (the most capable). Applied only while it is allowed.
  instanceModel: z.string().max(200).catch("").default(""),
});
export type AiUserSettings = z.infer<typeof userSchema>;

const on = (value: string | undefined) => /^(1|on|true|yes)$/i.test(value?.trim() || "");
// API keys go into HTTP headers: printable ASCII only, no spaces.
const apiKeySchema = z.string().trim().min(8).max(1000).regex(/^[\x21-\x7e]+$/, "Ungültiger API-Schlüssel.");
const sameEndpoint = (a: { kind: string; baseUrl: string }, b: { kind: string; baseUrl: string }) =>
  a.kind === b.kind && normalizeUrl(a.kind as AiProviderKind, a.baseUrl) === normalizeUrl(b.kind as AiProviderKind, b.baseUrl);
export const normalizeUrl = (kind: AiProviderKind, url: string) => (url.trim() || AI_DEFAULTS[kind].baseUrl).replace(/\/+$/, "").toLowerCase();

// ---- Environment ----

function envProvider(): AiProviderSettings | null {
  const raw = process.env.FLOWPLAN_AI_PROVIDER?.trim().toLowerCase();
  const kind = (AI_PROVIDER_KINDS as readonly string[]).includes(raw || "") ? (raw as AiProviderKind) : process.env.OLLAMA_URL?.trim() ? "ollama" : null;
  if (!kind) return null;
  return {
    kind,
    baseUrl: process.env.FLOWPLAN_AI_BASE_URL?.trim() || (kind === "ollama" ? process.env.OLLAMA_URL?.trim() : "") || AI_DEFAULTS[kind].baseUrl,
    model: process.env.FLOWPLAN_AI_MODEL?.trim() || AI_DEFAULTS[kind].model,
    embeddingModel: process.env.FLOWPLAN_AI_EMBEDDING_MODEL?.trim() ?? AI_DEFAULTS[kind].embeddingModel,
    ...envReasoningEffort(kind),
  };
}
// FLOWPLAN_AI_REASONING_EFFORT (#1048): only for an OpenAI-compatible
// provider; an invalid value is ignored (and reported once).
let reportedEffort = false;
function envReasoningEffort(kind: AiProviderKind): { reasoningEffort?: string } {
  const raw = process.env.FLOWPLAN_AI_REASONING_EFFORT?.trim();
  if (!raw || kind !== "openai") return {};
  const value = reasoningEffortValue(raw);
  if (!value && !reportedEffort) {
    reportedEffort = true;
    console.error("FLOWPLAN_AI_REASONING_EFFORT ist ungültig (nur a–z, _ und -, höchstens 32 Zeichen) und wird ignoriert.");
  }
  return value ? { reasoningEffort: value } : {};
}
function envKey(): string {
  let key = process.env.FLOWPLAN_AI_API_KEY?.trim() || "";
  const file = process.env.FLOWPLAN_AI_API_KEY_FILE?.trim();
  if (!key && file)
    try {
      key = readFileSync(file, "utf8").trim();
    } catch {
      console.error("FLOWPLAN_AI_API_KEY_FILE kann nicht gelesen werden.");
    }
  return key;
}
function envDefaults(): AiInstanceSettings {
  const listed = process.env.FLOWPLAN_AI_FEATURES?.trim();
  const features = listed ? listed.split(",").map((s) => s.trim()) : AI_FEATURE_IDS;
  return {
    enabled: on(process.env.FLOWPLAN_AI),
    provider: envProvider(),
    access: process.env.FLOWPLAN_AI_ACCESS?.trim() === "selected" ? "selected" : "everyone",
    guests: on(process.env.FLOWPLAN_AI_GUESTS),
    userProviders: on(process.env.FLOWPLAN_AI_USER_PROVIDERS),
    semanticSearch: on(process.env.FLOWPLAN_AI_SEMANTIC_SEARCH),
    device: !/^(0|off|false|no)$/i.test(process.env.FLOWPLAN_AI_DEVICE?.trim() || ""),
    tokens: !/^(0|off|false|no)$/i.test(process.env.FLOWPLAN_AI_TOKENS?.trim() || ""),
    // A listed older feature brings its newer ones along (FEATURE_DEFAULTS).
    features: Object.fromEntries(AI_FEATURE_IDS.map((id) => [id, features.includes(id) || (!!FEATURE_DEFAULTS[id] && features.includes(FEATURE_DEFAULTS[id]!))])) as Record<AiFeature, boolean>,
    prices: [],
    currency: "EUR",
  };
}

// ---- Instance ----

type Row = { config: string; key_cipher: string | null; key_hint: string };
const INSTANCE_KEY_AAD = "ai-key:instance";
const ai = aiInstanceTable;
const instanceRow = async (): Promise<Row | undefined> =>
  (await orm.select({ config: ai.config, key_cipher: ai.key_cipher, key_hint: ai.key_hint }).from(ai).where(eq(ai.id, 1)).limit(1))[0];
// Read on every use (route handlers run as separate module instances).
export async function instanceAiSettings(): Promise<AiInstanceSettings> {
  const defaults = envDefaults();
  let stored: Record<string, unknown> = {};
  try {
    stored = JSON.parse((await instanceRow())?.config || "{}");
  } catch {}
  // Features the environment lists count as set (FLOWPLAN_AI_FEATURES).
  const listed = process.env.FLOWPLAN_AI_FEATURES?.trim() ? defaults.features : {};
  const features = withFeatureDefaults({ ...defaults.features, ...((stored.features as object) || {}) }, { ...listed, ...((stored.features as object) || {}) });
  const parsed = aiInstanceSchema.safeParse({ ...defaults, ...stored, features });
  return parsed.success ? parsed.data : defaults;
}
export const featureAllowed = (settings: AiInstanceSettings, feature: AiFeature) => settings.features[feature] !== false;
// The feature switches as saved (without those that only follow another).
function storedFeatures(config: string | undefined): object | undefined {
  try {
    const features = JSON.parse(config || "{}").features;
    return features && typeof features === "object" ? features : undefined;
  } catch {
    return undefined;
  }
}

// The instance key: stored (sealed) or from the environment while the
// provider is the environment's one.
export async function instanceKey(): Promise<{ key: string; source: "stored" | "env" | null; unreadable: boolean }> {
  const row = await instanceRow();
  if (row?.key_cipher) {
    try {
      return { key: openSecret(row.key_cipher, INSTANCE_KEY_AAD), source: "stored", unreadable: false };
    } catch {
      return { key: "", source: "stored", unreadable: true };
    }
  }
  const provider = (await instanceAiSettings()).provider,
    env = envProvider(),
    key = envKey();
  if (key && provider && env && sameEndpoint(provider, env)) return { key, source: "env", unreadable: false };
  return { key: "", source: null, unreadable: false };
}

// The key after a save: a new one sealed (only with a provider), null
// removes it, absent keeps it; another kind or address drops the stored key,
// so a key never goes to another host.
function nextKey(row: Pick<Row, "key_cipher" | "key_hint"> | undefined, apiKey: string | null | undefined, before: AiProviderSettings | null, after: AiProviderSettings | null, aad: string) {
  if (typeof apiKey === "string") {
    if (!after) throw new HttpError(400, "Bitte zuerst einen KI-Anbieter wählen.");
    return { cipher: sealSecret(apiKey, aad), hint: keyHint(apiKey), change: "replaced" as const };
  }
  const moved = !!row?.key_cipher && (!after || !before || !sameEndpoint(after, before));
  if (moved || apiKey === null) return { cipher: null, hint: "", change: "removed" as const };
  return { cipher: row?.key_cipher ?? null, hint: row?.key_hint ?? "", change: "kept" as const };
}

async function saveInstanceRow(config: AiInstanceSettings, keyCipher: string | null, hint: string) {
  await orm
    .insert(ai)
    .values({ id: 1, config: JSON.stringify(config), key_cipher: keyCipher, key_hint: hint, updated_at: Date.now() })
    .onConflictDoUpdate({
      target: ai.id,
      set: { config: sql`excluded.config`, key_cipher: sql`excluded.key_cipher`, key_hint: sql`excluded.key_hint`, updated_at: sql`excluded.updated_at` },
    });
}

const adminInput = z.object({
  settings: z.unknown().optional(),
  // A new key, null to remove it, absent to keep it.
  apiKey: apiKeySchema.nullable().optional(),
});
export async function saveInstanceAi(user: Identity, raw: unknown) {
  assertSettingsCaller(user);
  requireAdmin(user);
  const b = adminInput.parse(raw);
  const current = await instanceAiSettings();
  const incoming = (b.settings && typeof b.settings === "object" ? b.settings : {}) as Record<string, unknown>;
  const row = await instanceRow();
  const next = aiInstanceSchema.parse({
    ...current,
    ...incoming,
    features: withoutDerivedFeatures({ ...current.features, ...((incoming.features as object) || {}) }, storedFeatures(row?.config), incoming.features as object | undefined),
  });
  if (next.provider?.baseUrl) checkAiUrl(next.provider.baseUrl, true);
  const key = nextKey(row, b.apiKey, current.provider, next.provider, INSTANCE_KEY_AAD);
  await saveInstanceRow(next, key.cipher, key.hint);
  await audit(user.id, "admin.ai", "instance", JSON.stringify({ enabled: next.enabled, device: next.device, provider: next.provider?.kind || null, key: key.change }));
  return await adminAiView();
}

// Who may use AI when access is "selected".
export async function setUserAiPolicy(user: Identity, raw: unknown) {
  assertSettingsCaller(user);
  requireAdmin(user);
  const b = z.object({ userId: z.uuid().or(z.string().min(1).max(100)), allowed: z.boolean() }).parse(raw);
  if (!(await orm.select({ one: sql`1` }).from(usersTable).where(eq(usersTable.id, b.userId)).limit(1)).length) throw new HttpError(404, "Benutzer nicht gefunden.");
  await orm
    .insert(aiUserPolicyTable)
    .values({ user_id: b.userId, allowed: b.allowed ? 1 : 0 })
    .onConflictDoUpdate({ target: aiUserPolicyTable.user_id, set: { allowed: sql`excluded.allowed` } });
  await audit(user.id, "admin.aiUser", b.userId, b.allowed ? "allowed" : "denied");
  return { ok: true, allowed: await aiAllowedUsers() };
}
export const aiAllowedUsers = async () => (await orm.select({ user_id: aiUserPolicyTable.user_id }).from(aiUserPolicyTable).where(eq(aiUserPolicyTable.allowed, 1))).map((r) => r.user_id);
export async function userAllowedByPolicy(userId: string, settings?: Awaited<ReturnType<typeof instanceAiSettings>>) {
  if (settings === undefined) settings = await instanceAiSettings();
  if (settings.access === "everyone") return true;
  return (await orm.select({ one: sql`1` }).from(aiUserPolicyTable).where(and(eq(aiUserPolicyTable.user_id, userId), eq(aiUserPolicyTable.allowed, 1))).limit(1)).length > 0;
}

// What the administration sees: never the key, only whether one is there.
export async function adminAiView() {
  const settings = await instanceAiSettings();
  const row = await instanceRow();
  const key = await instanceKey();
  const env = envProvider();
  let secrets: string = "file";
  try {
    secrets = secretsKeySource();
  } catch {}
  return {
    settings,
    key: { stored: !!row?.key_cipher, hint: row?.key_cipher ? row.key_hint : "", fromEnv: key.source === "env", unreadable: key.unreadable },
    env: { provider: env ? { kind: env.kind, baseUrl: env.baseUrl } : null, key: !!envKey() },
    secretsKey: secrets,
    allowedUsers: await aiAllowedUsers(),
  };
}

// ---- Per person ----

const defaultUser = (): AiUserSettings => ({
  enabled: true,
  features: {} as Record<AiFeature, boolean>,
  source: "instance",
  scope: "all",
  provider: null,
  device: "prefer",
  instanceModel: "",
});
type UserRow = Row & { user_id: string };
const us = aiUserSettingsTable;
const userRow = async (userId: string): Promise<UserRow | undefined> =>
  (await orm.select({ user_id: us.user_id, config: us.config, key_cipher: us.key_cipher, key_hint: us.key_hint }).from(us).where(eq(us.user_id, userId)).limit(1))[0];
export async function userAiSettings(userId: string): Promise<AiUserSettings> {
  let stored: Record<string, unknown> = {};
  try {
    stored = JSON.parse((await userRow(userId))?.config || "{}");
  } catch {}
  const parsed = userSchema.safeParse({ ...defaultUser(), ...stored, features: withFeatureDefaults({ ...((stored.features as object) || {}) }, stored.features as object | undefined) });
  return parsed.success ? parsed.data : defaultUser();
}
export const userAiKeyAad = (userId: string) => `ai-key:user:${userId}`;
export async function userKey(userId: string): Promise<{ key: string; stored: boolean; unreadable: boolean }> {
  const row = await userRow(userId);
  if (!row?.key_cipher) return { key: "", stored: false, unreadable: false };
  try {
    return { key: openSecret(row.key_cipher, userAiKeyAad(userId)), stored: true, unreadable: false };
  } catch {
    return { key: "", stored: true, unreadable: true };
  }
}
async function saveUserRow(userId: string, settings: AiUserSettings, cipher: string | null, hint: string) {
  await orm
    .insert(us)
    .values({ user_id: userId, config: JSON.stringify(settings), key_cipher: cipher, key_hint: hint, updated_at: Date.now() })
    .onConflictDoUpdate({
      target: us.user_id,
      set: { config: sql`excluded.config`, key_cipher: sql`excluded.key_cipher`, key_hint: sql`excluded.key_hint`, updated_at: sql`excluded.updated_at` },
    });
}

// AI settings are changed only in a signed-in browser session: never with
// an API token, never in a demo.
export function assertSettingsCaller(user: Identity) {
  if (user.apiScope) throw new HttpError(403, "Mit einem API-Token nicht erlaubt.");
  if (user.demo) throw new HttpError(403, "In der Demo nicht verfügbar. Registriere dich, um das zu nutzen.");
}

export const userAiPrefsInput = z.object({
  enabled: z.boolean().optional(),
  features: aiFeatureFlags.optional(),
  source: z.enum(["instance", "user"]).optional(),
  scope: z.enum(["all", "selected"]).optional(),
  device: z.enum(DEVICE_AI_MODES).optional(),
  // The personal model choice (#538): one of the allowed models; '' or
  // null: the default again.
  instanceModel: z.string().trim().max(200).nullable().optional(),
});
// The person's preferences over what is stored; fields left out keep their value.
export async function storeUserAiPrefs(userId: string, prefs: z.infer<typeof userAiPrefsInput>) {
  const current = await userAiSettings(userId);
  const row = await userRow(userId);
  const next = userSchema.parse({
    ...current,
    ...Object.fromEntries(Object.entries(prefs).filter(([, v]) => v !== undefined)),
    features: withoutDerivedFeatures({ ...current.features, ...(prefs.features || {}) }, storedFeatures(row?.config), prefs.features),
  });
  await saveUserRow(userId, next, row?.key_cipher ?? null, row?.key_hint ?? "");
}

const providerInput = z.object({
  provider: aiProviderSchema.nullable(),
  apiKey: apiKeySchema.nullable().optional(),
});
// The person's own provider (only when the administration allows it).
// Removing it is always possible.
export async function saveUserAiProvider(user: Identity, raw: unknown) {
  assertSettingsCaller(user);
  const b = providerInput.parse(raw);
  const current = await userAiSettings(user.id);
  const row = await userRow(user.id);
  if (b.provider && !(await instanceAiSettings()).userProviders)
    throw new HttpError(403, "Eigene KI-Anbieter sind auf dieser Instanz nicht erlaubt.");
  // Own providers are only reached through public https addresses.
  if (b.provider) checkAiUrl(b.provider.baseUrl || AI_DEFAULTS[b.provider.kind].baseUrl, false);
  const key = nextKey(row, b.apiKey, current.provider, b.provider, userAiKeyAad(user.id));
  const next = { ...current, provider: b.provider, ...(b.provider ? {} : { source: "instance" as const }) };
  await saveUserRow(user.id, next, key.cipher, key.hint);
  await audit(user.id, "ai.provider", user.id, JSON.stringify({ provider: b.provider?.kind || null, key: key.change }));
  return { ok: true };
}

export async function userKeyInfo(userId: string) {
  const row = await userRow(userId);
  const key = await userKey(userId);
  return { stored: !!row?.key_cipher, hint: row?.key_cipher ? row.key_hint : "", unreadable: key.unreadable };
}
