// Which block extensions a published page or shared record shows
// (modules/publishing/ui/public-page.tsx, public-record.tsx); registering and
// the rest of the block extensions: modules/marketplace/plugins.ts.
import { all } from "@/modules/platform/db";

// Whether published pages may show a plugin's blocks (modules/publishing/publication.ts).
export async function publicPluginIds(workspaceId: string) {
  return new Set(
    (await all<{ id: string }>("SELECT id FROM plugins WHERE workspace_id=? AND enabled=1 AND public=1", workspaceId)).map((r) => r.id),
  );
}
