// Customer portal (service desk): whoever sends a form with the portal
// switched on gets a private link to their request. There they see the
// status (the properties the team chose), their answers and a conversation
// with the team; the team answers from the record. Without an account – the
// link is the key, like a share link.
import { publicHiddenFieldIds } from "@/modules/record-access/field-access";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { and, asc, count, eq, getTableColumns, gt, isNotNull, isNull } from "drizzle-orm";
import { id, one } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import { formsTable } from "@/modules/platform/db-schema/forms";
import { notificationsTable } from "@/modules/platform/db-schema/notifications";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { ticketsTable } from "@/modules/platform/db-schema/tickets";
import { ticketMessagesTable } from "./db-schema/ticket-messages";
import { HttpError } from "@/modules/platform/http-error";
import { pageRole, requirePage } from "@/modules/workspaces/permissions";
import { hiddenRowIds } from "@/modules/record-access/row-access";
import { requireRow } from "@/modules/record-access/require-row";
import { cellText } from "@/modules/shared/cell-text";
import { formConfigSchema, orderedFormFields } from "@/modules/database-model/form-settings";
import { contentLocale } from "@/modules/platform/content-locale";
import { DEFAULT_LOCALE, translate, isLocale, type Locale } from "@/modules/i18n/i18n";
import { ensureCatalog } from "@/modules/i18n/i18n-catalogs-server";
import { queueCustomerMail } from "@/modules/notifications/mail";
import type { Field, Identity, Page } from "@/modules/shared/types";

type Ticket = { token: string; row_id: string; page_id: string; email: string | null; locale: string; created_at: number };
type Message = { id: string; author_id: string | null; author_name: string; body: string; created_at: number };

const appUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
const ticketUrl = (token: string) => `${appUrl()}/ticket/${token}`;
export const messageBody = z.string().trim().min(1).max(5000);
const fieldsOf = async (pageId: string): Promise<Field[]> =>
  JSON.parse((await orm.select({ fields: databasesTable.fields }).from(databasesTable).where(eq(databasesTable.page_id, pageId)).limit(1))[0]?.fields || "[]");
// The record's title: its first property.
const rowTitle = (fields: Field[], cells: Record<string, unknown>) => cellText(cells[fields[0]?.id || "title"]).slice(0, 200);
function display(field: Field, value: unknown, locale: Locale) {
  if (field.type === "checkbox") return value ? "✓" : "–";
  if (field.type === "checklist" && Array.isArray(value))
    return value.map((item: { text?: string; done?: boolean }) => `${item.done ? "☑" : "☐"} ${item.text || ""}`).join("\n");
  if (field.type === "files") {
    const count = Array.isArray(value) ? value.length : 0;
    return count === 1 ? translate(locale)("1 Datei", "1 file") : count ? translate(locale)(`${count} Dateien`, `${count} files`) : "";
  }
  return cellText(value);
}

// After a form answer was saved (inside the same transaction).
// `mail: false` when the form's confirmation e-mail carries the link.
export async function createTicket(input: { pageId: string; rowId: string; title: string; fields: Field[]; cells: Record<string, unknown>; mail?: boolean }) {
  const token = randomBytes(24).toString("base64url");
  const locale = contentLocale();
  // The first e-mail question answered is where the link goes.
  const email =
    input.fields
      .filter((f) => f.type === "email")
      .map((f) => String(input.cells[f.id] || "").trim())
      .find((v) => /^[^\s@]+@[^\s@]+$/.test(v)) || null;
  await orm.insert(ticketsTable).values({ token, row_id: input.rowId, page_id: input.pageId, email, locale, created_at: Date.now() });
  const mailed = !!email && input.mail !== false && await mailTicketLink({ token, email, title: input.title, locale });
  return { token, mailed, email, url: ticketUrl(token) };
}
// The e-mail with the private link of a new request.
export async function mailTicketLink(input: { token: string; email: string; title: string; locale: Locale }) {
  const t = translate(input.locale);
  return await queueCustomerMail({
    to: input.email,
    locale: input.locale,
    subject: t(`Deine Anfrage: ${input.title}`, `Your request: ${input.title}`),
    title: t("Deine Anfrage ist angekommen", "Your request has arrived"),
    lines: [
      t(`Danke, deine Anfrage über „${input.title}“ ist gespeichert.`, `Thank you, your request through “${input.title}” has been saved.`),
      t(
        "Unter diesem Link siehst du jederzeit den Stand und kannst dem Team antworten. Behalte den Link für dich – wer ihn hat, kann die Anfrage sehen.",
        "At this link you can see its status at any time and reply to the team. Keep the link to yourself – anyone who has it can see the request.",
      ),
    ],
    label: t("Anfrage ansehen", "View request"),
    url: ticketUrl(input.token),
  });
}

async function ticketRecord(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new HttpError(404, "Anfrage nicht gefunden.");
  const [ticket] = (await orm
    .select({ ...getTableColumns(ticketsTable), cells: rowsTable.cells, title: pagesTable.title, config: formsTable.config, enabled: formsTable.enabled })
    .from(ticketsTable)
    .innerJoin(rowsTable, and(eq(rowsTable.id, ticketsTable.row_id), eq(rowsTable.page_id, ticketsTable.page_id)))
    .innerJoin(pagesTable, and(eq(pagesTable.id, ticketsTable.page_id), isNull(pagesTable.deleted_at)))
    .innerJoin(formsTable, eq(formsTable.page_id, ticketsTable.page_id))
    .where(eq(ticketsTable.token, token))
    .limit(1)) as (Ticket & { cells: string; title: string; config: string; enabled: number })[];
  if (!ticket || !ticket.enabled) throw new HttpError(404, "Anfrage nicht gefunden.");
  const config = formConfigSchema.parse(JSON.parse(ticket.config));
  // Switching the portal off closes every link.
  if (!config.portal) throw new HttpError(404, "Anfrage nicht gefunden.");
  return { ticket, config };
}
// The link checked on its own – before a reply's body is read.
export async function requireTicketLink(token: string) {
  await ticketRecord(token);
}
const messages = async (rowId: string): Promise<Message[]> =>
  await orm
    .select({
      id: ticketMessagesTable.id,
      author_id: ticketMessagesTable.author_id,
      author_name: ticketMessagesTable.author_name,
      body: ticketMessagesTable.body,
      created_at: ticketMessagesTable.created_at,
    })
    .from(ticketMessagesTable)
    .where(eq(ticketMessagesTable.row_id, rowId))
    .orderBy(asc(ticketMessagesTable.created_at), asc(ticketMessagesTable.id));

// What the customer sees.
export async function customerTicket(token: string) {
  const { ticket, config } = await ticketRecord(token);
  const locale: Locale = isLocale(contentLocale()) ? contentLocale() : DEFAULT_LOCALE;
  // Properties with a read rule never reach the customer (modules/record-access/field-access.ts).
  const every = await fieldsOf(ticket.page_id),
    hidden = publicHiddenFieldIds(every),
    fields = every.filter((f) => !hidden.has(f.id));
  const cells = JSON.parse(ticket.cells) as Record<string, unknown>;
  const show = (f: Field) => ({ id: f.id, name: f.name, type: f.type, value: display(f, cells[f.id], locale) });
  // Only public property types; people and relations stay inside.
  const status = config.portalFields
    .map((fid) => fields.find((f) => f.id === fid))
    .filter((f): f is Field => !!f && !["person", "relation", "created_by", "updated_by", "files"].includes(f.type))
    .map(show);
  return {
    title: config.title || ticket.title,
    subject: rowTitle(fields, cells),
    created_at: ticket.created_at,
    status,
    answers: orderedFormFields(fields, config, false).map(show).filter((a) => a.value !== ""),
    messages: (await messages(ticket.row_id)).map((m) => ({
      id: m.id,
      team: !!m.author_id,
      name: m.author_id ? m.author_name : "",
      body: m.body,
      created_at: m.created_at,
    })),
  };
}

// A reply from the customer: notifies the people who handle the record.
export async function customerReply(token: string, input: unknown) {
  const { ticket } = await ticketRecord(token);
  const body = messageBody.parse(z.object({ body: z.string() }).parse(input).body);
  const recent =
    (
      await orm
        .select({ n: count() })
        .from(ticketMessagesTable)
        .where(and(eq(ticketMessagesTable.row_id, ticket.row_id), isNull(ticketMessagesTable.author_id), gt(ticketMessagesTable.created_at, Date.now() - 3600_000)))
    )[0]?.n || 0;
  if (recent >= 20) throw new HttpError(429, "Zu viele Nachrichten. Bitte später erneut versuchen.");
  await orm.insert(ticketMessagesTable).values({ id: id(), row_id: ticket.row_id, author_id: null, author_name: "", body, created_at: Date.now() });
  // Raw: the whole row, read as a Page.
  const page = (await one<Page>("SELECT * FROM pages WHERE id=?", ticket.page_id))!;
  const fields = await fieldsOf(page.id);
  const cells = JSON.parse(ticket.cells) as Record<string, unknown>;
  // People on the record, whoever answered before, and the database's owner.
  const people = fields
    .filter((f) => f.type === "person")
    .flatMap((f) => (Array.isArray(cells[f.id]) ? (cells[f.id] as unknown[]) : [cells[f.id]]))
    .filter((v): v is string => typeof v === "string");
  const answered = (
    await orm
      .selectDistinct({ author_id: ticketMessagesTable.author_id })
      .from(ticketMessagesTable)
      .where(and(eq(ticketMessagesTable.row_id, ticket.row_id), isNotNull(ticketMessagesTable.author_id)))
  ).map((m) => m.author_id as string);
  const subject = rowTitle(fields, cells) || page.title;
  for (const uid of new Set([...people, ...answered, page.created_by].filter(Boolean) as string[])) {
    // Raw: the whole user row, read as an Identity.
    const member = await one<Identity>("SELECT * FROM users WHERE id=? AND disabled=0", uid);
    if (!member || !(await pageRole({ ...member, groups: [], isAdmin: false } as Identity, page))) continue;
    if ((await hiddenRowIds({ ...member, groups: [], isAdmin: false } as Identity, page)).has(ticket.row_id)) continue;
    await orm.insert(notificationsTable).values({
      id: id(),
      user_id: uid,
      body: `Neue Kundenantwort zu „${subject}“`,
      page_id: page.id,
      row_id: ticket.row_id,
      kind: "guest",
    });
  }
  return await customerTicket(token);
}

// The record's request, if it has one.
const ticketOf = async (rowId: string, pageId: string): Promise<Ticket | undefined> =>
  (await orm.select().from(ticketsTable).where(and(eq(ticketsTable.row_id, rowId), eq(ticketsTable.page_id, pageId))).limit(1))[0] as Ticket | undefined;

// The conversation inside the record, for the team.
export async function teamThread(user: Identity, pageId: string, rowId: string) {
  await requireRow(user, pageId, rowId);
  const ticket = await ticketOf(rowId, pageId);
  if (!ticket) return { ticket: null, messages: [] };
  const page = await requirePage(user, pageId);
  const canWrite = (await pageRole(user, page)) === "owner" || (await pageRole(user, page)) === "editor";
  return {
    ticket: {
      email: ticket.email,
      created_at: ticket.created_at,
      // Only people who may answer can pass the link on.
      url: canWrite ? ticketUrl(ticket.token) : null,
    },
    messages: (await messages(rowId)).map((m) => ({ ...m, team: !!m.author_id })),
  };
}

// A reply from the team: e-mailed to the customer in their language.
export async function teamReply(user: Identity, pageId: string, rowId: string, input: unknown) {
  const { row } = await requireRow(user, pageId, rowId, true);
  const ticket = await ticketOf(rowId, pageId);
  if (!ticket) throw new HttpError(404, "Zu diesem Eintrag gibt es keine Kundenanfrage.");
  const body = messageBody.parse(input);
  await orm.insert(ticketMessagesTable).values({ id: id(), row_id: rowId, author_id: user.id, author_name: user.name || "Team", body, created_at: Date.now() });
  if (ticket.email) {
    const locale: Locale = isLocale(ticket.locale) ? ticket.locale : DEFAULT_LOCALE;
    await ensureCatalog(locale);
    const t = translate(locale);
    const fields = await fieldsOf(pageId);
    const cells = typeof row.cells === "string" ? JSON.parse(row.cells) : row.cells;
    const subject = rowTitle(fields, cells as Record<string, unknown>);
    await queueCustomerMail({
      to: ticket.email,
      locale,
      subject: t(`Neue Antwort zu deiner Anfrage${subject ? ` „${subject}“` : ""}`, `New reply to your request${subject ? ` “${subject}”` : ""}`),
      title: t("Neue Antwort auf deine Anfrage", "New reply to your request"),
      lines: [body.length > 1500 ? `${body.slice(0, 1500)} …` : body],
      label: t("Anfrage ansehen und antworten", "View and reply"),
      url: ticketUrl(ticket.token),
    });
  }
  return await teamThread(user, pageId, rowId);
}
