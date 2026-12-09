// Joins class names and resolves Tailwind conflicts (the later class wins):
// `cn("px-2 text-sm", active && "bg-primary", className)`. npm `cn` with the
// tables `cn build` fitted to the fork's sources and theme (pnpm run cn →
// cn-tables.ts). Plain module: server and client.
//
// Do not mix the old CSS classes with utilities in one call: a class named
// like a utility (`inline`, `grid`, `fixed`) is merged as one.
import { createCn } from "cn/engine";
import tables from "./cn-tables";

export const cn = createCn(tables);
