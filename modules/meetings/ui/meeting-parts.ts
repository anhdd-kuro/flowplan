// Class lists of the meeting block (Tailwind unit U4+) that a browser spec
// reuses: tests/browser/hints-errors-focus.spec.ts measures the capture hint.
import { cn } from "@/modules/ui/cn";

// The capture hint under the start buttons (#766): a line of its own, not
// squeezed between them on a narrow block; `muted` colours it.
export const CAPTURE_HINT = cn("basis-full text-md");
