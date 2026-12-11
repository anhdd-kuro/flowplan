// Fetches and reads a DXF or DWG drawing for the drawing viewer (#384):
// the worker (parse-worker.ts) answers with the scene to draw.
import { dwgVersion } from "@/modules/viewers/drawing-model";
import type { DrawingScene } from "@/modules/viewers/drawing-scene";
import type { DrawingJob, DrawingResult } from "./drawing-data";
import { LoadError, fetchModel, runWorker } from "@/modules/viewers/model-load";

// The DWG reader (LibreDWG), served by Flowplan itself (app/libredwg).
const DWG_READER = "/libredwg/dist/libredwg-web.js";

export type DrawingProblem =
  | { kind: "too-large"; limitMb: number }
  | { kind: "download" }
  | { kind: "parse" }
  | { kind: "empty" }
  | { kind: "binary" }
  | { kind: "memory" }
  | { kind: "dwg"; release: string | null }
  | { kind: "reader"; offline: boolean };
export class DrawingLoadError extends LoadError<DrawingProblem> {}
const fail = (problem: DrawingProblem) => new DrawingLoadError(problem);

export async function loadDrawing(src: string, format: "dxf" | "dwg", signal: AbortSignal): Promise<{ scene: DrawingScene; release: string | null }> {
  const buffer = await fetchModel(src, format, signal, fail);
  const version = format === "dwg" ? dwgVersion(new Uint8Array(buffer, 0, Math.min(6, buffer.byteLength))) : null;
  if (format === "dwg" && !version) throw fail({ kind: "dwg", release: null });
  const release = version?.release ?? version?.code ?? null;
  const scene = await inWorker({ format, buffer, readerUrl: new URL(DWG_READER, location.origin).href }, signal, release);
  return { scene, release };
}

async function inWorker(job: DrawingJob, signal: AbortSignal, release: string | null): Promise<DrawingScene> {
  const result = await runWorker<DrawingResult>(new Worker(new URL("./parse-worker.ts", import.meta.url), { type: "module" }), job, signal);
  // An error the worker did not catch: LibreDWG gave up on the file.
  if (!result) throw fail(job.format === "dwg" ? { kind: "dwg", release } : { kind: "parse" });
  if (result.ok) return result.scene;
  if (result.error === "reader") throw fail({ kind: "reader", offline: navigator.onLine === false });
  if (result.error === "dwg") throw fail({ kind: "dwg", release });
  throw fail({ kind: result.error });
}
