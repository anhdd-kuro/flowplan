"use client";
// The 3D viewer (#384) for STL, OBJ, glTF/GLB, 3MF, STEP and IGES files:
// openModel() opens it from anywhere (viewer-host.tsx). Its chunk
// (viewer3d/dialog.tsx, with three.js) loads only when a model is opened.
// DXF and DWG drawings open the drawing viewer (viewer2d/dialog.tsx), a
// chunk of its own with nothing of three.js.
import { lazy } from "react";
import { loadView } from "@/modules/ui/ui/view-fallback";
import { isDrawingFormat } from "@/modules/files/model-formats";
import { ViewerHost, openViewer } from "./viewer-host";
import { MODEL } from "./viewer-kinds";

const ModelViewerDialog = lazy(() => loadView(() => import("./viewer3d/dialog"), { viewer: true }));
const DrawingViewerDialog = lazy(() => loadView(() => import("./viewer2d/dialog"), { viewer: true }));

export function openModel(src: string, title: string) {
  openViewer(MODEL.event, src, title);
}

export function ModelViewerHost() {
  return (
    <ViewerHost viewer={MODEL}>
      {(file, close) => {
        const format = file.kind;
        return isDrawingFormat(format) ? (
          <DrawingViewerDialog key={file.n} src={file.src} title={file.title} format={format} onClose={close} />
        ) : (
          <ModelViewerDialog key={file.n} src={file.src} title={file.title} format={format} onClose={close} />
        );
      }}
    </ViewerHost>
  );
}
