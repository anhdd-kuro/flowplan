"use client";
// An ordinary form for the person answering it: questions with conditions,
// text blocks, pages with a progress bar, and – for signed-in people – a
// draft to continue later. Also the shared thank-you screen (placeholders,
// redirect) and the draft hook used by forms and surveys.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check } from "@phosphor-icons/react";
import { serverMessage } from "@/modules/i18n/server-message";
import { useT } from "@/modules/i18n/ui/i18n";
import FormQuestions from "./form-questions";
import type { SuggestSource } from "./form-suggest-input";
import { formItems, formLogicItems, validateFormValues, type FormConfig, type FormItem } from "@/modules/database-model/form-settings";
import { answersByName, evaluateLogic, fillPlaceholders, logicPages, redirectTarget } from "@/modules/database-model/form-logic";
import type { Field } from "@/modules/shared/types";
import { cn } from "@/modules/ui/cn";
import { DONE_CHECK, NAV, PROGRESS, PROGRESS_BAR, STEP, SURVEY_TEXT, SURVEY_TEXT_BODY, WELCOME, WELCOME_TITLE } from "./survey-parts";

// After a failed check (#716): the first invalid question is scrolled into
// view and its first control takes the focus (the group itself when it has
// none), so the message is not missed at the bottom of a long page.
export function focusFirstError(root: HTMLElement | null) {
  const group = root?.querySelector<HTMLElement>('fieldset[aria-invalid="true"]');
  if (!group) return;
  const control = group.querySelector<HTMLElement>(
    'input:not([type="hidden"]):not([hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])',
  );
  group.scrollIntoView?.({ block: "center", behavior: "smooth" });
  if (control) control.focus({ preventScroll: true });
  else {
    group.tabIndex = -1;
    group.focus({ preventScroll: true });
  }
}

// Runs focusFirstError once the errors of a failed check are rendered.
export function useFocusFirstError() {
  const root = useRef<HTMLFormElement>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (attempt) focusFirstError(root.current);
  }, [attempt]);
  return { root, failed: () => setAttempt((n) => n + 1) };
}

export type Draft = { cells: Record<string, unknown>; page: number } | null;

// Save and continue later: loads the person's draft once and saves it on
// request. `enabled` is false for anonymous forms and previews.
export function useFormDraft(token: string, enabled: boolean) {
  const t = useT();
  const [state, setState] = useState<{ loaded: boolean; draft: Draft }>({ loaded: !enabled, draft: null });
  const [status, setStatus] = useState<"" | "saving" | "saved" | "failed">("");
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetch(`/api/forms/${token}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { draft: null }))
      .catch(() => ({ draft: null }))
      .then((data: { draft: Draft }) => live && setState({ loaded: true, draft: data.draft || null }));
    return () => {
      live = false;
    };
  }, [token, enabled]);
  const save = useCallback(
    async (values: Record<string, unknown>, page: number) => {
      setStatus("saving");
      // Files stay in the browser; they are chosen again on sending.
      const cells = Object.fromEntries(Object.entries(values).filter(([, v]) => !(Array.isArray(v) && v.some((x) => typeof File !== "undefined" && x instanceof File))));
      const response = await fetch(`/api/forms/${token}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ cells, page }) }).catch(() => null);
      setStatus(response?.ok ? "saved" : "failed");
      if (!response?.ok) {
        const data = await response?.json().catch(() => ({}));
        throw new Error(serverMessage(data?.error) || t("Entwurf konnte nicht gespeichert werden.", "The draft could not be saved."));
      }
    },
    [token, t],
  );
  return { enabled, ...state, status, save };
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

// The thank-you screen: {Question} placeholders filled from the answers,
// then the optional redirect (https only) after the configured delay.
export function FormThanks({
  title,
  message,
  fields,
  values,
  redirect,
  preview = false,
  heading = "h2",
  survey = false,
  children,
}: {
  survey?: boolean;
  title: string;
  message: string;
  fields: Field[];
  values: Record<string, unknown>;
  redirect?: { url: string; delay: number };
  preview?: boolean;
  heading?: "h2" | "h3";
  children?: React.ReactNode;
}) {
  const t = useT();
  const answer = useMemo(() => answersByName(fields, values), [fields, values]);
  const target = redirect?.url ? redirectTarget(redirect.url, answer) : null;
  const delay = redirect?.delay ?? 3;
  useEffect(() => {
    if (!target || preview) return;
    const timer = setTimeout(() => location.assign(target), delay * 1000);
    return () => clearTimeout(timer);
  }, [target, delay, preview]);
  const Heading = heading;
  return (
    <div className={survey ? WELCOME : "flex flex-col items-center gap-3.75 px-1.25 py-7.5 text-success"} role="status">
      {survey ? (
        <span className={DONE_CHECK}>
          <Check weight="bold" />
        </span>
      ) : (
        <Check className="h-10 w-10" />
      )}
      <Heading className={survey && heading === "h2" ? WELCOME_TITLE : undefined}>{fillPlaceholders(title, answer)}</Heading>
      {message && <p className="whitespace-pre-wrap">{fillPlaceholders(message, answer)}</p>}
      {children}
      {target && (
        <p className={cn("muted small", !survey && "whitespace-pre-wrap")}>
          {preview
            ? t(`Nach dem Absenden geht es in ${delay} s weiter zu:`, `After sending, people go on in ${delay} s to:`)
            : t("Du wirst gleich weitergeleitet:", "You will be redirected shortly:")}{" "}
          <a href={target} rel="noreferrer">
            {target}
          </a>
        </p>
      )}
    </div>
  );
}

// Pages of an ordinary form for these answers.
export function useFormPages(fields: Field[], config: FormConfig, values: Record<string, unknown>, internal: boolean) {
  const items = useMemo(() => formItems(fields, config, internal), [fields, config, internal]);
  const logic = evaluateLogic(formLogicItems(items), values);
  const pages = logicPages(items, logic).map((p) => ({ key: p.brk?.id ?? "", title: p.brk?.kind === "page" ? p.brk.title : "", items: p.shown }));
  return { items, logic, pages };
}

export function FormFlow({
  fields,
  config,
  internal = false,
  members = [],
  related = {},
  upload,
  disabled = false,
  submitLabel,
  onSubmit,
  initial = null,
  draft,
  suggest,
}: {
  suggest?: SuggestSource;
  fields: Field[];
  config: FormConfig;
  internal?: boolean;
  members?: { id: string; name: string }[];
  related?: Record<string, { id: string; cells: { title: string } }[]>;
  upload?: (file: File) => Promise<string>;
  disabled?: boolean;
  submitLabel: string;
  // Gets the answers of shown questions; throws with a message on failure.
  onSubmit: (values: Record<string, unknown>) => Promise<void>;
  initial?: Draft;
  draft?: { status: string; save: (values: Record<string, unknown>, page: number) => Promise<void> };
}) {
  const t = useT();
  const [values, setValues] = useState<Record<string, unknown>>(initial?.cells || {});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { logic, pages } = useFormPages(fields, config, values, internal);
  const invalid = useFocusFirstError();
  const [pageKey, setPageKey] = useState(() => pages[Math.min(initial?.page ?? 0, pages.length - 1)]?.key ?? "");
  const at = Math.max(0, pages.findIndex((p) => p.key === pageKey));
  const page = pages[at];
  const last = at === pages.length - 1;
  // Checks the questions of this page (the server checks everything).
  const check = () => {
    const result = validateFormValues(fields, config, values, internal);
    const here = new Set(page.items.filter((i) => i.kind === "question").map((i) => i.id));
    const mine = Object.fromEntries(Object.entries(result.errors).filter(([key]) => here.has(key)));
    setErrors(mine);
    if (Object.keys(mine).length) invalid.failed();
    return !Object.keys(mine).length;
  };
  const go = (index: number) => {
    setPageKey(pages[index].key);
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  };
  const progress = pages.length > 1 ? Math.round((at / pages.length) * 100) : 0;
  const questions = (list: FormItem[]) =>
    list.map((item) =>
      item.kind === "question" ? (
        <FormQuestions
          key={item.id}
          only={item.id}
          fields={fields}
          config={config}
          values={values}
          errors={errors}
          disabled={disabled || busy}
          internal={internal}
          members={members}
          related={related}
          upload={upload}
          suggest={suggest}
          onChange={(id, value) => {
            setValues((previous) => ({ ...previous, [id]: value }));
            setErrors((previous) => ({ ...previous, [id]: "" }));
          }}
        />
      ) : item.kind === "text" ? (
        <div key={item.id} className="mx-0 mt-0 mb-5">
          {item.title && <h3 className={SURVEY_TEXT}>{item.title}</h3>}
          {item.body && <p className={SURVEY_TEXT_BODY}>{item.body}</p>}
        </div>
      ) : null,
    );
  return (
    // The questions are checked by check() with inline errors only (#716);
    // the browser's own bubbles are off (noValidate).
    <form
      ref={invalid.root}
      noValidate
      className="survey-accent-blue display-grid gap-1"
      onSubmit={async (e) => {
        e.preventDefault();
        setError("");
        // A field whose draft cannot be read – a time the clock change skips
        // (modules/ui/ui/date-input.tsx) – marks itself with a custom validity
        // and shows its own message, while `values` still holds its last
        // valid answer. That stale answer must not go out: with noValidate
        // the browser no longer stops the submit, so this does.
        const unreadable = [...e.currentTarget.elements].find(
          (el): el is HTMLInputElement => el instanceof HTMLInputElement && el.validity.customError,
        );
        if (unreadable) {
          unreadable.focus();
          return;
        }
        if (!check()) return;
        if (!last) return go(at + 1);
        setBusy(true);
        try {
          // Answers of questions hidden by conditions are not sent.
          await onSubmit(Object.fromEntries(Object.entries(values).filter(([key]) => !logic.hiddenFields.has(key))));
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {config.progress && pages.length > 1 && (
        <div className={cn(PROGRESS, "mb-4")} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label={t("Fortschritt", "Progress")}>
          <span className={PROGRESS_BAR} style={{ width: `${progress}%` }} />
        </div>
      )}
      {page?.title && <h2 className="mx-0 mt-0 mb-3 text-[1.1875rem]">{page.title}</h2>}
      {questions(page?.items || [])}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className={NAV}>
        {at > 0 && (
          <button type="button" className="button" disabled={busy} onClick={() => go(at - 1)}>
            <ArrowLeft /> {t("Zurück", "Back")}
          </button>
        )}
        <button className="button primary" disabled={disabled || busy}>
          {busy ? t("Wird gesendet …", "Sending …") : last ? submitLabel : t("Weiter", "Next")}
          {!last && <ArrowRight />}
        </button>
        {draft && <DraftControls status={draft.status} disabled={disabled || busy} onSave={() => void draft.save(values, at).catch(() => {})} />}
        {pages.length > 1 && <span className={cn("muted", STEP)}>{t(`Seite ${at + 1} von ${pages.length}`, `Page ${at + 1} of ${pages.length}`)}</span>}
      </div>
    </form>
  );
}
