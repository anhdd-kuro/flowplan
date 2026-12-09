// Contacts from the LDAP directory (issue #64): import people of an
// organizational unit into a contacts database and keep them in step,
// one way – the directory is the source, Flowplan follows.
//
// - The server, the search account and TLS are those of the LDAP sign-in
//   (modules/auth/ldap.ts: LDAP_URL, LDAP_BIND_DN/PASSWORD, LDAP_TLS_CA,
//   LDAP_STARTTLS, LDAP_TIMEOUT_MS). Contacts may use another base and
//   filter: LDAP_CONTACTS_BASE_DN / LDAP_CONTACTS_FILTER, or the values an
//   administrator sets in Administration → Anmeldung & SSO (stored values
//   win; the bind password is never stored, it stays in the environment).
//   LDAP_CONTACTS=off or the switch there turns the feature off.
// - Editors of a contacts database browse the OUs below the base (one level
//   at a time), see the people of an OU and import some of them, or the
//   whole OU including later arrivals ("ganze OU übernehmen"). Only people
//   of the organisation reach the directory (directoryAccess): instance
//   administrators, accounts that sign in with LDAP and full members of a
//   workspace somebody else created – never with only workspaces of their
//   own, and never as a guest of the database's workspace.
// - The attribute mapping only uses allowed attributes: those of the
//   default mapping plus LDAP_CONTACTS_ATTRIBUTES and the ones an
//   administrator adds in Administration → Anmeldung & SSO.
// - The sync (every LDAP_CONTACTS_SYNC_MINUTES, default 60, and "Jetzt
//   abgleichen") writes the mapped properties: they are read-only in
//   Flowplan (modules/contacts/contacts.ts). The free text and every other property stay
//   editable. Entries that left the directory are tagged "Nicht mehr im
//   Verzeichnis" and kept; a run that would mark more than half of the
//   records (at least five) stops instead – more likely a wrong
//   configuration than a mass departure.
// - Records are matched by entryUUID / objectGUID / nsUniqueId, else by DN,
//   so renamed or moved entries keep their record.
// - Every search is bounded (entries, buffered bytes, operation timeout of
//   the client) and runs outside the database transaction.
import { escapeFormattedCells } from "@/modules/platform/formatted-text";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { and, asc, count, desc, eq, isNotNull, isNull, ne, sql as dsql } from "drizzle-orm";
import { audit, id, one, transaction, onTransactionRollback, nowText, sql } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { contactLdapLinksTable } from "@/modules/platform/db-schema/contact-ldap-links";
import { contactLdapSourcesTable } from "@/modules/platform/db-schema/contact-ldap-sources";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import { directoryStatusTable } from "@/modules/platform/db-schema/directory-status";
import { filesTable } from "@/modules/platform/db-schema/files";
import { ldapAccountsTable } from "@/modules/platform/db-schema/ldap-accounts";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { pendingFileDeletionsTable } from "@/modules/platform/db-schema/pending-file-deletions";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { usersTable } from "@/modules/platform/db-schema/users";
import { workspaceGuestsTable } from "@/modules/platform/db-schema/workspace-guests";
import { adminUserIds } from "@/modules/auth/auth";
import { HttpError } from "@/modules/platform/http-error";
import { requirePage } from "@/modules/workspaces/permissions";
import { ct } from "@/modules/platform/content-locale";
import { enforceQuota } from "@/modules/admin/instance-ops";
import {
  LdapError,
  attr,
  escapeFilterValue,
  first,
  firstRdnValue,
  ldapServerConfig,
  parseLdapFilter,
  serviceBind,
  withConnection,
  type LdapConfig,
  type LdapConnection,
  type LdapEntry,
  type LdapFilter,
} from "@/modules/auth/ldap";
import { CONTACT_FIELDS, MISSING_TAGS, ensureOptions, requireContactsDatabase, syncBirthdaySeries, type ContactKey } from "./contacts";
import type { Field, Identity } from "@/modules/shared/types";
import { leaderDuty } from "@/modules/platform/cluster/leader";
import { workersPaused } from "@/modules/instance/instance-read-only";
import { publishUpload } from "@/modules/platform/storage";

export const DEFAULT_PERSON_FILTER = "(&(|(objectClass=inetOrgPerson)(objectClass=user)(objectClass=contact))(!(objectClass=computer)))";
const OU_FILTER = "(|(objectClass=organizationalUnit)(objectClass=container)(objectClass=organization)(objectClass=domain))";
// Contact property → directory attributes, the first one with a value wins.
export const DEFAULT_MAPPING: Partial<Record<ContactKey, string[]>> = {
  title: ["displayName", "cn"],
  firstName: ["givenName"],
  lastName: ["sn"],
  company: ["company", "o"],
  position: ["title"],
  email: ["mail"],
  phone: ["telephoneNumber"],
  mobile: ["mobile"],
  street: ["street", "streetAddress"],
  postalCode: ["postalCode"],
  city: ["l"],
  country: ["co", "c"],
  birthday: ["birthDate", "dateOfBirth"],
};
// The attributes a mapping may always use: those of the default mapping.
export const DEFAULT_ATTRIBUTES = [...new Set(Object.values(DEFAULT_MAPPING).flat())];
const UUID_ATTRIBUTES = ["entryUUID", "objectGUID", "nsUniqueId"];
const PHOTO_ATTRIBUTES = ["thumbnailPhoto", "jpegPhoto"];
const MAX_PHOTO = 256 * 1024;
const MAX_IMPORT = 500;
const MAX_OUS = 20;
const MAX_LINKS = 2000;

/* ---------- Settings ---------- */

const attributeName = z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,63}$/);
const settingsSchema = z.object({
  enabled: z.boolean(),
  baseDn: z.string().trim().max(1000),
  filter: z.string().trim().max(2000),
  intervalMinutes: z.number().int().min(15).max(1440),
  // Attributes allowed in mappings beyond those of the default mapping.
  attributes: z.array(attributeName).max(100),
});
export type ContactsLdapSettings = z.infer<typeof settingsSchema>;
const SETTINGS_KEY = "contacts.ldap.settings";

async function storedSettings(): Promise<Partial<ContactsLdapSettings>> {
  const [row] = await orm.select({ value: directoryStatusTable.value }).from(directoryStatusTable).where(eq(directoryStatusTable.key, SETTINGS_KEY)).limit(1);
  try {
    const parsed = settingsSchema.partial().safeParse(row ? JSON.parse(row.value) : {});
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}
// The effective settings and where each comes from.
export async function contactsLdapSettings() {
  const stored = await storedSettings();
  const envBase = process.env.LDAP_CONTACTS_BASE_DN?.trim() || "";
  const signInBase = process.env.LDAP_BASE_DN?.trim() || "";
  const baseDn = stored.baseDn || envBase || signInBase;
  const filter = stored.filter || process.env.LDAP_CONTACTS_FILTER?.trim() || DEFAULT_PERSON_FILTER;
  const envMinutes = Number(process.env.LDAP_CONTACTS_SYNC_MINUTES);
  const envAttributes = attributeList(process.env.LDAP_CONTACTS_ATTRIBUTES || "");
  const extraAttributes = stored.attributes || [];
  return {
    server: !!process.env.LDAP_URL?.trim(),
    enabled: stored.enabled ?? process.env.LDAP_CONTACTS?.trim().toLowerCase() !== "off",
    baseDn,
    baseDnSource: stored.baseDn ? "admin" : envBase ? "env" : signInBase ? "sign-in" : "none",
    filter,
    filterSource: stored.filter ? "admin" : process.env.LDAP_CONTACTS_FILTER?.trim() ? "env" : "default",
    intervalMinutes: stored.intervalMinutes || (Number.isFinite(envMinutes) && envMinutes >= 15 ? Math.min(1440, Math.round(envMinutes)) : 60),
    // Set here (admin) and from LDAP_CONTACTS_ATTRIBUTES (env); the allowed
    // attributes are those plus the ones of the default mapping.
    attributes: extraAttributes,
    envAttributes,
    allowedAttributes: uniqueAttributes([...DEFAULT_ATTRIBUTES, ...envAttributes, ...extraAttributes]),
  };
}
// Attribute names from a list separated by commas or spaces (invalid ones dropped).
export function attributeList(raw: string) {
  return uniqueAttributes(raw.split(/[\s,;]+/).filter((name) => attributeName.safeParse(name).success)).slice(0, 100);
}
// LDAP attribute names ignore case: the first spelling stays.
function uniqueAttributes(names: string[]) {
  const seen = new Set<string>();
  return names.filter((name) => !seen.has(name.toLowerCase()) && !!seen.add(name.toLowerCase()));
}
export async function contactsLdapConfig(): Promise<LdapConfig | null> {
  const settings = await contactsLdapSettings();
  if (!settings.enabled) return null;
  return ldapServerConfig(settings.baseDn);
}
export const contactsLdapAvailable = async () => !!(await contactsLdapConfig());
async function personFilter(): Promise<LdapFilter> {
  try {
    return parseLdapFilter((await contactsLdapSettings()).filter);
  } catch {
    return parseLdapFilter(DEFAULT_PERSON_FILTER);
  }
}

// Administration: changes are recorded (audit → security event).
export async function saveContactsLdapSettings(user: Identity, input: unknown) {
  if (!user.isAdmin) throw new HttpError(403, "Administrator-Gruppe erforderlich.");
  const next = settingsSchema.partial().parse(input);
  if (next.baseDn && !/^[^=,]+=[^=]/.test(next.baseDn)) throw new HttpError(400, "Bitte einen gültigen Basis-DN angeben.");
  if (next.attributes) next.attributes = uniqueAttributes(next.attributes);
  if (next.filter)
    try {
      parseLdapFilter(next.filter);
    } catch {
      throw new HttpError(400, "Der LDAP-Filter ist ungültig.");
    }
  const merged = { ...(await storedSettings()), ...next };
  await orm
    .insert(directoryStatusTable)
    .values({ key: SETTINGS_KEY, value: JSON.stringify(merged), updated_at: Date.now() })
    .onConflictDoUpdate({ target: directoryStatusTable.key, set: { value: dsql`excluded.value`, updated_at: dsql`excluded.updated_at` } });
  await audit(user.id, "contacts.ldap.config", "", JSON.stringify(next).slice(0, 500));
  return await contactsLdapStatus();
}
export async function contactsLdapStatus() {
  const settings = await contactsLdapSettings();
  const [last] = await orm
    .select({ last_sync_at: contactLdapSourcesTable.last_sync_at, last_result: contactLdapSourcesTable.last_result })
    .from(contactLdapSourcesTable)
    .where(isNotNull(contactLdapSourcesTable.last_sync_at))
    .orderBy(desc(contactLdapSourcesTable.last_sync_at))
    .limit(1);
  let lastResult: SyncResult | null = null;
  try {
    lastResult = last ? (JSON.parse(last.last_result!) as SyncResult) : null;
  } catch {}
  return {
    ...settings,
    available: !!(await contactsLdapConfig()),
    databases: Number((await orm.select({ n: count() }).from(contactLdapSourcesTable).innerJoin(pagesTable, eq(pagesTable.id, contactLdapSourcesTable.page_id)).where(isNull(pagesTable.deleted_at)))[0]?.n || 0),
    records: Number((await orm.select({ n: count() }).from(contactLdapLinksTable))[0]?.n || 0),
    lastSync: lastResult,
  };
}
export type ContactsLdapStatus = Awaited<ReturnType<typeof contactsLdapStatus>>;

/* ---------- DNs ---------- */

// Compares DNs without case and spaces around separators.
export function normalizeDn(dn: string) {
  return dn
    .trim()
    .replace(/\s*([,=+])\s*/g, "$1")
    .toLowerCase();
}
export function withinBase(dn: string, base: string) {
  const d = normalizeDn(dn),
    b = normalizeDn(base);
  return !!b && (d === b || d.endsWith(`,${b}`));
}
const dnSchema = z.string().trim().min(3).max(1000);
function requireInBase(dn: string, config: LdapConfig) {
  if (!withinBase(dn, config.baseDn)) throw new HttpError(400, "Dieser Eintrag liegt außerhalb des Verzeichnisbereichs für Kontakte.");
  return dn.trim();
}

/* ---------- Directory entries → contact properties ---------- */

function uuidOf(entry: LdapEntry) {
  const entryUuid = first(entry, "entryUUID") || first(entry, "nsUniqueId");
  if (entryUuid) return entryUuid.toLowerCase();
  const guid = first(entry, "objectGUID");
  if (!guid) return "";
  const bytes = Buffer.from(guid, "base64");
  if (bytes.length !== 16) return "";
  // objectGUID is stored little-endian in the first three groups.
  const hex = (b: Buffer) => b.toString("hex");
  return `${hex(Buffer.from(bytes.subarray(0, 4)).reverse())}-${hex(Buffer.from(bytes.subarray(4, 6)).reverse())}-${hex(Buffer.from(bytes.subarray(6, 8)).reverse())}-${hex(bytes.subarray(8, 10))}-${hex(bytes.subarray(10, 16))}`;
}
// A filter that finds an entry by its UUID again (after a rename or move).
function uuidFilter(uuid: string): LdapFilter {
  const guid = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})$/.exec(uuid);
  const filters: LdapFilter[] = [
    { type: "equal", attr: "entryUUID", value: Buffer.from(uuid) },
    { type: "equal", attr: "nsUniqueId", value: Buffer.from(uuid) },
  ];
  if (guid) {
    const le = (h: string) => Buffer.from(h, "hex").reverse();
    filters.push({ type: "equal", attr: "objectGUID", value: Buffer.concat([le(guid[1]), le(guid[2]), le(guid[3]), Buffer.from(guid[4] + guid[5], "hex")]) });
  }
  return { type: "or", filters };
}
function dateOf(value: string) {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(value.trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}
function photoOf(entry: LdapEntry) {
  for (const name of PHOTO_ATTRIBUTES) {
    const value = first(entry, name);
    if (!value) continue;
    const bytes = Buffer.from(value, "base64");
    if (!bytes.length || bytes.length > MAX_PHOTO) continue;
    const mime = bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : bytes.subarray(0, 4).toString("hex") === "89504e47" ? "image/png" : "";
    if (mime) return { bytes, mime };
  }
  return null;
}
export type Mapping = Partial<Record<ContactKey, string[]>>;
// Contact property → attributes; unknown properties are dropped.
export const mappingSchema = z
  .record(z.string().max(40), z.array(attributeName).max(5))
  .transform((value): Mapping => Object.fromEntries(Object.entries(value).filter(([key]) => key in CONTACT_FIELDS)));
// A stored mapping, reduced to the attributes allowed now (a mapping saved
// before an attribute left the list stops reading it).
function parseMapping(raw: string | null | undefined, allowed: string[]): Mapping {
  try {
    const parsed = mappingSchema.safeParse(JSON.parse(raw || "{}"));
    if (!parsed.success || !Object.keys(parsed.data).length) return DEFAULT_MAPPING;
    const ok = new Set(allowed.map((a) => a.toLowerCase()));
    return Object.fromEntries(
      Object.entries(parsed.data)
        .map(([key, names]) => [key, (names || []).filter((name) => ok.has(name.toLowerCase()))])
        .filter(([, names]) => names.length),
    ) as Mapping;
  } catch {
    return DEFAULT_MAPPING;
  }
}
const allowedAttributes = async () => (await contactsLdapSettings()).allowedAttributes;
// A mapping from the request: every attribute must be on the allow-list.
async function requireAllowedMapping(mapping: Mapping) {
  const ok = new Set((await allowedAttributes()).map((a) => a.toLowerCase()));
  const refused = [...new Set(Object.values(mapping).flat())].filter((name) => !ok.has(name.toLowerCase()));
  if (refused.length) throw new HttpError(400, "Dieses LDAP-Attribut ist für Kontakte nicht freigegeben. Administratoren können weitere Attribute freigeben.");
  return mapping;
}
const mappedAttributes = (mapping: Mapping) => [...new Set(Object.values(mapping).flat())];
const searchAttributes = (mapping: Mapping) => [...mappedAttributes(mapping), "cn", "givenName", "sn", ...UUID_ATTRIBUTES, ...PHOTO_ATTRIBUTES];
const BINARY = ["objectGUID", ...PHOTO_ATTRIBUTES];

// The properties a directory entry sets (only those the database has).
export function entryCells(entry: LdapEntry, mapping: Mapping, fields: Field[]) {
  const has = new Set(fields.map((f) => f.id));
  const titleField = fields[0]?.id || CONTACT_FIELDS.title;
  const cells: Record<string, string> = {};
  for (const [key, names] of Object.entries(mapping) as [ContactKey, string[]][]) {
    const fieldId = key === "title" ? titleField : CONTACT_FIELDS[key];
    if (!has.has(fieldId)) continue;
    let value = "";
    for (const name of names) {
      value = attr(entry, name).find((v) => v.trim())?.trim() || "";
      if (value) break;
    }
    if (key === "birthday") value = dateOf(value);
    cells[fieldId] = value.slice(0, key === "street" ? 1000 : 500);
  }
  if (has.has(titleField) && !cells[titleField])
    cells[titleField] = [first(entry, "givenName"), first(entry, "sn")].filter(Boolean).join(" ") || first(entry, "cn") || firstRdnValue(entry.dn) || "";
  // Directory values are plain text (formatted text properties, #126).
  return escapeFormattedCells(cells, fields).cells as Record<string, string>;
}
// The properties the directory keeps for a database (read-only there).
export function syncedFieldIds(mapping: Mapping, fields: Field[]) {
  const has = new Set(fields.map((f) => f.id));
  const ids = Object.keys(mapping).map((key) => (key === "title" ? fields[0]?.id : CONTACT_FIELDS[key as ContactKey]));
  return [...new Set([fields[0]?.id, ...ids])].filter((x): x is string => !!x && has.has(x));
}

/* ---------- Browsing ---------- */

// Who may read the instance's directory through a contacts database of a
// workspace: never a guest of that workspace; otherwise administrators,
// accounts that sign in with LDAP, and people invited by the organisation:
// full members (not guests) of a workspace the instance provisioned or that
// an organisation member created. An account that only has workspaces of
// its own (anyone may create one) does not, nor one invited only by such
// accounts (#474): the invitation chain has to lead back to the instance,
// an administrator or an LDAP account.
export async function directoryAccess(user: Identity, workspaceId: string) {
  if (user.apiScope) return false;
  const guest = await orm
    .select({ one: dsql`1` })
    .from(workspaceGuestsTable)
    .where(and(eq(workspaceGuestsTable.workspace_id, workspaceId), eq(workspaceGuestsTable.user_id, user.id)))
    .limit(1);
  if (guest.length) return false;
  if (user.isAdmin) return true;
  if ((await orm.select({ one: dsql`1` }).from(ldapAccountsTable).where(eq(ldapAccountsTable.user_id, user.id)).limit(1)).length) return true;
  // The person and, step by step, the creators of the workspaces they are
  // full members of (other than their own). Raw: WITH RECURSIVE.
  return !!(await one(
    `WITH RECURSIVE chain(id) AS (
        SELECT ?
        UNION
        SELECT w.created_by FROM chain c JOIN members m ON m.user_id=c.id JOIN workspaces w ON w.id=m.workspace_id
          WHERE w.created_by IS NOT NULL AND w.created_by<>c.id
            AND NOT EXISTS(SELECT 1 FROM workspace_guests g WHERE g.workspace_id=m.workspace_id AND g.user_id=m.user_id)
      )
      SELECT 1 FROM chain c WHERE
        EXISTS(SELECT 1 FROM members m JOIN workspaces w ON w.id=m.workspace_id
          WHERE m.user_id=c.id AND w.created_by IS NULL
            AND NOT EXISTS(SELECT 1 FROM workspace_guests g WHERE g.workspace_id=m.workspace_id AND g.user_id=m.user_id))
        OR (c.id<>? AND (c.id IN ${sql.jsonValues()} OR EXISTS(SELECT 1 FROM ldap_accounts l JOIN users u ON u.id=l.user_id WHERE l.user_id=c.id AND u.disabled=0)))
      LIMIT 1`,
    user.id,
    user.id,
    JSON.stringify(await adminUserIds()),
  ));
}
const sourceOus = async (pageId: string) => (await orm.select({ ous: contactLdapSourcesTable.ous }).from(contactLdapSourcesTable).where(eq(contactLdapSourcesTable.page_id, pageId)).limit(1))[0];
export const DIRECTORY_REFUSED = "Das LDAP-Verzeichnis ist nur für Mitglieder der Organisation da: Administratoren, Konten mit LDAP-Anmeldung und Mitglieder, die in einen Arbeitsbereich eingeladen wurden.";
async function directoryContext(user: Identity, pageId: string) {
  if (user.apiScope) throw new HttpError(403, "Mit einem API-Token nicht möglich.");
  const page = await requirePage(user, pageId, true);
  await requireContactsDatabase(page.id);
  if (!(await directoryAccess(user, page.workspace_id))) throw new HttpError(403, DIRECTORY_REFUSED);
  const config = await contactsLdapConfig();
  if (!config) throw new HttpError(409, "Für Kontakte ist kein LDAP-Verzeichnis eingerichtet.");
  return { page, config };
}
async function directory<T>(config: LdapConfig, fn: (conn: LdapConnection) => Promise<T>) {
  try {
    return await withConnection(config, async (conn) => {
      await serviceBind(conn, config);
      return fn(conn);
    });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    console.error("LDAP contacts", e instanceof Error ? e.message : e);
    throw new HttpError(503, "Der Verzeichnisdienst (LDAP) ist gerade nicht erreichbar.", { service: "ldap" });
  }
}
const nameOf = (entry: LdapEntry) =>
  first(entry, "ou") || first(entry, "displayName") || first(entry, "cn") || first(entry, "o") || first(entry, "dc") || firstRdnValue(entry.dn) || entry.dn;

// The organizational units directly below a DN (the base when empty).
export async function browseUnits(user: Identity, pageId: string, parent?: string) {
  const { config } = await directoryContext(user, pageId);
  const base = parent ? requireInBase(dnSchema.parse(parent), config) : config.baseDn;
  const units = await directory(config, (conn) =>
    conn.search({ base, scope: 1, filter: parseLdapFilter(OU_FILTER), attributes: ["ou", "cn", "o", "dc", "description"], sizeLimit: 500 }),
  );
  return {
    base: config.baseDn,
    parent: base,
    units: units
      .map((u) => ({ dn: u.dn, name: nameOf(u), description: first(u, "description").slice(0, 200) }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
  };
}
// The people of a unit (directly in it), or – with a search text – of the
// unit and everything below it.
export async function listPeople(user: Identity, pageId: string, unit?: string, query = "") {
  const { page, config } = await directoryContext(user, pageId);
  const base = unit ? requireInBase(dnSchema.parse(unit), config) : config.baseDn;
  const q = z.string().trim().max(100).parse(query);
  const filter: LdapFilter = q
    ? {
        type: "and",
        filters: [
          await personFilter(),
          parseLdapFilter(`(|${["cn", "displayName", "givenName", "sn", "mail"].map((a) => `(${a}=*${escapeFilterValue(q)}*)`).join("")})`),
        ],
      }
    : (await personFilter());
  const [stored] = await orm.select({ mapping: contactLdapSourcesTable.mapping }).from(contactLdapSourcesTable).where(eq(contactLdapSourcesTable.page_id, page.id)).limit(1);
  const mapping = parseMapping(stored?.mapping, await allowedAttributes());
  const people = await directory(config, (conn) =>
    conn.search({
      base,
      scope: q ? 2 : 1,
      filter,
      attributes: ["cn", "displayName", "givenName", "sn", "mail", "title", "company", "o", ...UUID_ATTRIBUTES, ...mappedAttributes(mapping)],
      binary: ["objectGUID"],
      sizeLimit: 500,
    }),
  );
  const linked = new Set((await orm.select({ dn: contactLdapLinksTable.dn }).from(contactLdapLinksTable).where(eq(contactLdapLinksTable.page_id, page.id))).map((l) => normalizeDn(l.dn)));
  const uuids = new Set((await orm.select({ uuid: contactLdapLinksTable.uuid }).from(contactLdapLinksTable).where(and(eq(contactLdapLinksTable.page_id, page.id), ne(contactLdapLinksTable.uuid, "")))).map((l) => l.uuid));
  const source = await sourceOus(page.id);
  const ous = parseOus(source?.ous);
  return {
    unit: base,
    subscribed: ous.some((ou) => normalizeDn(ou) === normalizeDn(base)),
    truncated: people.length >= 500,
    people: people
      .map((p) => ({
        dn: p.dn,
        name: first(p, "displayName") || first(p, "cn") || [first(p, "givenName"), first(p, "sn")].filter(Boolean).join(" ") || nameOf(p),
        email: first(p, "mail"),
        position: first(p, "title"),
        company: first(p, "company") || first(p, "o"),
        imported: linked.has(normalizeDn(p.dn)) || (!!uuidOf(p) && uuids.has(uuidOf(p))),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
  };
}
function parseOus(raw: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string").slice(0, MAX_OUS) : [];
  } catch {
    return [];
  }
}

/* ---------- Import and sync ---------- */

export type SyncResult = { at: number; ok: boolean; created: number; updated: number; missing: number; back: number; error?: string };
const running = new Set<string>();

const importSchema = z.object({
  entries: z.array(dnSchema).max(MAX_IMPORT).default([]),
  units: z.array(dnSchema).max(MAX_OUS).default([]),
  mapping: mappingSchema.optional(),
});
// Imports chosen entries and subscribes whole units, then syncs at once.
export async function importContacts(user: Identity, pageId: string, input: unknown) {
  const { page, config } = await directoryContext(user, pageId);
  const b = importSchema.parse(input);
  if (b.mapping) await requireAllowedMapping(b.mapping);
  const entries = b.entries.map((dn) => requireInBase(dn, config));
  const units = b.units.map((dn) => requireInBase(dn, config));
  if (!entries.length && !units.length) throw new HttpError(400, "Bitte Einträge oder eine OU auswählen.");
  const now = Date.now();
  await transaction(async () => {
    const source = await sourceOus(page.id);
    const ous = parseOus(source?.ous);
    for (const unit of units) if (!ous.some((o) => normalizeDn(o) === normalizeDn(unit))) ous.push(unit);
    if (ous.length > MAX_OUS) throw new HttpError(400, "Höchstens 20 OUs je Datenbank.");
    if (!source)
      await orm.insert(contactLdapSourcesTable).values({ page_id: page.id, ous: JSON.stringify(ous), mapping: JSON.stringify(b.mapping || DEFAULT_MAPPING), created_by: user.id, created_at: now });
    else {
      await orm.update(contactLdapSourcesTable).set({ ous: JSON.stringify(ous) }).where(eq(contactLdapSourcesTable.page_id, page.id));
      if (b.mapping) await orm.update(contactLdapSourcesTable).set({ mapping: JSON.stringify(b.mapping) }).where(eq(contactLdapSourcesTable.page_id, page.id));
    }
    await audit(user.id, "contacts.ldap.import", page.id, JSON.stringify({ entries: entries.length, units }).slice(0, 1000));
  });
  return syncContactsSource(page.id, { extra: entries, actor: user.id, config });
}
// Stops following a unit (its records stay, as individual imports).
export async function unsubscribeUnit(user: Identity, pageId: string, unit: string) {
  const { page } = await directoryContext(user, pageId);
  const source = await sourceOus(page.id);
  const ous = parseOus(source?.ous).filter((o) => normalizeDn(o) !== normalizeDn(unit));
  await orm.update(contactLdapSourcesTable).set({ ous: JSON.stringify(ous) }).where(eq(contactLdapSourcesTable.page_id, page.id));
  await orm
    .update(contactLdapLinksTable)
    .set({ ou: "" })
    .where(and(eq(contactLdapLinksTable.page_id, page.id), dsql`lower(${contactLdapLinksTable.ou}) = lower(${unit})`));
  await audit(user.id, "contacts.ldap.unsubscribe", page.id, unit.slice(0, 500));
  return await contactsSourceStatus(page.id);
}
// "Jetzt abgleichen" in the database.
export async function syncContactsNow(user: Identity, pageId: string) {
  const { page, config } = await directoryContext(user, pageId);
  if (!(await orm.select({ one: dsql`1` }).from(contactLdapSourcesTable).where(eq(contactLdapSourcesTable.page_id, page.id)).limit(1)).length) throw new HttpError(409, "Diese Datenbank hat noch keine Kontakte aus dem Verzeichnis.");
  return syncContactsSource(page.id, { actor: user.id, config });
}
export async function contactsSourceStatus(pageId: string, user?: Identity) {
  const [source] = await orm
    .select({ ous: contactLdapSourcesTable.ous, last_sync_at: contactLdapSourcesTable.last_sync_at, last_result: contactLdapSourcesTable.last_result, mapping: contactLdapSourcesTable.mapping })
    .from(contactLdapSourcesTable)
    .where(eq(contactLdapSourcesTable.page_id, pageId))
    .limit(1);
  let last: SyncResult | null = null;
  try {
    last = source?.last_result ? (JSON.parse(source.last_result) as SyncResult) : null;
  } catch {}
  const allowed = await allowedAttributes();
  const page = user ? (await orm.select({ workspace_id: pagesTable.workspace_id }).from(pagesTable).where(eq(pagesTable.id, pageId)).limit(1))[0] : undefined;
  return {
    available: await contactsLdapAvailable(),
    // Whether this person may use the directory here (directoryAccess).
    ...(user ? { allowed: !!page && await directoryAccess(user, page.workspace_id!) } : {}),
    connected: !!source,
    units: parseOus(source?.ous),
    mapping: parseMapping(source?.mapping, allowed),
    defaultMapping: DEFAULT_MAPPING,
    allowedAttributes: allowed,
    records: Number((await orm.select({ n: count() }).from(contactLdapLinksTable).where(eq(contactLdapLinksTable.page_id, pageId)))[0]?.n || 0),
    missing: Number((await orm.select({ n: count() }).from(contactLdapLinksTable).where(and(eq(contactLdapLinksTable.page_id, pageId), isNotNull(contactLdapLinksTable.missing_at))))[0]?.n || 0),
    lastSync: last,
  };
}

// Whether the person who subscribed a database still may read the
// directory through it: an enabled account that can edit the database and
// passes directoryAccess for its workspace.
async function subscriberEntitled(userId: string | null, pageId: string, workspaceId: string) {
  if (!userId) return false;
  // Raw: SELECT * read as an Identity.
  const account = await one<{ id: string; name: string; email: string; disabled: number; created_at: string }>("SELECT * FROM users WHERE id=? AND disabled=0", userId);
  if (!account) return false;
  const person = { ...account, groups: [], isAdmin: (await adminUserIds()).includes(account.id) } as unknown as Identity;
  try {
    await requirePage(person, pageId, true);
  } catch (e) {
    if (e instanceof HttpError) return false;
    throw e;
  }
  return directoryAccess(person, workspaceId);
}

type Link = { row_id: string; dn: string; uuid: string; ou: string; hash: string; photo_hash: string; missing_at: number | null };
type Found = { entry: LdapEntry; ou: string };

// One sync of a database: reads the subscribed units and every linked entry,
// then writes in one transaction.
export async function syncContactsSource(
  pageId: string,
  options: { extra?: string[]; actor?: string | null; config?: LdapConfig | null; now?: number } = {},
): Promise<SyncResult> {
  const now = options.now ?? Date.now();
  const result: SyncResult = { at: now, ok: true, created: 0, updated: 0, missing: 0, back: 0 };
  const config = options.config ?? await contactsLdapConfig();
  const [source] = await orm.select({ ous: contactLdapSourcesTable.ous, mapping: contactLdapSourcesTable.mapping, created_by: contactLdapSourcesTable.created_by }).from(contactLdapSourcesTable).where(eq(contactLdapSourcesTable.page_id, pageId)).limit(1);
  const [stored] = await orm
    .select({ id: pagesTable.id, workspace_id: pagesTable.workspace_id, deleted_at: pagesTable.deleted_at })
    .from(pagesTable)
    .where(eq(pagesTable.id, pageId))
    .limit(1);
  const page = stored && { ...stored, workspace_id: stored.workspace_id! };
  if (!source || !page || page.deleted_at) return { ...result, ok: false, error: "No LDAP source" };
  if (running.has(pageId)) throw new HttpError(409, "Der Abgleich läuft bereits.");
  running.add(pageId);
  try {
    if (!config) throw new LdapError("LDAP for contacts is not configured");
    if (options.actor) {
      // An interactive import or sync (directoryContext checked the person):
      // they now stand behind the subscription.
      await orm.update(contactLdapSourcesTable).set({ created_by: options.actor }).where(eq(contactLdapSourcesTable.page_id, pageId));
    } else if (!(await subscriberEntitled(source.created_by, pageId, page.workspace_id))) {
      // The background sync (#481): only while the person behind the
      // subscription may still edit the database and use the directory in
      // its workspace; otherwise it waits for an entitled editor to sync.
      throw new LdapError("Directory access of the subscription ended; an editor with directory access has to sync again");
    }
    const mapping = parseMapping(source.mapping, await allowedAttributes());
    const units = parseOus(source.ous).filter((u) => withinBase(u, config.baseDn));
    const links: Link[] = await orm
      .select({ row_id: contactLdapLinksTable.row_id, dn: contactLdapLinksTable.dn, uuid: contactLdapLinksTable.uuid, ou: contactLdapLinksTable.ou, hash: contactLdapLinksTable.hash, photo_hash: contactLdapLinksTable.photo_hash, missing_at: contactLdapLinksTable.missing_at })
      .from(contactLdapLinksTable)
      .where(eq(contactLdapLinksTable.page_id, pageId))
      .limit(MAX_LINKS);
    const attributes = searchAttributes(mapping);
    const filter = await personFilter();
    const found = new Map<string, Found>(); // by normalized DN
    let unitOk = true;
    await directory(config, async (conn) => {
      const base = await conn.search({ base: config.baseDn, scope: 0, filter: { type: "present", attr: "objectClass" }, attributes: ["1.1"] });
      if (!base.length) throw new LdapError("Contacts base DN not found");
      for (const unit of units) {
        const people = await conn.search({ base: unit, scope: 2, filter, attributes, binary: BINARY, sizeLimit: MAX_LINKS });
        if (!people.length && !(await conn.search({ base: unit, scope: 0, filter: { type: "present", attr: "objectClass" }, attributes: ["1.1"] })).length) unitOk = false;
        for (const entry of people) if (!found.has(normalizeDn(entry.dn))) found.set(normalizeDn(entry.dn), { entry, ou: unit });
        if (found.size > MAX_LINKS) throw new LdapError("Too many entries");
      }
      // Entries imported one by one (and the ones to import now).
      const single = [...new Set([...links.filter((l) => !found.has(normalizeDn(l.dn))).map((l) => l.dn), ...(options.extra || [])])];
      for (const dn of single.slice(0, MAX_LINKS)) {
        if (found.has(normalizeDn(dn)) || !withinBase(dn, config.baseDn)) continue;
        const [entry] = await conn.search({ base: dn, scope: 0, filter, attributes, binary: BINARY, sizeLimit: 1 });
        if (entry) found.set(normalizeDn(entry.dn), { entry, ou: "" });
      }
      // Linked entries not found by DN: renamed or moved? Look them up by UUID.
      const byUuid = new Set([...found.values()].map((f) => uuidOf(f.entry)).filter(Boolean));
      let lookups = 0;
      for (const link of links) {
        if (!link.uuid || byUuid.has(link.uuid) || found.has(normalizeDn(link.dn)) || lookups++ >= 50) continue;
        const [entry] = await conn.search({ base: config.baseDn, scope: 2, filter: { type: "and", filters: [filter, uuidFilter(link.uuid)] }, attributes, binary: BINARY, sizeLimit: 1 });
        if (entry) found.set(normalizeDn(entry.dn), { entry, ou: "" });
      }
    });
    if (!unitOk) throw new LdapError("A subscribed organizational unit no longer exists");
    // Match links to entries: UUID first, then DN.
    const entriesByUuid = new Map<string, Found>();
    for (const f of found.values()) {
      const uuid = uuidOf(f.entry);
      if (uuid) entriesByUuid.set(uuid, f);
    }
    const used = new Set<Found>();
    const plan = links.map((link) => {
      const match = (link.uuid && entriesByUuid.get(link.uuid)) || found.get(normalizeDn(link.dn)) || null;
      if (match) used.add(match);
      return { link, match };
    });
    const vanished = plan.filter((p) => !p.match && !p.link.missing_at).length;
    if (vanished >= 5 && vanished * 2 > links.length) throw new LdapError(`Sync stopped: ${vanished} of ${links.length} contacts would be marked as gone`);
    const fresh = [...found.values()].filter((f) => !used.has(f));
    await transaction(async () => {
      const fields = JSON.parse((await orm.select({ fields: databasesTable.fields }).from(databasesTable).where(eq(databasesTable.page_id, pageId)).limit(1))[0]!.fields) as Field[];
      const synced = syncedFieldIds(mapping, fields);
      await orm.update(contactLdapSourcesTable).set({ fields: JSON.stringify(synced) }).where(eq(contactLdapSourcesTable.page_id, pageId));
      const actor = options.actor ?? source.created_by;
      const author = actor && (await orm.select({ one: dsql`1` }).from(usersTable).where(eq(usersTable.id, actor)).limit(1)).length ? actor : null;
      const tags = fields.find((f) => f.id === CONTACT_FIELDS.tags && f.type === "multiselect");
      const missingTag = tags?.options?.find((o) => MISSING_TAGS.includes(o)) || ct("Nicht mehr im Verzeichnis", "No longer in directory");
      for (const { link, match } of plan) {
        const [row] = await orm.select({ cells: rowsTable.cells, icon: rowsTable.icon }).from(rowsTable).where(eq(rowsTable.id, link.row_id)).limit(1);
        if (!row) continue;
        const cells = JSON.parse(row.cells) as Record<string, unknown>;
        if (!match) {
          if (link.missing_at) continue;
          await orm.update(contactLdapLinksTable).set({ missing_at: now, synced_at: now }).where(eq(contactLdapLinksTable.row_id, link.row_id));
          if (tags) {
            await ensureOptions(pageId, tags.id, [missingTag]);
            const list = Array.isArray(cells[tags.id]) ? (cells[tags.id] as string[]) : [];
            if (!list.includes(missingTag)) await writeCells(link.row_id, { ...cells, [tags.id]: [...list, missingTag] }, author);
          }
          result.missing++;
          continue;
        }
        const values = entryCells(match.entry, mapping, fields);
        const hash = createHash("sha256").update(JSON.stringify(values)).digest("hex");
        let next: Record<string, unknown> = { ...cells };
        for (const [key, value] of Object.entries(values)) {
          if (value) next[key] = value;
          else delete next[key];
        }
        if (tags && Array.isArray(next[tags.id])) next[tags.id] = (next[tags.id] as string[]).filter((t) => !MISSING_TAGS.includes(t));
        if (link.missing_at) result.back++;
        if (JSON.stringify(next) !== JSON.stringify(cells)) {
          await writeCells(link.row_id, next, author);
          result.updated++;
        } else next = cells;
        const photoHash = await storePhoto(page, link.row_id, match.entry, link.photo_hash, row.icon, author);
        await orm
          .update(contactLdapLinksTable)
          .set({ dn: match.entry.dn, uuid: uuidOf(match.entry), ou: match.ou, hash, photo_hash: photoHash, missing_at: null, synced_at: now })
          .where(eq(contactLdapLinksTable.row_id, link.row_id));
        await syncBirthdaySeries(link.row_id);
      }
      let position = Date.now();
      for (const f of fresh) {
        const values = entryCells(f.entry, mapping, fields);
        const rid = id();
        await orm.insert(rowsTable).values({
          id: rid,
          page_id: pageId,
          cells: JSON.stringify(Object.fromEntries(Object.entries(values).filter(([, v]) => v))),
          position: position++,
          created_by: author,
          updated_by: author,
        });
        const photoHash = await storePhoto(page, rid, f.entry, "", "", author);
        await orm.insert(contactLdapLinksTable).values({
          row_id: rid,
          page_id: pageId,
          dn: f.entry.dn,
          uuid: uuidOf(f.entry),
          ou: f.ou,
          hash: createHash("sha256").update(JSON.stringify(values)).digest("hex"),
          photo_hash: photoHash,
          synced_at: now,
        });
        await syncBirthdaySeries(rid);
        result.created++;
      }
      if (result.created || result.updated || result.missing) await orm.update(pagesTable).set({ updated_at: nowText() }).where(eq(pagesTable.id, pageId));
    });
  } catch (e) {
    result.ok = false;
    result.error = e instanceof HttpError || e instanceof LdapError ? e.message : e instanceof Error ? e.message : "LDAP error";
    if (!(e instanceof HttpError || e instanceof LdapError)) console.error("LDAP contacts sync", e);
  } finally {
    running.delete(pageId);
  }
  await orm.update(contactLdapSourcesTable).set({ last_sync_at: now, last_result: JSON.stringify(result) }).where(eq(contactLdapSourcesTable.page_id, pageId));
  return result;
}
async function writeCells(rowId: string, cells: Record<string, unknown>, author: string | null) {
  await orm
    .update(rowsTable)
    .set({ cells: JSON.stringify(cells), updated_at: nowText(), updated_by: author, version: dsql`${rowsTable.version} + 1` })
    .where(eq(rowsTable.id, rowId));
}
// The directory's photo as the record's symbol – only when it changed and
// the symbol is empty or the previous photo.
async function storePhoto(page: { id: string; workspace_id: string }, rowId: string, entry: LdapEntry, previousHash: string, icon: string | null, author: string | null) {
  const photo = photoOf(entry);
  const hash = photo ? createHash("sha256").update(photo.bytes).digest("hex").slice(0, 32) : "";
  if (hash === previousHash) return hash;
  const previous = /^\/api\/files\/([\w-]+)$/.exec(icon || "")?.[1];
  if (icon && !previous) return hash;
  if (previous && previousHash) {
    await orm.delete(filesTable).where(and(eq(filesTable.id, previous), eq(filesTable.page_id, page.id)));
    await orm.insert(pendingFileDeletionsTable).values({ id: previous }).onConflictDoNothing();
  }
  if (!photo) {
    if (previous && previousHash) await orm.update(rowsTable).set({ icon: "" }).where(eq(rowsTable.id, rowId));
    return "";
  }
  return (await storeContactPhoto(page, rowId, photo.bytes, photo.mime, author)) ? hash : "";
}
// Stores a photo (JPEG/PNG, small) as a file of the database and makes it
// the record's symbol. False when the quota is used up.
export async function storeContactPhoto(page: { id: string; workspace_id: string }, rowId: string, bytes: Buffer, mime: string, author: string | null) {
  try {
    await enforceQuota(page.workspace_id, bytes.length);
  } catch {
    return false;
  }
  const dir = resolve(process.env.FLOWPLAN_DATA_DIR || "./data", "uploads");
  const fid = id();
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, fid), bytes);
  onTransactionRollback(() => {
    try {
      unlinkSync(resolve(dir, fid));
    } catch {}
  });
  await publishUpload(fid);
  await orm.insert(filesTable).values({ id: fid, page_id: page.id, name: mime === "image/png" ? "foto.png" : "foto.jpg", mime, size: bytes.length, created_by: author });
  await orm.update(rowsTable).set({ icon: `/api/files/${fid}` }).where(eq(rowsTable.id, rowId));
  return true;
}

/* ---------- Worker ---------- */

export async function syncAllContactSources(now = Date.now()) {
  const config = await contactsLdapConfig();
  if (!config) return [];
  const results: SyncResult[] = [];
  // Never synced first (false < true on both databases), then the oldest.
  for (const source of await orm
    .select({ page_id: contactLdapSourcesTable.page_id })
    .from(contactLdapSourcesTable)
    .innerJoin(pagesTable, eq(pagesTable.id, contactLdapSourcesTable.page_id))
    .where(isNull(pagesTable.deleted_at))
    .orderBy(dsql`${contactLdapSourcesTable.last_sync_at} is not null`, asc(contactLdapSourcesTable.last_sync_at))
    .limit(200)) {
    if (running.has(source.page_id)) continue;
    results.push(await syncContactsSource(source.page_id, { config, now }));
  }
  return results;
}
const runtime = globalThis as unknown as { flowplanContactsLdapTimer?: ReturnType<typeof setInterval> };
export function startContactsSyncWorker() {
  if (runtime.flowplanContactsLdapTimer || !process.env.LDAP_URL?.trim()) return;
  const sync = () => syncAllContactSources().catch((error) => console.error("LDAP contacts sync failed", error instanceof Error ? error.message : error));
  // Checked every 15 minutes; each run waits for the configured interval.
  let last = 0;
  const due = () => leaderDuty("contacts-ldap", async () => {
    // Cluster mode: the leader only (modules/platform/cluster/leader.ts).
    if (await workersPaused()) return;
    const minutes = (await contactsLdapSettings()).intervalMinutes;
    if (Date.now() - last < minutes * 60_000 - 30_000) return;
    last = Date.now();
    await sync();
  });
  setTimeout(due, 90_000).unref?.();
  runtime.flowplanContactsLdapTimer = setInterval(due, 15 * 60_000);
  runtime.flowplanContactsLdapTimer.unref?.();
}
