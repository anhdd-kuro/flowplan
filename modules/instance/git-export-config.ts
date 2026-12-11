// The Git repository the scheduled Markdown export pushes to, read from the
// environment (the administrator of the server sets it, not the interface,
// so the access token never lands in the database or a backup). Cut verbatim
// out of modules/import-export/git-export.ts, which does the Git work: the
// administration reports whether the export is set up without importing it.
//   EXPORT_GIT_URL      https://git.example.org/family/notes.git
//   EXPORT_GIT_TOKEN    a token with write access to that repository
//   EXPORT_GIT_USERNAME the user name for the token (default "flowplan")
//   EXPORT_GIT_BRANCH   default "main"
//   EXPORT_GIT_IMPORT   "true": take over changes made in the repository

export type GitConfig = { url: string; branch: string; username: string; token: string; importChanges: boolean };
export function gitConfig(): GitConfig | null {
  const url = process.env.EXPORT_GIT_URL?.trim();
  if (!url) return null;
  // Plain http only for tests against a local server, never in production.
  const scheme = process.env.FLOWPLAN_GIT_ALLOW_HTTP === "1" && process.env.NODE_ENV !== "production" ? "https?" : "https";
  if (!new RegExp(`^${scheme}:\\/\\/[^\\s/@]+(\\/[^\\s]*)?$`).test(url)) throw new Error("EXPORT_GIT_URL muss eine https-Adresse ohne Zugangsdaten sein.");
  return {
    url,
    branch: process.env.EXPORT_GIT_BRANCH?.trim() || "main",
    username: process.env.EXPORT_GIT_USERNAME?.trim() || "flowplan",
    token: process.env.EXPORT_GIT_TOKEN || "",
    importChanges: process.env.EXPORT_GIT_IMPORT === "true",
  };
}

export type GitRun = { at: number; commit: string | null; pushed: boolean; imported: number; error: string | null };
