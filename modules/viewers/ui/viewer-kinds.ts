// Which file each viewer host (viewer-host.tsx) opens: its open event, the
// class of the file's block in a document and the link's data attribute with
// the name. Shared by the hosts and tests/viewer-host.test.ts.
import { isHtmlName } from "@/modules/files/html-files";
import { isPreviewableSheet } from "@/modules/files/sheet-files";
import { isPreviewableOffice } from "@/modules/files/office-files";
import { modelFormatOf, type ModelFormat } from "@/modules/files/model-formats";
import type { FileViewer } from "./viewer-host";

export const HTML: FileViewer<boolean> = { event: "flowplan:html", block: ".html-block", data: "html", kindOf: isHtmlName };
export const SHEET: FileViewer<boolean> = { event: "flowplan:sheet", block: ".sheet-block", data: "sheet", kindOf: isPreviewableSheet };
export const OFFICE: FileViewer<boolean> = { event: "flowplan:office", block: ".office-block", data: "office", kindOf: isPreviewableOffice };
export const MODEL: FileViewer<ModelFormat> = { event: "flowplan:model", block: ".model-block", data: "model", kindOf: modelFormatOf };
