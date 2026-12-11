// Administration → Operations: what an operator checks first. Refused
// requests (failed sign-ins, 429s, anonymous uploads over budget – counted in
// modules/platform/ops-events.ts), storage per workspace against its quota, the mail
// queue, failing webhooks, the last run and error of background workers, an
// export of the activity log, health alerts to a webhook of the operator and
// a scheduled maintenance notice shown to everyone. Administrators only;
// API tokens never reach any of it (app/api/admin/operations/handler.ts).
import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import { and, count as countRows, desc, eq, gt, gte, isNotNull, isNull, lt, lte, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { audit } from "@/modules/platform/db";
import { changes, orm } from "@/modules/platform/orm";
import { auditTable } from "@/modules/platform/db-schema/audit";
import { calendarSyncMappingsTable } from "@/modules/platform/db-schema/calendar-sync-mappings";
import { instanceSettingsTable } from "@/modules/platform/db-schema/instance-settings";
import { issueSyncMapsTable } from "@/modules/platform/db-schema/issue-sync-maps";
import { opsEventsTable } from "@/modules/platform/db-schema/ops-events";
import { opsWorkersTable } from "@/modules/platform/db-schema/ops-workers";
import { usersTable } from "@/modules/platform/db-schema/users";
import { webhookDeliveriesTable } from "@/modules/platform/db-schema/webhook-deliveries";
import { webhooksTable } from "@/modules/platform/db-schema/webhooks";
import { workspacesTable } from "@/modules/platform/db-schema/workspaces";
import { opsAlertsTable } from "@/modules/admin/db-schema/ops-alerts";
import { HttpError } from "@/modules/platform/http-error";
import { CSV_FORMULA } from "@/modules/shared/cell-text";
import { ct } from "@/modules/platform/content-locale";
import { flushOpsEvents, opsEventKinds, type OpsEventKind } from "@/modules/platform/ops-events";
import { sweepIdempotencyKeys } from "@/modules/platform/idempotency";
import { instanceMetrics, workspaceUsage } from "./instance-ops";
import { mailStatus } from "@/modules/notifications/mail";
import { scheduledBackupStatus } from "./scheduled-backup";
import { markdownExportStatus } from "./scheduled-markdown-export";
import { ldapStatus } from "@/modules/auth/ldap-auth";
import { instanceAiSettings } from "@/modules/ai/settings";
import { instanceSettings } from "@/modules/instance/instance-settings";
import { anonymousBytesToday } from "@/modules/platform/anonymous-budget";
import { safeSend } from "@/modules/platform/safe-fetch";
import { openSecret, sealSecret } from "@/modules/platform/secret-box";
import { requireAdmin } from "@/modules/workspaces/permissions";
import type { Identity } from "@/modules/shared/types";
import { securityDetail, securityRules, type SecurityRule } from "@/modules/auth/security-kinds";
import { sweepSecurityEvents } from "@/modules/auth/security-events";
import { sweepPendingDomains } from "@/modules/publishing/custom-domains";
import { opsMessengerAdmins, queueOpsAlert } from "@/modules/notifications/messengers";
import { openWebhookUrl } from "@/modules/platform/sealed-values";
import { mapAsync } from "@/modules/shared/each-async";
import { leaderDuty } from "@/modules/platform/cluster/leader";
import { instanceNoticesChanged } from "@/modules/workspaces/workspace-live";

const DAY = 86_400_000;

// Administrators in the browser only: API tokens never administer, not even
// those of administrators.
export function requireOpsAdmin(user: Identity) {
  if (user.apiScope) throw new HttpError(403, "Mit einem API-Token nicht möglich.");
  requireAdmin(user);
  return user;
}
// Refusal counters are kept this long (the dashboard shows two weeks).
const KEEP_EVENTS_DAYS = 35;
// Failed sign-ins within an hour that raise the alert.
export const LOGIN_ALERT_THRESHOLD = 50;
// Share of the quota from which a workspace counts as nearly full.
const STORAGE_ALERT_SHARE = 0.9;

// The local calendar day (server time zone), as in the time reports.
const localDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// The number of rows of a table that match.
const countOf = async (table: PgTable, where?: SQL) => Number((await orm.select({ n: countRows() }).from(table).where(where))[0]?.n || 0);
const oe = opsEventsTable,
  alerts = opsAlertsTable;

/* ---------- Refused requests ---------- */

export async function opsEventSummary(now = Date.now(), days = 14) {
  await flushOpsEvents();
  const count = async (kind: OpsEventKind, since: number) => await countOf(oe, and(eq(oe.kind, kind), gte(oe.at, since)));
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const series = new Map<string, Record<OpsEventKind, number>>();
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    series.set(localDay(d.getTime()), { login_failure: 0, rate_limited: 0, anonymous_refused: 0, login_success: 0 });
  }
  for (const e of (await orm.select({ kind: oe.kind, at: oe.at }).from(oe).where(gte(oe.at, start.getTime()))) as { kind: OpsEventKind; at: number }[]) {
    const day = series.get(localDay(e.at));
    if (day && e.kind in day) day[e.kind]++;
  }
  return {
    totals: Object.fromEntries(
      await mapAsync(opsEventKinds, async (kind) => [kind, { hour: await count(kind, now - 3600_000), day: await count(kind, now - DAY), week: await count(kind, now - 7 * DAY) }]),
    ) as Record<OpsEventKind, { hour: number; day: number; week: number }>,
    days: [...series].map(([day, counts]) => ({ day, ...counts })),
    anonymousBytesToday: await anonymousBytesToday("*", now),
  };
}

export async function sweepOpsEvents(now = Date.now()) {
  await flushOpsEvents();
  await orm.delete(oe).where(lt(oe.at, now - KEEP_EVENTS_DAYS * DAY));
  await orm.delete(alerts).where(lt(alerts.sent_at, now - 90 * DAY));
  // The restart history after 30 days, and the log files of containers
  // that are long gone (modules/admin/restarts/history.ts).
  await (await import("@/modules/admin/restarts/history")).sweepRestartEvents(now);
}

/* ---------- Background workers ---------- */

export type WorkerStatus = {
  key: "backup" | "markdown-export" | "ai" | "calendar-sync" | "issue-sync" | "ldap-sync";
  active: boolean;
  lastRun: number | null;
  error: string | null;
  errorAt: number | null;
  detail?: string;
};

const workerRow = async (name: string) =>
  (await orm.select({ last_run: opsWorkersTable.last_run, last_error: opsWorkersTable.last_error, error_at: opsWorkersTable.error_at }).from(opsWorkersTable).where(eq(opsWorkersTable.name, name)).limit(1))[0];

export async function workerStatuses(now = Date.now()): Promise<WorkerStatus[]> {
  const result: WorkerStatus[] = [];
  const backup = await scheduledBackupStatus();
  result.push({
    key: "backup",
    active: backup.enabled,
    lastRun: backup.last?.at ?? null,
    error: backup.last?.error ?? null,
    errorAt: backup.last?.error ? backup.last.at : null,
    detail: backup.target,
  });
  const exports = await markdownExportStatus();
  const latest = Math.max(0, ...exports.runs.map((r) => r.at));
  const failed = exports.runs.filter((r) => r.error && r.at >= latest - 3600_000);
  result.push({
    key: "markdown-export",
    active: exports.pages.length > 0,
    lastRun: latest || null,
    error: failed[0]?.error ?? null,
    errorAt: failed[0]?.at ?? null,
  });
  const ai = await workerRow("ai");
  let aiOn = false;
  try {
    aiOn = (await instanceAiSettings()).enabled;
  } catch {}
  result.push({ key: "ai", active: aiOn, lastRun: ai?.last_run ?? null, error: ai?.last_error ?? null, errorAt: ai?.error_at ?? null });
  const cs = calendarSyncMappingsTable;
  const failingMapping = and(isNotNull(cs.last_error), gt(cs.failures, 0));
  const [calendar] = await orm
    .select({ n: countRows(), last: sql<number | null>`max(${cs.last_sync_at})`, failing: sql<number>`sum(case when ${failingMapping} then 1 else 0 end)` })
    .from(cs);
  const calendarError = calendar?.failing
    ? (await orm.select({ last_error: cs.last_error }).from(cs).where(failingMapping).orderBy(desc(cs.next_at)).limit(1))[0]?.last_error ?? null
    : null;
  result.push({
    key: "calendar-sync",
    active: !!calendar?.n,
    lastRun: calendar?.last ?? null,
    // A mapping that fails right now: its error counts as current.
    error: calendarError,
    errorAt: calendarError ? now : null,
    detail: calendar?.n ? `${calendar.failing || 0}/${calendar.n}` : undefined,
  });
  const issues = await workerRow("issue-sync");
  const maps = await countOf(issueSyncMapsTable);
  result.push({ key: "issue-sync", active: maps > 0, lastRun: issues?.last_run ?? null, error: issues?.last_error ?? null, errorAt: issues?.error_at ?? null });
  const ldap = await ldapStatus();
  result.push({
    key: "ldap-sync",
    active: ldap.configured,
    lastRun: ldap.lastSync?.at ?? null,
    error: ldap.lastSync && !ldap.lastSync.ok ? ldap.lastSync.error || "LDAP" : null,
    errorAt: ldap.lastSync && !ldap.lastSync.ok ? ldap.lastSync.at : null,
  });
  return result;
}

/* ---------- Webhooks, storage, overview ---------- */

export async function webhookFailures() {
  const d = webhookDeliveriesTable,
    w = webhooksTable,
    ws = workspacesTable;
  const recent = await orm
    .select({ id: w.id, url: w.url, workspace: ws.name, error: d.error, status: d.status, attempts: d.attempts, at: d.next_at })
    .from(d)
    .innerJoin(w, eq(w.id, d.webhook_id))
    .leftJoin(ws, eq(ws.id, w.workspace_id))
    .where(and(isNull(d.delivered_at), gt(d.attempts, 0)))
    .orderBy(desc(d.next_at))
    .limit(8);
  return {
    retrying: await countOf(d, and(isNull(d.delivered_at), gt(d.attempts, 0), lt(d.attempts, 6))),
    givenUp: await countOf(d, and(isNull(d.delivered_at), gte(d.attempts, 6))),
    // The host only: paths and queries of webhook addresses may hold secrets.
    recent: recent.map((r) => {
      let host = "";
      try {
        host = new URL(openWebhookUrl(r)).host;
      } catch {}
      return { host, workspace: r.workspace || "", error: r.error || (r.status ? `HTTP ${r.status}` : ""), attempts: r.attempts, at: r.at };
    }),
  };
}

export async function storageByWorkspace() {
  const names = new Map((await orm.select({ id: workspacesTable.id, name: workspacesTable.name }).from(workspacesTable)).map((w) => [w.id, w.name]));
  return (await workspaceUsage())
    .map((w) => ({ id: w.id, name: names.get(w.id) || "", bytes: w.bytes, quotaMb: w.effectiveQuotaMb }))
    .sort((a, b) => b.bytes - a.bytes);
}

export async function opsOverview(now = Date.now()) {
  const metrics = await instanceMetrics();
  return {
    events: await opsEventSummary(now),
    storage: { databaseBytes: metrics.databaseBytes, uploadBytes: metrics.uploadBytes, workspaces: await storageByWorkspace() },
    mail: await mailStatus(),
    webhooks: await webhookFailures(),
    workers: await workerStatuses(now),
    alerts: await alertSettingsForAdmin(),
    maintenance: await storedMaintenance(),
  };
}
export type OpsOverview = Awaited<ReturnType<typeof opsOverview>>;

/* ---------- Activity log export ---------- */

const dateParam = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const auditExportSchema = z.object({
  from: dateParam.optional(),
  to: dateParam.optional(),
  format: z.enum(["csv", "json"]).default("csv"),
});
// The activity log between two days (UTC, as stored), newest first.
export async function auditExport(input: unknown) {
  const { from, to, format } = auditExportSchema.parse(input);
  if (from && to && from > to) throw new HttpError(400, "Das Startdatum liegt nach dem Enddatum.");
  const a = auditTable,
    u = usersTable;
  const rows = (await orm
    .select({ created_at: a.created_at, name: u.name, email: u.email, action: a.action, resource_id: a.resource_id, detail: a.detail })
    .from(a)
    .leftJoin(u, eq(u.id, a.actor_id))
    .where(and(from ? gte(a.created_at, `${from} 00:00:00`) : undefined, to ? lte(a.created_at, `${to} 23:59:59`) : undefined))
    .orderBy(desc(a.created_at))
    .limit(200000)) as { created_at: string; name: string | null; email: string | null; action: string; resource_id: string; detail: string }[];
  const name = `flowplan-audit-${from || "start"}-${to || localDay(Date.now())}`;
  if (format === "json")
    return {
      name: `${name}.json`,
      type: "application/json; charset=utf-8",
      body: JSON.stringify(
        rows.map((r) => ({ at: r.created_at.replace(" ", "T") + "Z", person: r.name, email: r.email, action: r.action, resource: r.resource_id, detail: r.detail })),
        null,
        1,
      ),
    };
  const cell = (v: unknown) => {
    const text = String(v ?? "");
    // Spreadsheet programs must not run formulas from the log.
    const safe = CSV_FORMULA.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const csv = [
    [ct("Zeitpunkt (UTC)", "Time (UTC)"), ct("Person", "Person"), ct("E-Mail", "Email"), ct("Aktion", "Action"), ct("Ressource", "Resource"), ct("Details", "Details")]
      .map(cell)
      .join(";"),
    ...rows.map((r) => [r.created_at, r.name, r.email, r.action, r.resource_id, r.detail].map(cell).join(";")),
  ].join("\r\n");
  return { name: `${name}.csv`, type: "text/csv; charset=utf-8", body: "﻿" + csv };
}

/* ---------- Settings stored next to the instance settings ---------- */

async function readSetting<T>(key: string): Promise<T | null> {
  const [row] = await orm.select({ value: instanceSettingsTable.value }).from(instanceSettingsTable).where(eq(instanceSettingsTable.key, key)).limit(1);
  try {
    return row ? (JSON.parse(row.value) as T) : null;
  } catch {
    return null;
  }
}
async function writeSetting(key: string, value: unknown) {
  const t = instanceSettingsTable;
  if (value === null) await orm.delete(t).where(eq(t.key, key));
  else
    await orm
      .insert(t)
      .values({ key, value: JSON.stringify(value) })
      .onConflictDoUpdate({ target: t.key, set: { value: sql`excluded.value` } });
}

/* ---------- Health alerts ---------- */

// litestream_stuck: the Litestream replica in the bucket is stuck
// (modules/admin/litestream-health.ts) – sent once per incident, not once a day.
// unexpected_restart: a crash, or two unexpected restarts within an hour
// (modules/admin/restarts/history.ts) – also once per incident.
export const alertEvents = ["backup_failed", "storage_high", "worker_error", "login_failures", "security", "litestream_stuck", "unexpected_restart"] as const;
export type AlertEvent = (typeof alertEvents)[number];
type StoredAlerts = { url: string; events: AlertEvent[]; secret: string; version?: number };
const ALERTS_KEY = "opsAlerts";
const allowPrivate = () => process.env.FLOWPLAN_WEBHOOK_ALLOW_PRIVATE === "true";

async function storedAlerts(): Promise<(StoredAlerts & { plainSecret: string }) | null> {
  const stored = await readSetting<StoredAlerts>(ALERTS_KEY);
  if (!stored?.url) return null;
  let plainSecret = "";
  try {
    plainSecret = openSecret(stored.secret, "ops-alerts");
  } catch {}
  const events = (stored.events || []).filter((e) => alertEvents.includes(e));
  // Saved before security incidents existed: they are reported as well.
  if (!stored.version && !events.includes("security")) events.push("security");
  // … and before the stuck Litestream replica (version 3).
  if ((stored.version ?? 0) < 3 && !events.includes("litestream_stuck")) events.push("litestream_stuck");
  // … and before unexpected restarts (version 4).
  if ((stored.version ?? 0) < 4 && !events.includes("unexpected_restart")) events.push("unexpected_restart");
  return { ...stored, events, plainSecret };
}
// Whether alerts go to a webhook at all (the monitoring overview's quick
// actions offer "Check alerts" only then) – without opening the secret.
export async function alertsConfigured() {
  return !!(await readSetting<StoredAlerts>(ALERTS_KEY))?.url;
}
export async function alertSettingsForAdmin() {
  const stored = await storedAlerts();
  return {
    url: stored?.url || "",
    events: stored?.events || [...alertEvents],
    // Shown to administrators to verify the X-Flowplan-Signature header.
    secret: stored?.plainSecret || "",
    sent: await orm
      .select({ event: alerts.event, day: alerts.day, sent_at: alerts.sent_at, status: alerts.status, error: alerts.error })
      .from(alerts)
      .orderBy(desc(alerts.sent_at))
      .limit(10),
  };
}
const alertsSchema = z.object({
  url: z.string().trim().max(500),
  events: z.array(z.enum(alertEvents)).max(alertEvents.length),
  newSecret: z.boolean().optional(),
});
export async function saveAlertSettings(actorId: string, input: unknown) {
  const { url, events, newSecret } = alertsSchema.parse(input);
  if (!url) {
    await writeSetting(ALERTS_KEY, null);
    await audit(actorId, "admin.ops.alerts", "instance", "off");
    return await alertSettingsForAdmin();
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new HttpError(400, "Ungültige Webhook-Adresse.");
  }
  if (parsed.protocol !== "https:" && !(allowPrivate() && parsed.protocol === "http:"))
    throw new HttpError(400, "Die Webhook-Adresse muss mit https:// beginnen.");
  const previous = await storedAlerts();
  const secret = !newSecret && previous?.plainSecret ? previous.plainSecret : randomBytes(24).toString("base64url");
  await writeSetting(ALERTS_KEY, { url: parsed.toString(), events: [...new Set(events)], secret: sealSecret(secret, "ops-alerts"), version: 4 });
  await audit(actorId, "admin.ops.alerts", "instance", parsed.host);
  return await alertSettingsForAdmin();
}

// The conditions that hold right now, with a short description each.
// `storage`: the workspaces' usage when the caller already has it (the
// apps' admin widgets keep it for a minute, modules/mobile/mobile-admin.ts, #1055).
export async function activeAlerts(
  now = Date.now(),
  storage?: { id: string; name: string; bytes: number; quotaMb: number }[],
): Promise<{ event: AlertEvent; detail: string }[]> {
  const result: { event: AlertEvent; detail: string }[] = [];
  const backup = await scheduledBackupStatus();
  if (backup.enabled && backup.last?.error) result.push({ event: "backup_failed", detail: backup.last.error });
  const full = (storage ?? (await storageByWorkspace())).filter((w) => w.quotaMb > 0 && w.bytes >= w.quotaMb * 1024 * 1024 * STORAGE_ALERT_SHARE);
  if (full.length)
    result.push({
      event: "storage_high",
      detail: full.map((w) => `${w.name || w.id}: ${Math.round((w.bytes / (w.quotaMb * 1024 * 1024)) * 100)} %`).join(", "),
    });
  const failing = (await workerStatuses(now)).filter((w) => w.active && w.error && (w.errorAt ?? 0) >= now - DAY);
  if (failing.length) result.push({ event: "worker_error", detail: failing.map((w) => `${w.key}: ${w.error}`).join("; ").slice(0, 500) });
  await flushOpsEvents();
  const logins = await countOf(oe, and(eq(oe.kind, "login_failure"), gte(oe.at, now - 3600_000)));
  if (logins >= LOGIN_ALERT_THRESHOLD) result.push({ event: "login_failures", detail: String(logins) });
  const replica = await (await import("./litestream-health")).openLitestreamIncident().catch(() => null);
  if (replica)
    result.push({
      event: "litestream_stuck",
      detail: [
        replica.files !== null && replica.oldestAt !== null ? `${replica.files}${replica.truncated ? "+" : ""} L0` : null,
        replica.memory ? `Litestream ${Math.round(replica.memory.rss / 1024 / 1024)} MB` : null,
        replica.repair,
      ]
        .filter(Boolean)
        .join(", "),
    });
  const restarts = await (await import("@/modules/admin/restarts/history")).openRestartIncident(now).catch(() => null);
  if (restarts) result.push({ event: "unexpected_restart", detail: String(restarts.restarts) });
  return result;
}

const alertTitle = (event: AlertEvent | "test") =>
  ({
    backup_failed: ct("Backup fehlgeschlagen", "Backup failed"),
    storage_high: ct("Speicher > 90 %", "Storage > 90 %"),
    worker_error: ct("Worker-Fehler", "Worker error"),
    login_failures: ct("Viele fehlgeschlagene Anmeldungen", "Many failed sign-ins"),
    security: ct("Sicherheitsvorfall", "Security incident"),
    litestream_stuck: ct("Litestream-Replik hängt", "Litestream replica stuck"),
    unexpected_restart: ct("Unerwartete Neustarts", "Unexpected restarts"),
    test: ct("Test-Benachrichtigung", "Test notification"),
  })[event];

async function deliver(config: { url: string; plainSecret: string }, event: AlertEvent | "test", detail: string, now: number, extra: Record<string, string> = {}) {
  const body = JSON.stringify({
    event: `ops.${event}`,
    title: alertTitle(event),
    detail,
    ...extra,
    instance: (await instanceSettings()).name || "Flowplan",
    url: process.env.APP_URL || "",
    at: new Date(now).toISOString(),
  });
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "Flowplan-Alerts",
    "X-Flowplan-Event": `ops.${event}`,
    "X-Flowplan-Signature": `sha256=${createHmac("sha256", config.plainSecret).update(body).digest("hex")}`,
  };
  try {
    const answer = await safeSend(config.url, body, headers, { allowPrivate: allowPrivate() });
    return { status: answer.status, error: answer.status >= 200 && answer.status < 300 ? null : `HTTP ${answer.status}` };
  } catch (error) {
    return { status: null, error: String((error as Error)?.message || error).slice(0, 300) };
  }
}

// The title of an alert in a given language (chat apps of administrators).
const alertTitleIn = (event: AlertEvent) => (say: (de: string, en: string) => string) =>
  ({
    backup_failed: say("Backup fehlgeschlagen", "Backup failed"),
    storage_high: say("Speicher > 90 %", "Storage > 90 %"),
    worker_error: say("Worker-Fehler", "Worker error"),
    login_failures: say("Viele fehlgeschlagene Anmeldungen", "Many failed sign-ins"),
    security: say("Sicherheitsvorfall", "Security incident"),
    litestream_stuck: say("Litestream-Replik hängt", "Litestream replica stuck"),
    unexpected_restart: say("Unerwartete Neustarts", "Unexpected restarts"),
  })[event];

// Claims an alert of an event for a day (or incident): false when it was claimed before.
const claimAlert = async (event: AlertEvent, day: string, now: number) => (await changes(orm.insert(alerts).values({ event, day, sent_at: now }).onConflictDoNothing())) > 0;
const alertResult = async (event: AlertEvent, day: string, result: { status: number | null; error: string | null }) =>
  await orm.update(alerts).set({ status: result.status, error: result.error }).where(and(eq(alerts.event, event), eq(alerts.day, day)));

// Sends each configured alert that holds now, once per event and day: to
// the operator's webhook (its chosen events) and to the chat apps of
// administrators who want operations alerts there (modules/notifications/messengers.ts).
export async function checkHealthAlerts(now = Date.now()) {
  const config = await storedAlerts();
  const webhook = config?.plainSecret ? config : null;
  const admins = (await opsMessengerAdmins()).length > 0;
  if (!webhook && !admins) return [];
  const day = localDay(now);
  const sent: { event: AlertEvent; status: number | null; error: string | null }[] = [];
  for (const alert of await activeAlerts(now)) {
    // Sent once per incident when it is found (sendIncidentAlert).
    if (alert.event === "litestream_stuck" || alert.event === "unexpected_restart") continue;
    const toWebhook = !!webhook && webhook.events.includes(alert.event);
    if (!toWebhook && !admins) continue;
    // Claimed before sending, so two runs at once do not both send.
    if (!(await claimAlert(alert.event, day, now))) continue;
    if (admins) await queueOpsAlert(alertTitleIn(alert.event), alert.detail, now);
    if (!toWebhook) continue;
    const result = await deliver(webhook, alert.event, alert.detail, now);
    await alertResult(alert.event, day, result);
    sent.push({ event: alert.event, ...result });
  }
  return sent;
}

// An alert once per incident, right away (`key` names the incident; the
// stuck Litestream replica, modules/admin/litestream-health.ts; unexpected restarts,
// modules/admin/restarts/history.ts): to the operator's
// webhook when it chose the event, and to the administrators' chat apps.
export async function sendIncidentAlert(event: AlertEvent, key: string, detail: string, now = Date.now()) {
  const config = await storedAlerts();
  const webhook = config?.plainSecret && config.events.includes(event) ? config : null;
  const admins = (await opsMessengerAdmins()).length > 0;
  if (!webhook && !admins) return null;
  if (!(await claimAlert(event, key.slice(0, 80), now))) return null;
  if (admins) await queueOpsAlert(alertTitleIn(event), detail, now);
  if (!webhook) return { status: null, error: null };
  const result = await deliver(webhook, event, detail, now);
  await alertResult(event, key.slice(0, 80), result);
  return result;
}

// A new security incident (modules/auth/security-detect.ts), right away – not once
// a day like the health alerts. Not to the administrators' chat apps: the
// incident is also a notification of the kind "incident" for each of them
// (modules/auth/security-detect.ts), which reaches their chat apps by that kind.
export async function sendSecurityAlert(rule: SecurityRule, detail: string, now = Date.now()) {
  const config = await storedAlerts();
  if (!config?.plainSecret || !config.events.includes("security")) return null;
  const title = securityRules[rule];
  return deliver(config, "security", `${ct(title.de, title.en)}${detail ? ` – ${securityDetail(detail, ct)}` : ""}`, now, { rule, severity: title.severity });
}

export async function sendTestAlert(actorId: string) {
  const config = await storedAlerts();
  if (!config?.plainSecret) throw new HttpError(400, "Zuerst eine Webhook-Adresse speichern.");
  const result = await deliver(config, "test", ct("Die Benachrichtigungen kommen an.", "Notifications arrive."), Date.now());
  await audit(actorId, "admin.ops.alerts.test", "instance", result.error || String(result.status));
  return result;
}

/* ---------- Maintenance notice ---------- */

export type MaintenanceNotice = { message: string; start: number; end: number };
const MAINTENANCE_KEY = "maintenance";
export const maintenanceSchema = z
  .object({
    message: z.string().trim().min(1).max(300),
    start: z.number().int().positive(),
    end: z.number().int().positive(),
  })
  .nullable();

export async function storedMaintenance(): Promise<MaintenanceNotice | null> {
  return await readSetting<MaintenanceNotice>(MAINTENANCE_KEY);
}
// Shown to everyone from when it is saved until its end.
export async function maintenanceNotice(now = Date.now()): Promise<MaintenanceNotice | null> {
  const notice = await storedMaintenance();
  return notice && notice.end > now ? notice : null;
}
export async function saveMaintenance(actorId: string, input: unknown, now = Date.now()) {
  const notice = maintenanceSchema.parse(input);
  if (notice) {
    if (notice.end <= notice.start) throw new HttpError(400, "Das Ende der Wartung muss nach dem Beginn liegen.");
    if (notice.end <= now) throw new HttpError(400, "Das Ende der Wartung liegt in der Vergangenheit.");
  }
  await writeSetting(MAINTENANCE_KEY, notice);
  // Open tabs show or hide the banner now (#515).
  instanceNoticesChanged();
  await audit(actorId, "admin.ops.maintenance", "instance", notice ? `${new Date(notice.start).toISOString()} – ${new Date(notice.end).toISOString()}` : "off");
  return await storedMaintenance();
}

/* ---------- Worker ---------- */

const runtime = globalThis as unknown as { flowplanOpsTimer?: ReturnType<typeof setInterval>; flowplanOpsSwept?: number };
// Every ten minutes: counters written, health alerts checked; once a day the
// old counters go.
export function startOpsWorker() {
  if (runtime.flowplanOpsTimer) return;
  const tick = async () => {
    const now = Date.now();
    // Every instance writes its own counters; the sweeps and the alerts
    // are the leader's (cluster mode, modules/platform/cluster/leader.ts).
    await flushOpsEvents().catch((error) => console.error("Operations sweep failed", error));
    await leaderDuty("ops-sweeps", async () => {
      try {
        // Idempotency keys live 24 hours (modules/platform/idempotency.ts).
        await sweepIdempotencyKeys(now);
        // Custom domains left unverified for a week (modules/publishing/custom-domains.ts).
        await sweepPendingDomains(now);
        // Shared short-lived state: outcomes of background jobs past their
        // hour, expired print views and their staged copies.
        await (await import("@/modules/platform/background-jobs")).sweepBackgroundJobs(now);
        // What imports interrupted by the end of their process made
        // (modules/import-export/importers/batches.ts).
        await (await import("@/modules/import-export/importers/batches")).sweepAbandonedImports(now);
        await (await import("@/modules/import-export/print-snapshots")).sweepPrintSnapshots(now, { orphans: true });
        // Requests for someone after 30 days, with their notifications (#528).
        await (await import("@/modules/workspaces/share-requests")).sweepShareRequests(now);
        // Spam protection of anonymous forms (#847): used challenges,
        // senders past their ten minutes, counters past their week.
        await (await import("@/modules/forms/form-protection")).sweepFormProtection(now);
        if (now - (runtime.flowplanOpsSwept ?? 0) >= DAY) {
          await sweepOpsEvents(now);
          // Security events after their retention (modules/auth/security-events.ts).
          await sweepSecurityEvents(now);
          runtime.flowplanOpsSwept = now;
        }
      } catch (error) {
        console.error("Operations sweep failed", error);
      }
      await checkHealthAlerts(now).catch((error) => console.error("Health alerts failed", error));
    });
  };
  setTimeout(tick, 120_000).unref?.();
  runtime.flowplanOpsTimer = setInterval(tick, 10 * 60_000);
  runtime.flowplanOpsTimer.unref?.();
}
