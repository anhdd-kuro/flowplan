"use client";
// The HTML viewer (#398) for uploaded .html/.htm files: openHtml() opens it
// from anywhere (viewer-host.tsx). The page is shown in an
// <iframe sandbox=""> from the preview route (modules/viewers/html-preview.ts):
// no scripts, no forms, nothing loaded from elsewhere.
import { lazy } from "react";
import { loadView } from "@/modules/ui/ui/view-fallback";
import { ViewerHost, openViewer } from "./viewer-host";
import { HTML } from "./viewer-kinds";

const HtmlViewerDialog = lazy(() => loadView(() => import("./html-viewer-dialog"), { viewer: true }));

export function openHtml(src: string, title: string) {
  openViewer(HTML.event, src, title);
}

export function HtmlViewerHost() {
  return <ViewerHost viewer={HTML}>{(file, close) => <HtmlViewerDialog key={file.n} src={file.src} title={file.title} onClose={close} />}</ViewerHost>;
}
