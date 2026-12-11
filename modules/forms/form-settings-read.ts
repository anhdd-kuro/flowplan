// The stored form settings of a database page, read on their own: saving
// a survey (modules/forms/survey-server.ts) needs only this read, not the
// whole form handling (modules/forms/forms.ts, which re-exports it).
import { eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { formsTable } from "@/modules/platform/db-schema/forms";
import { formConfigSchema } from "@/modules/database-model/form-settings";

export async function formSettings(pageId: string) {
  const [raw] = (await orm.select().from(formsTable).where(eq(formsTable.page_id, pageId)).limit(1)) as {
    token: string;
    enabled: number;
    internal: number;
    anonymous: number;
    config: string;
  }[];
  return raw
    ? { ...raw, config: formConfigSchema.parse(JSON.parse(raw.config)) }
    : null;
}
// A database's form as stored, with its settings read.
export type FormSettings = NonNullable<Awaited<ReturnType<typeof formSettings>>>;
