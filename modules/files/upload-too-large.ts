// The refusal for a file over the upload limit, naming the limit and who
// can raise it. Cut verbatim out of modules/databases/upload-request.ts so a
// caller that only needs the refusal (modules/chat/chat-files.ts) does not
// load the whole upload request; upload-request re-exports the name.
import { HttpError } from "@/modules/platform/http-error";
import type { Identity } from "@/modules/shared/types";

// The refusal names the limit and who can raise it: an administrator
// learns where (Administration → Grenzen & Aufbewahrung), everybody else
// that the administration can.
export const uploadTooLarge = (maxUploadMb: number, user?: Pick<Identity, "isAdmin">) =>
  new HttpError(
    413,
    user?.isAdmin
      ? `Die Datei ist zu groß: Du kannst Dateien bis ${maxUploadMb} MB hochladen. Erhöhen kannst du die Grenze in der Administration unter „Grenzen & Aufbewahrung“ (Größte Datei beim Hochladen).`
      : `Die Datei ist zu groß: Du kannst Dateien bis ${maxUploadMb} MB hochladen. Die Administration kann diese Grenze erhöhen.`,
  );
