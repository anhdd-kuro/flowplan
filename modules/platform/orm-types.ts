// Column types the generated Drizzle schema (scripts/db-drizzle-schema.mjs)
// needs beyond drizzle-orm/pg-core 0.45.
import { customType } from "drizzle-orm/pg-core";

// bytea (Yjs states, blobs): bytes in, bytes out. pg hands out a Buffer,
// node:sqlite a Uint8Array; both are Uint8Array.
export const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => "bytea",
});
