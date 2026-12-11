// The code lives in modules/shared/stored-zip.ts (the files module builds
// package ZIPs with it); the tests and upstream's callers keep this path.
export { crc32, storedZip, storedZipParts } from "@/modules/shared/stored-zip";
