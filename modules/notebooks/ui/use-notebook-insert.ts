"use client";
import { useCallback, useEffect, useRef } from "react";
import { useT } from "@/modules/i18n/ui/i18n";
import type { InkEditor } from "@/modules/notebooks/ui/ink/use-ink-editor";
import { clientToPage, type PageSize } from "@/modules/shared/ink/coords";
import { placeImage } from "@/modules/notebooks/ink/image";
import { inkId, type InkImage } from "@/modules/shared/ink/model";
import { isPicture, preparePicture, uploadToPage, type NotebookPicture } from "@/modules/notebooks/ui/notebook-media";
import { CLIP_TYPE, getClip, type PdfClip } from "@/modules/ui/pdf-clip";

type XY = { x: number; y: number };

// Points per pixel of a picture (96 per inch).
const PX = 0.75;

export function useNotebookInsert({
  pageId,
  editor,
  sizeOf,
  current,
  canEdit,
  onError,
  onBusy,
  onPdf,
  onClip,
  refuse,
}: {
  // Said instead of uploading (guests of an edit link, #280).
  refuse?: string;
  pageId: string;
  editor: InkEditor;
  sizeOf: (sheetId: string) => PageSize | undefined;
  current: () => string;
  canEdit: boolean;
  onError: (message: string) => void;
  onBusy: (text: string) => void;
  // A PDF dropped or pasted: imported as sheets.
  onPdf?: (file: File) => void;
  // A region of a PDF dragged from the side panel (#392, modules/ui/pdf-clip.ts).
  onClip?: (clip: PdfClip, sheetId: string, at: XY | null) => void;
}) {
  const t = useT();
  // The middle of what is visible of a sheet, in its page units.
  const visibleCentre = useCallback((sheetId: string): XY | null => {
    const layer = document.querySelector<HTMLElement>(`.notebook-sheet[data-sheet="${CSS.escape(sheetId)}"] .ink-layer`);
    const size = sizeOf(sheetId);
    if (!layer || !size) return null;
    const rect = layer.getBoundingClientRect();
    const top = Math.max(rect.top, 0),
      bottom = Math.min(rect.bottom, window.innerHeight);
    const left = Math.max(rect.left, 0),
      right = Math.min(rect.right, window.innerWidth);
    if (bottom <= top || right <= left) return null;
    return clientToPage((left + right) / 2, (top + bottom) / 2, rect, size);
  }, [sizeOf]);

  const place = useCallback(
    (sheetId: string, item: Omit<InkImage, "x" | "y" | "w" | "h" | "id" | "type">, natural: { width: number; height: number }, at?: XY | null, max = 0.6) => {
      const size = sizeOf(sheetId);
      if (!size) return;
      const box = placeImage(natural, size, { at: at ?? visibleCentre(sheetId), max });
      const image: InkImage = { id: inkId(), type: "image", ...box, ...item };
      editor.change(sheetId, (list) => [...list, image]);
      editor.pick({ page: sheetId, id: image.id });
    },
    [editor, sizeOf, visibleCentre],
  );

  // Files from the picker, the camera, the clipboard or a drop.
  const insertFiles = useCallback(
    async (files: File[], sheetId = current(), at?: XY | null) => {
      if (!canEdit || !sheetId) return;
      if (refuse) return onError(refuse);
      const pdf = files.find((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
      if (pdf && onPdf) onPdf(pdf);
      const pictures = files.filter(isPicture);
      if (!pictures.length && !pdf) onError(t("Bitte ein Bild wählen (PNG, JPEG, WebP, GIF, HEIC).", "Please choose a picture (PNG, JPEG, WebP, GIF, HEIC)."));
      let offset = 0;
      for (const file of pictures.slice(0, 20)) {
        onBusy(t("Bild wird hochgeladen …", "Uploading picture …"));
        try {
          const ready = await preparePicture(file);
          const uploaded = await uploadToPage(pageId, ready.file);
          if (!uploaded.mime.startsWith("image/")) throw new Error(t("Dieses Bild kann Flowplan nicht anzeigen.", "Flowplan cannot show this picture."));
          const width = ready.width || uploaded.placeholder?.w || 400,
            height = ready.height || uploaded.placeholder?.h || 300;
          const spot = at ? { x: at.x + offset, y: at.y + offset } : null;
          place(sheetId, { file: uploaded.id }, { width: width * PX, height: height * PX }, spot);
          offset += 18;
        } catch (e) {
          onError((e as Error).message || t("Das Bild konnte nicht hochgeladen werden.", "The picture could not be uploaded."));
        } finally {
          onBusy("");
        }
      }
    },
    [canEdit, current, onBusy, onError, onPdf, pageId, place, refuse, t],
  );

  // ⌘V with a picture on the clipboard (copied ink goes first, see useInkShortcuts).
  const filesRef = useRef(insertFiles);
  filesRef.current = insertFiles;
  useEffect(() => {
    if (!canEdit) return;
    const paste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, [contenteditable=true], [role=dialog]")) return;
      if (!document.querySelector(".notebook-view")) return;
      const files = [...(event.clipboardData?.files || [])].filter((f) => isPicture(f) || f.type === "application/pdf");
      if (!files.length) return;
      event.preventDefault();
      void filesRef.current(files);
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [canEdit]);

  // Dropping files onto a sheet: where they land.
  const dropProps = canEdit
    ? {
        onDragOver: (e: React.DragEvent) => {
          const types = [...e.dataTransfer.types];
          if (!types.includes("Files") && !(onClip && types.includes(CLIP_TYPE))) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        },
        onDrop: (e: React.DragEvent) => {
          const files = [...e.dataTransfer.files];
          const clip = onClip ? getClip(e.dataTransfer.getData(CLIP_TYPE)) : null;
          if (!files.length && !clip) return;
          e.preventDefault();
          const sheet = (e.target as Element).closest<HTMLElement>(".notebook-sheet");
          const sheetId = sheet?.dataset.sheet || current();
          const layer = sheet?.querySelector<HTMLElement>(".ink-layer");
          const size = sizeOf(sheetId);
          const at = layer && size ? clientToPage(e.clientX, e.clientY, layer.getBoundingClientRect(), size) : null;
          if (clip) return void onClip!(clip, sheetId, at);
          void insertFiles(files, sheetId, at);
        },
      }
    : {};

  const insertPicture = useCallback(
    (picture: NotebookPicture, natural?: { width: number; height: number }) => {
      const sheetId = current();
      const w = picture.width || natural?.width || 400,
        h = picture.height || natural?.height || 300;
      place(sheetId, { file: picture.id }, { width: w * PX, height: h * PX });
    },
    [current, place],
  );
  return { insertFiles, insertPicture, place, dropProps, visibleCentre };
}

export type NotebookInsert = ReturnType<typeof useNotebookInsert>;
