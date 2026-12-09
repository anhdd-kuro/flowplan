// Origins block extensions may load from (modules/marketplace/plugins.ts). Kept small: the
// proxy (proxy.ts) reads it for the frame-src of the Content Security Policy.
import { eq } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { pluginsTable } from "@/modules/platform/db-schema/plugins";

// PLUGIN_ALLOWED_ORIGINS: HTTPS origins separated by commas or spaces.
export function envPluginOrigins(raw = process.env.PLUGIN_ALLOWED_ORIGINS || ""): string[] {
  const out = new Set<string>();
  for (const part of raw.split(/[\s,]+/).filter(Boolean)) {
    try {
      const url = new URL(part);
      if (url.protocol === "https:" && !url.username && !url.password) out.add(url.origin);
    } catch {}
  }
  return [...out];
}
// Everything frames may come from: the listed origins and those of the
// registered plugins.
export async function pluginFrameOrigins(): Promise<string[]> {
  const out = new Set(envPluginOrigins());
  try {
    for (const row of await orm.selectDistinct({ origin: pluginsTable.origin }).from(pluginsTable).where(eq(pluginsTable.enabled, 1)))
      if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(row.origin)) out.add(row.origin);
  } catch {}
  return [...out].sort();
}
