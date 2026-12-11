// The whole document on a whiteboard's large page card, loaded with the first such card
// (modules/documents/ui/page-card-doc.tsx). Every file that shows a board passes it as the
// board's `PageCardDocument` prop (modules/whiteboards/ui/whiteboard.tsx): the board sits
// below `documents` and must not import it.
import { lazy } from "react";
import { loadView } from "@/modules/ui/ui/view-fallback";

export const PageCardDocument = lazy(() => loadView(() => import("./page-card-doc")));
