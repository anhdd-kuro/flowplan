import { z } from "zod";
import { and, asc, count as countOf, eq, sql } from "drizzle-orm";
import { id } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { bibliographyTable } from "./db-schema/bibliography";
import { doiCacheTable } from "./db-schema/doi-cache";
import { HttpError } from "@/modules/platform/http-error";
import { isGuest, requireMember } from "@/modules/workspaces/permissions";
import { safeFetch } from "@/modules/platform/safe-fetch";
import {
  CITATION_LIMITS,
  normalizeDoi,
  parseReferences,
  sanitizeItem,
  suggestKey,
  uniqueKey,
  type CslItem,
} from "../document-model/citations";
import type { Identity } from "@/modules/shared/types";

// The workspace's bibliography: CSL-JSON items by citation key, filled by
// BibTeX/CSL-JSON imports (Zotero) and resolved DOIs. Citations in
// documents carry a copy of their item, so documents, exports and shared
// pages work without this table.
const MAX_LIBRARY = 5000;
const DOI_CACHE_DAYS = 30;

export async function bibliography(user: Identity, workspaceId: string) {
  await requireMember(user, workspaceId);
  // Guests see only the pages shared with them, not the whole library.
  if (await isGuest(user, workspaceId)) return [];
  return (await orm.select({ item: bibliographyTable.item }).from(bibliographyTable).where(eq(bibliographyTable.workspace_id, workspaceId)).orderBy(asc(bibliographyTable.key))).map(
    (row) => JSON.parse(row.item) as CslItem,
  );
}
// Adds or updates items (same key: replaced). Inside a transaction.
export async function addToBibliography(user: Identity, workspaceId: string, items: CslItem[]) {
  await requireMember(user, workspaceId, "editor");
  if (items.length > CITATION_LIMITS.items) throw new HttpError(413, "Zu viele Einträge auf einmal (höchstens 5000).");
  const count = Number((await orm.select({ n: countOf() }).from(bibliographyTable).where(eq(bibliographyTable.workspace_id, workspaceId)))[0]?.n || 0);
  let added = 0,
    updated = 0;
  const stored: CslItem[] = [];
  for (const raw of items) {
    const item = sanitizeItem(raw);
    if (!item) continue;
    const json = JSON.stringify(item);
    if (json.length > 50000) continue;
    const [existing] = await orm
      .select({ id: bibliographyTable.id })
      .from(bibliographyTable)
      .where(and(eq(bibliographyTable.workspace_id, workspaceId), eq(bibliographyTable.key, item.id)))
      .limit(1);
    if (existing) {
      await orm.update(bibliographyTable).set({ item: json }).where(eq(bibliographyTable.id, existing.id));
      updated++;
    } else {
      if (count + added >= MAX_LIBRARY)
        throw new HttpError(413, "Die Literaturliste ist voll (höchstens 5000 Einträge).");
      await orm.insert(bibliographyTable).values({ id: id(), workspace_id: workspaceId, key: item.id, item: json, created_by: user.id, created_at: Date.now() });
      added++;
    }
    stored.push(item);
  }
  return { added, updated, items: stored };
}
export async function importBibliography(user: Identity, input: Record<string, unknown>) {
  const { workspaceId, text } = z
    .object({ workspaceId: z.uuid(), text: z.string().min(1).max(CITATION_LIMITS.text) })
    .parse(input);
  await requireMember(user, workspaceId, "editor");
  let items: CslItem[];
  try {
    items = parseReferences(text);
  } catch (error) {
    throw new HttpError(400, (error as Error).message || "Die Literaturdatei ist ungültig.");
  }
  if (!items.length) throw new HttpError(400, "Keine Literaturangaben gefunden (BibTeX oder CSL-JSON).");
  return await addToBibliography(user, workspaceId, items);
}
export async function removeFromBibliography(user: Identity, input: Record<string, unknown>) {
  const { workspaceId, key } = z.object({ workspaceId: z.uuid(), key: z.string().min(1).max(200) }).parse(input);
  await requireMember(user, workspaceId, "editor");
  await orm.delete(bibliographyTable).where(and(eq(bibliographyTable.workspace_id, workspaceId), eq(bibliographyTable.key, key)));
  return { ok: true };
}

// Metadata of a DOI as CSL-JSON (DOI content negotiation: Crossref,
// DataCite, mEDRA …), cached; only through the SSRF-safe fetch.
export async function resolveDoi(raw: unknown, fetcher = safeFetch): Promise<Omit<CslItem, "id">> {
  const doi = normalizeDoi(raw);
  if (!doi) throw new HttpError(400, "Keine gültige DOI (z. B. 10.1000/xyz123).");
  const key = doi.toLowerCase();
  const [cached] = await orm.select({ item: doiCacheTable.item, fetched_at: doiCacheTable.fetched_at }).from(doiCacheTable).where(eq(doiCacheTable.doi, key)).limit(1);
  if (cached && cached.fetched_at > Date.now() - DOI_CACHE_DAYS * 86400000) return JSON.parse(cached.item);
  const response = await fetcher(`https://doi.org/${doi.split("/").map(encodeURIComponent).join("/")}`, {
    accept: "application/vnd.citationstyles.csl+json",
    maxBytes: 500_000,
    timeout: 10000,
  });
  if (response.status === 404) throw new HttpError(404, "Diese DOI ist nicht bekannt.");
  if (response.status !== 200 || !/json/i.test(response.type))
    throw new HttpError(502, "Die DOI konnte gerade nicht aufgelöst werden.", { service: "doi", host: "doi.org" });
  let item: CslItem | null = null;
  try {
    item = sanitizeItem(JSON.parse(response.body), "doi");
  } catch {
    item = null;
  }
  if (!item) throw new HttpError(502, "Die DOI-Daten sind unvollständig.", { service: "doi", host: "doi.org" });
  const { id: _, ...data } = { ...item, DOI: item.DOI || doi };
  await orm
    .insert(doiCacheTable)
    .values({ doi: key, item: JSON.stringify(data), fetched_at: Date.now() })
    .onConflictDoUpdate({ target: doiCacheTable.doi, set: { item: sql`excluded.item`, fetched_at: sql`excluded.fetched_at` } });
  return data;
}
// A resolved DOI in the bibliography: an existing entry with that DOI is
// reused, otherwise it gets a key like "mueller2021deep".
export async function bibliographyForDoi(user: Identity, workspaceId: string, data: Omit<CslItem, "id">) {
  await requireMember(user, workspaceId, "editor");
  const known = (await orm.select({ item: bibliographyTable.item }).from(bibliographyTable).where(eq(bibliographyTable.workspace_id, workspaceId)))
    .map((r) => JSON.parse(r.item) as CslItem)
    .find((item) => item.DOI && data.DOI && item.DOI.toLowerCase() === data.DOI.toLowerCase());
  if (known) return known;
  const key = await uniqueKey(suggestKey(data), async (k) =>
    (await orm.select({ x: sql`1` }).from(bibliographyTable).where(and(eq(bibliographyTable.workspace_id, workspaceId), eq(bibliographyTable.key, k))).limit(1)).length > 0,
  );
  return (await addToBibliography(user, workspaceId, [{ ...data, id: key }])).items[0];
}
