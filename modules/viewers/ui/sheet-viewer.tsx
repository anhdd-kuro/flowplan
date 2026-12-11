"use client";
// The spreadsheet viewer (#402) for uploaded .csv, .xlsx and .numbers files:
// openSheet() opens it from anywhere (viewer-host.tsx). An .xls is only
// downloaded.
import { lazy } from "react";
import { loadView } from "@/modules/ui/ui/view-fallback";
import { ViewerHost, openViewer } from "./viewer-host";
import { SHEET } from "./viewer-kinds";

const SheetViewerDialog = lazy(() => loadView(() => import("./sheet-viewer-dialog"), { viewer: true }));

export function openSheet(src: string, title: string) {
  openViewer(SHEET.event, src, title);
}

export function SheetViewerHost() {
  return <ViewerHost viewer={SHEET}>{(file, close) => <SheetViewerDialog key={file.n} src={file.src} title={file.title} onClose={close} />}</ViewerHost>;
}
