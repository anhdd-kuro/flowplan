"use client";
// Save and continue later, shared by forms and surveys: the person's draft
// and the button that stores it.
import { useCallback, useEffect, useState } from "react";
import { serverMessage } from "@/modules/i18n/server-message";
import { useT } from "@/modules/i18n/ui/i18n";
import { formApiPath } from "@/modules/forms/form-paths";

export type Draft = { cells: Record<string, unknown>; page: number } | null;

// An answer of a file question holds the chosen files until it is sent.
export const holdsFiles = (value: unknown) => Array.isArray(value) && value.some((x) => typeof File !== "undefined" && x instanceof File);

// Save and continue later: loads the person's draft once and saves it on
// request. `enabled` is false for anonymous forms and previews. `controls`
// is undefined then, and also when the stored draft could not be read: a
// save would replace a draft the person has not seen.
export function useFormDraft(token: string, enabled: boolean) {
  const t = useT();
  const [state, setState] = useState<{ loaded: boolean; draft: Draft; unreadable: boolean }>({ loaded: !enabled, draft: null, unreadable: false });
  const [status, setStatus] = useState<"" | "saving" | "saved" | "failed">("");
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetch(formApiPath(token), { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ draft: Draft }>) : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(
        (data) => live && setState({ loaded: true, draft: data.draft || null, unreadable: false }),
        (error: unknown) => {
          console.error("The form's draft could not be loaded", error);
          if (live) setState({ loaded: true, draft: null, unreadable: true });
        },
      );
    return () => {
      live = false;
    };
  }, [token, enabled]);
  const save = useCallback(
    async (values: Record<string, unknown>, page: number) => {
      setStatus("saving");
      // Files stay in the browser; they are chosen again on sending.
      const cells = Object.fromEntries(Object.entries(values).filter(([, v]) => !holdsFiles(v)));
      const response = await fetch(formApiPath(token), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ cells, page }) }).catch(() => null);
      setStatus(response?.ok ? "saved" : "failed");
      if (!response?.ok) {
        const data = await response?.json().catch(() => ({}));
        throw new Error(serverMessage(data?.error) || t("Entwurf konnte nicht gespeichert werden.", "The draft could not be saved."));
      }
    },
    [token, t],
  );
  return { loaded: state.loaded, draft: state.draft, controls: enabled && !state.unreadable ? { status, save } : undefined };
}

// The note and button for drafts below a form.
export function DraftControls({ status, disabled, onSave }: { status: string; disabled: boolean; onSave: () => void }) {
  const t = useT();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className="button" disabled={disabled || status === "saving"} onClick={onSave}>
        {t("Speichern und später weitermachen", "Save and continue later")}
      </button>
      {status === "saved" && <span className="muted small" role="status">{t("Entwurf gespeichert – du kannst später hier weitermachen.", "Draft saved – you can continue here later.")}</span>}
      {status === "failed" && <span className="error small" role="alert">{t("Entwurf konnte nicht gespeichert werden.", "The draft could not be saved.")}</span>}
    </span>
  );
}
