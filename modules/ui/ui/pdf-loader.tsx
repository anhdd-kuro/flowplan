"use client";
// The pdf.js loader of the PDF viewer (modules/pdf/ui/pdf-viewer.tsx), which
// previews and the viewer share: loading a document, drawing a page, the
// first page as a thumbnail, and openPdf(), which asks the viewer host to
// open a PDF.
import { useEffect, useRef, useState } from "react";
import { FilePdf } from "@phosphor-icons/react";
import { canvasSize } from "@/modules/shared/ink/coords";

export type PdfDocument = import("pdfjs-dist").PDFDocumentProxy;
export const EVENT = "flowplan:pdf";

export function openPdf(src: string, title: string, page?: number) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { src, title, page } }));
}

let library: Promise<typeof import("pdfjs-dist")> | null = null;
function pdfjs() {
  // Only in the browser. The server's build drops this branch
  // (`typeof window` is known there): it would otherwise resolve pdf.js and
  // its worker against the server's external pdfjs-dist ("can't be
  // external"), for a render that never loads them.
  if (typeof window !== "undefined")
    library ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((lib) => {
      lib.GlobalWorkerOptions.workerPort = new Worker(
        new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url),
        { type: "module" },
      );
      return lib as unknown as typeof import("pdfjs-dist");
    });
  return library ?? Promise.reject(new Error("pdf.js runs in the browser only."));
}
// One loaded document per file, shared by previews and the viewer.
const documents = new Map<string, Promise<PdfDocument>>();
export function loadPdf(src: string) {
  let doc = documents.get(src);
  if (!doc) {
    doc = (async () => {
      const response = await fetch(src, { credentials: "same-origin" });
      if (!response.ok) throw new Error(String(response.status));
      const data = new Uint8Array(await response.arrayBuffer());
      const lib = await pdfjs();
      return lib.getDocument({
        data,
        cMapUrl: "/pdfjs/cmaps/",
        cMapPacked: true,
        standardFontDataUrl: "/pdfjs/standard_fonts/",
        wasmUrl: "/pdfjs/wasm/",
      }).promise;
    })();
    doc.catch(() => documents.delete(src));
    documents.set(src, doc);
  }
  return doc;
}
// The text layer of pages `from`–`to` (within the document), a paragraph
// break between pages – for flashcards from a page range
// (modules/study/ui/ai-cards.tsx). Scans without a text layer give "".
export async function pdfPagesText(src: string, from: number, to: number) {
  const doc = await loadPdf(src);
  const first = Math.max(1, Math.min(from, to, doc.numPages)),
    last = Math.min(doc.numPages, Math.max(from, to));
  const pages: string[] = [];
  for (let n = first; n <= last; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    let text = "";
    for (const item of content.items) {
      if (!("str" in item)) continue;
      text += item.str + (item.hasEOL ? "\n" : "");
    }
    pages.push(text.replace(/[ \t]+\n/g, "\n").trim());
  }
  return { text: pages.filter(Boolean).join("\n\n"), from: first, to: last, total: doc.numPages };
}
export const pdfPageCount = async (src: string) => (await loadPdf(src)).numPages;
// A PDF from this device, before it is uploaded (choosing pages for the
// whiteboard, #455): read here, never fetched. `primePdf` keeps it for the
// address it gets once uploaded, so it is not fetched again.
export async function loadPdfFile(file: Blob): Promise<PdfDocument> {
  const data = new Uint8Array(await file.arrayBuffer());
  const lib = await pdfjs();
  return lib.getDocument({
    data,
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    wasmUrl: "/pdfjs/wasm/",
  }).promise;
}
export function primePdf(src: string, doc: PdfDocument) {
  if (!documents.has(src)) documents.set(src, Promise.resolve(doc));
}
// A canvas draws one page at a time: a new size (zoom) cancels the
// drawing still in progress.
const drawing = new WeakMap<HTMLCanvasElement, { cancel: () => void }>();
// `width` in CSS pixels, drawn at the device pixel ratio (at most 2×);
// `ratio` 1 draws exactly `width` pixels wide (the whiteboard, #455).
export async function renderPage(doc: PdfDocument, number: number, canvas: HTMLCanvasElement, width: number, ratio?: number) {
  drawing.get(canvas)?.cancel();
  const page = await doc.getPage(number);
  const base = page.getViewport({ scale: 1 });
  const size = canvasSize(base, width, ratio ?? (window.devicePixelRatio || 1));
  const viewport = page.getViewport({ scale: size.scale });
  drawing.get(canvas)?.cancel();
  canvas.width = size.width;
  canvas.height = size.height;
  canvas.style.aspectRatio = `${base.width} / ${base.height}`;
  const task = page.render({ canvas, viewport });
  drawing.set(canvas, task);
  try {
    await task.promise;
  } catch (error) {
    if ((error as Error)?.name !== "RenderingCancelledException") throw error;
  } finally {
    if (drawing.get(canvas) === task) drawing.delete(canvas);
  }
}

// The first page as a small preview.
export function PdfThumbnail({ src, width = 220 }: { src: string; width?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    loadPdf(src)
      .then((doc) => {
        if (alive && canvas.current) return renderPage(doc, 1, canvas.current, width);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [src, width]);
  return failed ? <FilePdf size={40} className="pdf-thumb-fallback" /> : <canvas ref={canvas} className="pdf-thumb" />;
}
