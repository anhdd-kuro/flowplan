"use client";
// The PDF viewer (opened by openPdf() through PdfViewerHost in
// pdf-viewer.tsx): all pages, zoom, download, and – for who may edit the page
// the file belongs to – writing on the PDF with the ink engine
// (modules/notebooks/ui/ink, modules/notebooks/ink/README.md). Loaded on first use.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowsOut,
  Cards,
  DownloadSimple,
  FileArrowDown,
  FilePdf,
  ListBullets,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  PencilSimpleLine,
  X,
} from "@phosphor-icons/react";
import { useT } from "@/modules/i18n/ui/i18n";
import { cn } from "@/modules/ui/cn";
import { useInkShortcuts } from "@/modules/notebooks/ui/ink/use-ink-editor";
import { loadPdf, type PdfDocument } from "@/modules/ui/ui/pdf-loader";
import { AnnotateBar, currentPageOf, PdfNotice, scrollToPage, useFirstPageSize, usePdfAnnotations, ViewerPage } from "./pdf-annotations";
import { useViewerDialog } from "@/modules/viewers/ui/use-viewer-dialog";
import { PDF_CONTENTS, PdfOutlineList, PdfPageLinks, scrollToPlace, usePdfOutline } from "./pdf-links";
import type { PdfPlace } from "@/modules/shared/pdf-links";
import { stepZoom } from "@/modules/shared/pinch-zoom";
import { usePinchZoom } from "@/modules/notebooks/ui/use-pinch-zoom";
import { shortcutLetter } from "@/modules/ui/keymap";

// "Lernkarten erstellen" (#342): the AI flashcards dialog of the workspace
// (modules/study/ui/ai-cards.tsx, opened by its event) with this PDF and
// the page shown as the source – the range can be changed there. Offered
// when the workspace says the feature is usable (it answers the probe
// event synchronously) and the PDF is a file of the workspace (not a
// shared link's).
function flashcardsAvailable() {
  const probe = { available: false };
  window.dispatchEvent(new CustomEvent("flowplan:flashcards-ai-probe", { detail: probe }));
  return probe.available;
}
const fileIdOf = (src: string) => /^\/api\/files\/([\w-]+)$/.exec(src)?.[1] || null;

// Zoom of the pages, relative to the window width: buttons and keys step,
// two fingers and trackpads zoom freely (as in notebooks).
const ZOOMS = { min: 0.5, max: 3, step: 0.25 };

// A button of the bar: light on the dark bar, also after a tap.
const BAR_ICON = cn(
  "icon-button text-pdf-bar-text hover:bg-pdf-hover hover:bg-position-[initial] touch-hover:bg-pdf-hover touch-hover:bg-position-[initial]",
);
// "Anmerken", "Lernkarten erstellen": an icon only on a phone.
const BAR_BUTTON = cn(
  "mr-1.5 flex h-8.5 items-center gap-1.5 rounded-[0.5rem] bg-pdf-button bg-position-[initial] px-3 py-0 text-md font-semibold text-pdf-bar-text hover:bg-pdf-button-hover touch-hover:bg-pdf-button-hover phone-sheet:px-2.25",
);

export default function PdfViewerDialog({ src, title, page: startPage, onClose }: { src: string; title: string; page?: number; onClose: () => void }) {
  const t = useT();
  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const [error, setError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [fitWidth, setFitWidth] = useState(800);
  const [current, setCurrent] = useState(1);
  const scroller = useRef<HTMLDivElement>(null);
  // Ink on the PDF (pdf-annotations.tsx): loaded with the viewer, editable
  // for who may edit the page the file belongs to.
  const [annotating, setAnnotating] = useState(false);
  const ann = usePdfAnnotations(src, title, annotating);
  const { editor, ink, save, notice, setNotice } = ann;
  const [cards, setCards] = useState(false);
  useEffect(() => setCards(!!fileIdOf(src) && flashcardsAvailable()), [src]);
  useInkShortcuts(editor, annotating);
  async function finish() {
    if (editor.dirty && !(await save())) return;
    editor.setSelection(null);
    setAnnotating(false);
  }
  async function close() {
    if (annotating && editor.dirty && !(await save())) return;
    setAnnotating(false);
    onClose();
  }
  // The viewer closes (ink saved first) and the dialog opens over the page.
  async function createCards() {
    const fileId = fileIdOf(src);
    if (!fileId) return;
    if (annotating && editor.dirty && !(await save())) return;
    const pages = { from: current, to: current };
    onClose();
    window.dispatchEvent(new CustomEvent("flowplan:flashcards-ai", { detail: { file: { id: fileId, name: title || "PDF", pages } } }));
  }
  useEffect(() => {
    let alive = true;
    loadPdf(src)
      .then((d) => alive && setDoc(d))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [src]);
  // Keys, focus in and back to the opener, the page held (#727).
  const dialog = useViewerDialog((event) => {
    if (event.defaultPrevented) return;
    if (event.key === "Escape") void close();
    // ⌘/Ctrl+S saves annotations being written that are not saved yet
    // (#723) – otherwise it does nothing: no empty version, no error for
    // who may not write on the PDF, and no browser "Save page" either.
    if ((event.metaKey || event.ctrlKey) && shortcutLetter(event) === "s") {
      event.preventDefault();
      if (annotating && editor.dirty && ink?.canEdit) void save();
    }
    if ((event.metaKey || event.ctrlKey) && (event.key === "+" || event.key === "=")) {
      event.preventDefault();
      setZoom((z) => stepZoom(z, 1, ZOOMS.step, ZOOMS));
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "-") {
      event.preventDefault();
      setZoom((z) => stepZoom(z, -1, ZOOMS.step, ZOOMS));
    }
  });
  // Pages fit the width of the pages area (at most 900 px), times the
  // zoom – measured whenever it changes (#728): with the window, and when
  // the scrollbar comes with the pages.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setFitWidth(Math.max(120, Math.min(900, (el.clientWidth || window.innerWidth) - 32)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Pages not drawn yet take page 1's proportions (#728), so a jump to a
  // page lands on it.
  const placeholder = useFirstPageSize(doc);
  const onScroll = useCallback(() => setCurrent(currentPageOf(scroller.current)), []);
  // Opened at a page (a link to it, #392): there once the pages are laid
  // out in their proportions.
  useEffect(() => {
    if (!doc || placeholder === undefined || !startPage || startPage < 2) return;
    const frame = requestAnimationFrame(() => scrollToPage(scroller.current, Math.min(startPage, doc.numPages)));
    return () => cancelAnimationFrame(frame);
  }, [doc, placeholder, startPage]);
  // Two fingers (also while the pen draws, pen-only or not) and trackpads
  // zoom anchored where they pinch, and two fingers pan (use-pinch-zoom.ts).
  const pagesBox = useRef<HTMLDivElement>(null);
  usePinchZoom({ scroller, content: pagesBox, sheetSelector: ".pdf-page-wrap", zoom, setZoom, limits: ZOOMS });
  const width = Math.round(fitWidth * zoom);
  const { annotated, exporting, pageInk } = ann;
  // Links and contents (#813): a link jumps while not annotating (the pen
  // takes the page then); the contents open beside the pages.
  const outline = usePdfOutline(doc);
  const [contents, setContents] = useState(false);
  const go = (place: PdfPlace) => doc && void scrollToPlace(scroller.current, doc, place);
  return (
    <div
      className="pdf-viewer position-fixed inset-0 z-(--z-viewer) flex animate-fade-in flex-col bg-pdf-backdrop pr-(--safe-right) pb-(--safe-bottom) pl-(--safe-left) focus:[outline:none] print:hidden"
      role="dialog" aria-modal="true" aria-label={title || "PDF"} ref={dialog} tabIndex={-1}>
      <header className="flex min-h-13 items-center gap-2.5 border-b border-b-pdf-bar-line bg-pdf-bar pt-[calc(0.375rem+var(--safe-top))] pr-3 pb-1.5 pl-4 text-pdf-bar-text">
        <FilePdf size={20} className="shrink-0 text-pdf-icon" />
        <strong className="min-w-0 truncate text-base" title={title}>
          {title || "PDF"}
        </strong>
        {doc && (
          <span className="shrink-0 text-md text-pdf-bar-muted tabular-nums phone-sheet:hidden">
            {t(`Seite ${current} von ${doc.numPages}`, `Page ${current} of ${doc.numPages}`)}
          </span>
        )}
        <span className="no-select ml-auto flex items-center gap-0.5">
          {ink?.canEdit && doc && !annotating && (
            <button type="button" className={BAR_BUTTON} onClick={() => setAnnotating(true)} title={t("Mit Stift, Textmarker und Text anmerken", "Mark up with pen, highlighter and text")}>
              <PencilSimpleLine size={18} />
              <span className="phone-sheet:hidden">{t("Anmerken", "Annotate")}</span>
            </button>
          )}
          {cards && doc && !annotating && (
            <button
              type="button"
              className={BAR_BUTTON}
              onClick={() => void createCards()}
              aria-label={t("Lernkarten erstellen", "Create flashcards")}
              title={t(`Lernkarten mit KI aus Seite ${current} oder weiteren Seiten erstellen`, `Create flashcards with AI from page ${current} or more pages`)}
            >
              <Cards size={18} />
              <span className="phone-sheet:hidden">{t("Lernkarten erstellen", "Create flashcards")}</span>
            </button>
          )}
          {outline.length > 0 && (
            <button
              type="button"
              className={cn(BAR_ICON, contents && "bg-pdf-toggle bg-position-[initial]")}
              aria-pressed={contents}
              aria-label={t("Inhalt", "Contents")}
              title={t("Inhaltsverzeichnis des PDFs", "The PDF's table of contents")}
              onClick={() => setContents((on) => !on)}
            >
              <ListBullets size={18} />
            </button>
          )}
          <button type="button" className={BAR_ICON} aria-label={t("Verkleinern", "Zoom out")} title={t("Verkleinern", "Zoom out")} onClick={() => setZoom((z) => stepZoom(z, -1, ZOOMS.step, ZOOMS))}>
            <MagnifyingGlassMinus size={18} />
          </button>
          <span className="pdf-viewer-zoom min-w-11.5 text-center text-sm text-pdf-bar-muted tabular-nums phone-sheet:hidden">{Math.round(zoom * 100)} %</span>
          <button type="button" className={BAR_ICON} aria-label={t("Vergrößern", "Zoom in")} title={t("Vergrößern", "Zoom in")} onClick={() => setZoom((z) => stepZoom(z, 1, ZOOMS.step, ZOOMS))}>
            <MagnifyingGlassPlus size={18} />
          </button>
          <button type="button" className={cn(BAR_ICON, "phone-sheet:hidden")} aria-label={t("An Breite anpassen", "Fit to width")} title={t("An Breite anpassen", "Fit to width")} onClick={() => setZoom(1)}>
            <ArrowsOut size={18} />
          </button>
          <a className={BAR_ICON} href={src} download={title || "document.pdf"} aria-label={t("Herunterladen", "Download")} title={t("Original herunterladen", "Download the original")}>
            <DownloadSimple size={18} />
          </a>
          {annotated && (
            <button
              type="button"
              className={BAR_ICON}
              aria-label={t("Mit Anmerkungen herunterladen", "Download with annotations")}
              title={t("Mit Anmerkungen herunterladen", "Download with annotations")}
              disabled={exporting}
              onClick={() => void ann.downloadAnnotated()}
            >
              <FileArrowDown size={18} />
            </button>
          )}
          <button type="button" className={BAR_ICON} aria-label={t("Schließen", "Close")} title={t("Schließen", "Close")} onClick={() => void close()}>
            <X size={18} />
          </button>
        </span>
      </header>
      {annotating && <AnnotateBar ann={ann} onDone={() => void finish()} />}
      <PdfNotice notice={notice} onDismiss={() => setNotice(null)} />
      <div className="relative flex min-h-0 flex-1">
      {contents && outline.length > 0 && (
        <div className={PDF_CONTENTS}>
          <PdfOutlineList
            items={outline}
            current={current}
            label={t("Inhalt", "Contents")}
            onPick={(item) => {
              go(item);
              // On a phone the list covers the pages: it closes.
              if (window.matchMedia("(max-width: 700px)").matches) setContents(false);
            }}
          />
        </div>
      )}
      <div
        className={cn(
          "pdf-viewer-pages-area flex min-w-0 flex-1 touch-pan-x touch-pan-y flex-col items-center overflow-auto overscroll-contain px-4 pt-5 pb-10",
          annotating && "select-none [-webkit-touch-callout:none]",
        )}
        ref={scroller}
        onScroll={onScroll}
      >
        {error ? (
          <p className="m-auto text-pdf-bar-text" role="alert">
            {t("Das PDF ließ sich nicht anzeigen. Du kannst es herunterladen.", "The PDF could not be shown. You can download it.")}
          </p>
        ) : !doc ? (
          <p className="m-auto text-pdf-bar-text" role="status">
            {t("PDF wird geladen …", "Loading PDF …")}
          </p>
        ) : (
          <div className="pdf-viewer-sheets mx-auto my-0 flex shrink-0 flex-col items-center gap-4" ref={pagesBox}>
            {Array.from({ length: doc.numPages }, (_, i) => (
              <ViewerPage
                key={i}
                doc={doc}
                number={i + 1}
                width={width}
                ink={pageInk}
                placeholder={placeholder}
                overlay={() => <PdfPageLinks doc={doc} page={i + 1} active={!annotating} onPlace={go} />}
              />
            ))}
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
