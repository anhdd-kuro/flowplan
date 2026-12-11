// The stored row of a database and its records, as the API hands them out
// (fields, views, record layout and the settings a client may see --
// modules/databases/database-settings-store.ts clientSettings keeps the Git
// token and secret out): read by the command API and by the features that
// only need a database's fields and rows, without loading the API
// (modules/api/api.ts re-exports these for its other callers).
import { all, one } from "@/modules/platform/db";
import { HttpError } from "@/modules/platform/http-error";
import { parseRecordLayout } from "@/modules/database-model/record-layout";
import { publicHiddenFieldIds, stripCells } from "@/modules/record-access/field-access";
import { clientSettings, databaseSettings } from "./database-settings-store";
import type { Database, Row } from "@/modules/shared/types";

// Whole rows go into API responses (database, rows): raw, so no column is
// left out.
export async function database(pid: string): Promise<Database> {
  const raw = await one<{
    page_id: string;
    fields: string;
    views: string;
    version: number;
    record_layout?: string;
    settings?: string;
  }>("SELECT * FROM databases WHERE page_id=?", pid);
  if (!raw) throw new HttpError(404, "Datenbank nicht gefunden.");
  const { record_layout, settings: _settings, ...rest } = raw;
  return {
    ...rest,
    fields: JSON.parse(raw.fields),
    views: JSON.parse(raw.views),
    recordLayout: parseRecordLayout(record_layout),
    settings: clientSettings(await databaseSettings(pid)),
  };
}
export async function rows(pid: string): Promise<Row[]> {
  return (await all<Row & { cells: string }>(
    "SELECT * FROM rows WHERE page_id=? ORDER BY position",
    pid,
  )).map((r) => ({ ...r, cells: JSON.parse(r.cells) }));
}
// Records visible on public pages and share links: private ones stay hidden.
// Cells of properties with a read rule are left out (modules/record-access/field-access.ts).
export async function publicRows(pid: string): Promise<Row[]> {
  const hidden = publicHiddenFieldIds((await database(pid)).fields);
  return (await rows(pid))
    .filter((r) => r.access !== "private")
    .map((r) => ({ ...r, cells: stripCells(r.cells, hidden) }));
}
