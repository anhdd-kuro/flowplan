import { z } from "zod";
import { and, eq, sql as q } from "drizzle-orm";
import { HttpError } from "@/modules/platform/http-error";
import { orm } from "@/modules/platform/orm";
import { membersTable } from "@/modules/platform/db-schema/members";
import { validDateValue } from "@/modules/shared/date-values";
import { foldName } from "@/modules/shared/fold-name";
import { isComputedProperty, MAX_OPTIONS, MAX_TEXT_VALUE, type PagePropertyDef } from "./page-properties";

// A value for a definition as stored, or null for "no value" (removed).
export async function parsePropertyValue(def: PagePropertyDef, value: unknown, workspaceId: string): Promise<unknown> {
  if (isComputedProperty(def.type)) throw new HttpError(400, `${def.name}: Diese Eigenschaft wird automatisch gesetzt.`);
  if (value === null || value === undefined || value === "") return null;
  const bad = (): never => {
    throw new HttpError(400, `${def.name}: Ungültiger Wert.`);
  };
  switch (def.type) {
    case "number": {
      const n = typeof value === "string" && value.trim() ? Number(value.replace(",", ".")) : value;
      if (typeof n !== "number" || !Number.isFinite(n)) bad();
      return n;
    }
    case "checkbox":
      if (typeof value !== "boolean") bad();
      return value ? true : null;
    case "date":
      if (!validDateValue(value)) bad();
      return value;
    case "select": {
      if (typeof value !== "string") bad();
      const option = def.options.find((o) => foldName(o) === foldName(String(value)));
      if (!option) throw new HttpError(400, `${def.name}: Unbekannte Auswahl.`);
      return option;
    }
    case "multiselect": {
      const list = z.array(z.string()).max(MAX_OPTIONS).safeParse(Array.isArray(value) ? value : [value]);
      if (!list.success) bad();
      const chosen = [...new Set(list.data!.map((v) => def.options.find((o) => foldName(o) === foldName(v)) ?? null))];
      if (chosen.includes(null)) throw new HttpError(400, `${def.name}: Unbekannte Auswahl.`);
      return chosen.length ? chosen : null;
    }
    case "person": {
      if (typeof value !== "string") bad();
      if (!(await orm.select({ one: q`1` }).from(membersTable).where(and(eq(membersTable.workspace_id, workspaceId), eq(membersTable.user_id, String(value)))).limit(1)).length)
        throw new HttpError(400, `${def.name}: Mitglied fehlt.`);
      return value;
    }
    default: {
      if (typeof value !== "string" && typeof value !== "number") bad();
      const text = String(value).replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim();
      if (text.length > MAX_TEXT_VALUE) throw new HttpError(400, `${def.name}: Höchstens 2000 Zeichen.`);
      return text || null;
    }
  }
}
