// The ink on a shared or published PDF, read-only (modules/pdf/ink-store.ts).
import { serverError } from "@/modules/platform/request-context";
import { NextResponse } from "next/server";
import { HttpError } from "@/modules/platform/http-error";
import { publicFileInk } from "@/modules/pdf/ink-store";
import { withShareRequest } from "@/modules/publishing/share-access";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ token: string; fileId: string }> }) {
  try {
    const { token, fileId } = await params;
    return NextResponse.json(
      await withShareRequest(req, async () => await publicFileInk(token, fileId)),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof HttpError ? e.message : "Datei nicht verfügbar." },
      { status: e instanceof HttpError ? e.status : serverError(e) },
    );
  }
}
