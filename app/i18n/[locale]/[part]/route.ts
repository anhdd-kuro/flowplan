// /i18n/<code>/<part>.js|json?v=<version>: one part of a language's
// catalogue (modules/i18n/catalog-parts-server.ts) – .js for the page's head,
// .json for code loaded later. Public – the sign-in page needs it too – and
// cached for a year under its version. Another version (a page of an older
// build) gets 404 and nothing to keep: the current texts stored under the old
// address would replace what that page needs, also in the offline copy
// (public/sw.js answers from its copy, modules/i18n/catalog-parts-client.ts
// falls back to English).
import { catalogPart } from "@/modules/i18n/catalog-parts-server";
export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ locale: string; part: string }> }) {
  const { locale, part } = await params;
  const found = await catalogPart(locale, part);
  if (!found) return new Response("Not found", { status: 404 });
  const version = new URL(req.url).searchParams.get("v");
  if (version !== null && version !== found.version)
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(found.body, {
    headers: {
      "Content-Type": found.type,
      "Cache-Control": version ? "public, max-age=31536000, immutable" : "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
