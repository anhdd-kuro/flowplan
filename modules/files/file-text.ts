import { ensureLocal } from "@/modules/platform/storage";
import { isPagesName } from "@/modules/files/office-files";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { and, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { run } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { filesTable } from "@/modules/platform/db-schema/files";
import { fileTextsTable } from "./db-schema/file-texts";
import { MAX_PDF_TEXT, pdfScanImages, pdfText } from "./pdf-text";
import { OFFICE_TYPES, officeKind, officeText } from "./office-text";
import { ocrImage } from "./ocr";
import { leaderDuty } from "@/modules/platform/cluster/leader";

const MAX_PDF_BYTES = 50 * 1024 * 1024,
  TIMEOUT = 30000;
const runtime = globalThis as typeof globalThis & {
  flowplanFileTextTimer?: ReturnType<typeof setInterval>;
  flowplanFileTextBusy?: boolean;
};

function withTimeout<T>(promise: Promise<T>, ms = TIMEOUT) {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

const OCR_TIMEOUT = 180000,
  MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const ocrEnabled = () => process.env.FLOWPLAN_OCR !== "0";
const IMAGE_TYPES = ["image/png", "image/jpeg"];
// Office and image types are listed for the query; names catch Office
// files uploaded without a specific type.
const officeMimes = Object.keys(OFFICE_TYPES);

async function extract(file: { id: string; name: string; mime: string }) {
  await ensureLocal(file.id);
  const path = resolve(
    process.env.FLOWPLAN_DATA_DIR || "./data",
    "uploads",
    file.id,
  );
  const size = statSync(path).size;
  const office = officeKind(file.mime, file.name);
  if (office) {
    if (size > MAX_PDF_BYTES) return { text: "", status: "too-large" };
    return {
      text: await withTimeout(officeText(readFileSync(path), office)),
      status: "ok",
    };
  }
  // Apple Numbers (#790): the cells of every sheet, read like the
  // spreadsheet preview (modules/files/sheet-numbers.ts, with its caps).
  if (/\.numbers$/i.test(file.name.trim())) {
    if (size > MAX_PDF_BYTES) return { text: "", status: "too-large" };
    const { numbersText } = await import("@/modules/files/sheet-numbers");
    return { text: await withTimeout(numbersText(readFileSync(path), MAX_PDF_TEXT)), status: "ok" };
  }
  // Apple Pages (#799): the body text, read like the Office preview
  // (modules/files/pages-reader.ts, with its caps).
  if (isPagesName(file.name)) {
    if (size > MAX_PDF_BYTES) return { text: "", status: "too-large" };
    const { pagesText } = await import("@/modules/files/pages-reader");
    return { text: await withTimeout(pagesText(readFileSync(path), MAX_PDF_TEXT)), status: "ok" };
  }
  if (IMAGE_TYPES.includes(file.mime)) {
    if (!ocrEnabled()) return { text: "", status: "skipped" };
    if (size > MAX_IMAGE_BYTES) return { text: "", status: "too-large" };
    return {
      text: await withTimeout(ocrImage(readFileSync(path)), OCR_TIMEOUT),
      status: "ocr",
    };
  }
  if (size > MAX_PDF_BYTES) return { text: "", status: "too-large" };
  const data = readFileSync(path);
  const text = await withTimeout(pdfText(data));
  if (text.trim().length >= 20 || !ocrEnabled()) return { text, status: "ok" };
  // Scanned documents: recognise the page images.
  const pages = await withTimeout(pdfScanImages(data), OCR_TIMEOUT);
  const recognised: string[] = [];
  const started = Date.now();
  for (const image of pages) {
    if (Date.now() - started > OCR_TIMEOUT) break;
    recognised.push(await withTimeout(ocrImage(image), OCR_TIMEOUT));
  }
  return {
    text: [text, ...recognised].join("\n").trim().slice(0, MAX_PDF_TEXT),
    status: pages.length ? "ocr" : "ok",
  };
}
// Names read by their extension, whatever their type.
const TEXT_SUFFIXES = ["docx", "xlsx", "pptx", "odt", "ods", "odp", "numbers", "pages"];

// Extracts text of PDFs, Office, Numbers and Pages files and images without a stored result;
// failures are stored too, so a broken file is not retried on every run.
export async function extractPendingFileTexts(limit = 5) {
  const f = filesTable,
    t = fileTextsTable;
  const pending = (await orm
    .select({ id: f.id, name: f.name, mime: f.mime })
    .from(f)
    .leftJoin(t, eq(t.file_id, f.id))
    .where(
      and(
        isNull(t.file_id),
        isNull(f.deleted_at),
        or(
          inArray(f.mime, ["application/pdf", ...IMAGE_TYPES, ...officeMimes]),
          ...TEXT_SUFFIXES.map((suffix) => like(sql`lower(${f.name})`, `%.${suffix}`)),
        ),
      ),
    )
    .limit(limit)) as { id: string; name: string; mime: string }[];
  for (const file of pending) {
    let text = "",
      status = "ok";
    try {
      ({ text, status } = await extract(file));
    } catch (error) {
      status = "error";
      console.error(
        `Text extraction failed for file ${file.id}:`,
        (error as Error).message,
      );
    }
    // The file may have been deleted meanwhile; then nothing is stored.
    // Raw: INSERT … SELECT of some columns (the builder wants every one,
    // and extracted_at keeps its default).
    await run(
      "INSERT INTO file_texts(file_id,text,status) SELECT id,?,? FROM files WHERE id=? ON CONFLICT DO NOTHING",
      text.slice(0, MAX_PDF_TEXT),
      status,
      file.id,
    );
  }
  return pending.length;
}

export function startFileTextWorker() {
  if (runtime.flowplanFileTextTimer) return;
  const tick = () => leaderDuty("file-text", round);
  const round = async () => {
    // Cluster mode: the leader only (modules/platform/cluster/leader.ts).
    if (runtime.flowplanFileTextBusy) return;
    runtime.flowplanFileTextBusy = true;
    try {
      while (await extractPendingFileTexts()) {}
    } catch (error) {
      console.error("PDF text extraction failed", error);
    } finally {
      runtime.flowplanFileTextBusy = false;
    }
  };
  runtime.flowplanFileTextTimer = setInterval(() => void tick(), 10000);
  runtime.flowplanFileTextTimer.unref();
  void tick();
}
