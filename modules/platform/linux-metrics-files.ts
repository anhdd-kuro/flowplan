import { readFileSync } from "node:fs";

export type ReadMetricFile = (path: string) => string | null;
export const readMetricFile: ReadMetricFile = (path) => {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return null;
  }
};
