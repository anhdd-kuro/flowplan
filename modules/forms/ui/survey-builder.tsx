"use client";
import { translate, type Locale } from "@/modules/i18n/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  At,
  CalendarBlank,
  CaretCircleDown,
  CheckSquare,
  Clock,
  Copy,
  Gauge,
  GridFour,
  Hash,
  Link as LinkIcon,
  ListNumbers,
  Paperclip,
  Phone,
  Plus,
  RadioButton,
  Rows,
  SlidersHorizontal,
  Star,
  TextAlignLeft,
  TextT,
  ThumbsUp,
  Trash,
  Article,
  DotsThreeOutline,
} from "@phosphor-icons/react";
import { useT, useLocale } from "@/modules/i18n/ui/i18n";
import { Select } from "@/modules/ui/ui/select";
import { SurveyRunner } from "./survey-runner";
import { SurveyResults } from "./survey-results";
import { choiceTypes, isQuestion, newQuestion, surveySchema, type Condition, type Survey, type SurveyItem, type SurveyQuestion, type SurveyType } from "@/modules/database-model/survey";
import { formRedirect, type FormConfig } from "@/modules/database-model/form-settings";
import { validRedirect } from "@/modules/database-model/form-logic";
import { FormConditionEditor, FormFollowUpSettings, type ConditionTarget } from "./form-logic-editor";
import type { Field, Row } from "@/modules/shared/types";
import { cn } from "@/modules/ui/cn";
import { SURVEY_ACCENTS } from "./survey-accents";
import { BOX, BOX_LEGEND, REQUIRED, ROW, TEXT_LABEL } from "./survey-parts";
import { FormTextInput } from "./form-text-input";
import { clientPublicBase } from "@/modules/publishing/public-pages";
import { PublicSharingNote, usePublicSharing } from "@/modules/publishing/ui/public-sharing-note";

// Labels in the editor and the settings stack their text over the field.
const LABELS = "[&_label]:display-grid [&_label]:gap-1 [&_label.checkbox-label]:flex";
// The editor pane next to the outline: scrolls on its own, not when narrow.
const EDITOR = cn("display-grid min-h-0 min-w-0 gap-3 overflow-y-auto overscroll-contain pt-0.5 pr-1.5 pb-0.5 pl-0.5 builder-narrow:overflow-visible", LABELS);
// The settings tab: every group boxed, also those of FormFollowUpSettings.
const SETTINGS = cn(
  "display-grid gap-3 [&_fieldset]:m-0 [&_fieldset]:display-grid [&_fieldset]:gap-1.5 [&_fieldset]:rounded-md [&_fieldset]:border [&_fieldset]:border-solid [&_fieldset]:border-border [&_fieldset]:px-3 [&_fieldset]:py-2.5 [&_legend]:px-1 [&_legend]:py-0 [&_legend]:font-semibold",
  LABELS,
);
// A button under the outline: add a question, a text block, a page break.
const ADD = "flex items-center justify-start gap-2 rounded-[0.5rem] px-2.5 py-2 text-md font-semibold text-secondary-text";
const ADD_HOVER = "[&:hover]:bg-surface [&:hover]:text-foreground";
// The line over a page break, a text block or a question in the editor.
const EYEBROW = "m-0 flex items-center gap-1.5 text-sm font-semibold text-muted-foreground";
// An answer, row or column in the editor: its field takes the room.
const OPTION = "flex gap-1.5 [&_input]:min-w-0 [&_input]:flex-1";

type Texts = Record<string, { title: string; options?: string[] }>;
type Form = { token: string; enabled: number; internal: number; anonymous: number; config: FormConfig } | null;

export const typeInfo: Record<SurveyType, { icon: typeof TextT; de: string; en: string }> = {
  short: { icon: TextT, de: "Kurze Antwort", en: "Short answer" },
  long: { icon: TextAlignLeft, de: "Langer Text", en: "Long text" },
  single: { icon: RadioButton, de: "Einfachauswahl", en: "Single choice" },
  multiple: { icon: CheckSquare, de: "Mehrfachauswahl", en: "Multiple choice" },
  dropdown: { icon: CaretCircleDown, de: "Dropdown", en: "Dropdown" },
  yesno: { icon: ThumbsUp, de: "Ja / Nein", en: "Yes / no" },
  rating: { icon: Star, de: "Sterne", en: "Star rating" },
  nps: { icon: Gauge, de: "Weiterempfehlung (NPS)", en: "Net Promoter Score" },
  scale: { icon: DotsThreeOutline, de: "Skala", en: "Scale" },
  slider: { icon: SlidersHorizontal, de: "Schieberegler", en: "Slider" },
  number: { icon: Hash, de: "Zahl", en: "Number" },
  email: { icon: At, de: "E-Mail", en: "E-mail" },
  phone: { icon: Phone, de: "Telefon", en: "Phone" },
  url: { icon: LinkIcon, de: "Website", en: "Website" },
  date: { icon: CalendarBlank, de: "Datum", en: "Date" },
  time: { icon: Clock, de: "Uhrzeit", en: "Time" },
  file: { icon: Paperclip, de: "Datei-Upload", en: "File upload" },
  matrix: { icon: GridFour, de: "Matrix (Likert)", en: "Matrix (Likert)" },
  ranking: { icon: ListNumbers, de: "Rangfolge", en: "Ranking" },
};

// A survey made from an existing form: its questions as survey questions.
export function surveyFromForm(fields: Field[], config: FormConfig, de: Locale): { survey: Survey; texts: Texts } {
  if (config.survey?.items.length) {
    const texts: Texts = {};
    for (const item of config.survey.items)
      if (isQuestion(item)) {
        const f = fields.find((x) => x.id === item.field);
        texts[item.id] = { title: item.title || f?.name || "", options: f?.options };
      }
    return { survey: config.survey, texts };
  }
  const survey = surveySchema.parse({ enabled: true });
  const texts: Texts = {};
  const order = config.fieldOrder;
  const asked = fields
    .filter((f) => !config.hiddenFields.includes(f.id) && ["text", "number", "select", "multiselect", "email", "phone", "url", "date", "files"].includes(f.type))
    .sort((a, b) => (order.includes(a.id) ? order.indexOf(a.id) : 999) - (order.includes(b.id) ? order.indexOf(b.id) : 999));
  for (const f of asked) {
    const style = config.questionStyles?.[f.id];
    const type: SurveyType =
      f.type === "text"
        ? style === "long"
          ? "long"
          : "short"
        : f.type === "select"
          ? style === "buttons"
            ? "single"
            : "dropdown"
          : f.type === "multiselect"
            ? "multiple"
            : f.type === "number"
              ? style === "scale"
                ? "scale"
                : "number"
              : f.type === "files"
                ? "file"
                : (f.type as SurveyType);
    const { question } = newQuestion(type, de);
    const q: SurveyQuestion = { ...question, field: f.id, title: f.name, required: config.requiredFields.includes(f.id), description: config.descriptions[f.id] || "", ...(type === "scale" ? { min: 1, max: 10, minLabel: "", maxLabel: "" } : {}) };
    survey.items.push(q);
    texts[q.id] = { title: f.name, options: f.options };
  }
  return { survey, texts };
}

// The survey builder: questions with their types and options, conditions,
// pages, a preview, settings, sharing and results – saved in one step.
export function SurveyBuilder({
  pageTitle,
  fields,
  version,
  form,
  rows,
  editable,
  act,
  members = [],
}: {
  pageTitle: string;
  fields: Field[];
  version: number;
  form: Form;
  rows: Row[];
  editable: boolean;
  act: (b: Record<string, unknown>) => Promise<unknown>;
  // Workspace members who can be told about new answers.
  members?: { id: string; name: string }[];
}) {
  const t = useT();
  const de = useLocale();
  const config = form?.config;
  const initial = useMemo(() => surveyFromForm(fields, config || ({ fieldOrder: [], hiddenFields: [], requiredFields: [], descriptions: {}, questionStyles: {} } as unknown as FormConfig), de), [fields, config, de]);
  const [survey, setSurvey] = useState<Survey>({ ...initial.survey, enabled: true });
  const [texts, setTexts] = useState<Texts>(initial.texts);
  const [formTexts, setFormTexts] = useState({
    title: config?.title || "",
    description: config?.description || "",
    submitLabel: config?.submitLabel || t("Absenden", "Submit"),
    successTitle: config?.successTitle || t("Vielen Dank!", "Thank you!"),
    successMessage: config?.successMessage || "",
    // Shared with ordinary forms; an older survey's own redirect moves here.
    redirectUrl: config ? formRedirect(config)?.url || "" : "",
    redirectDelay: config?.redirectUrl ? config.redirectDelay : 3,
    confirmation: config?.confirmation || { enabled: false, subject: "", message: "" },
    notifyMembers: config?.notifyMembers || [],
  });
  const followUpValid = validRedirect(formTexts.redirectUrl);
  const [selected, setSelected] = useState<string | null>(initial.survey.items[0]?.id ?? null);
  const [tab, setTab] = useState<"questions" | "preview" | "settings" | "share" | "results">("questions");
  const [picker, setPicker] = useState(!initial.survey.items.length);
  // Saved automatically shortly after the last change; nothing is saved
  // before the first change (opening the builder alone changes nothing).
  const [dirty, setDirtyState] = useState(false);
  const [status, setStatus] = useState<"saved" | "saving" | "failed">("saved");
  const revision = useRef(0);
  const failedRevision = useRef(-1);
  const saving = useRef(false);
  const knownVersion = useRef(version);
  useEffect(() => {
    if (version > knownVersion.current) knownVersion.current = version;
  }, [version]);
  const setDirty = (on: true) => {
    revision.current += 1;
    setDirtyState(on);
  };
  const [copied, setCopied] = useState(false);
  // Sharing switches answer at once and fall back when saving fails.
  const [share, setShare] = useState({ enabled: !!form?.enabled, public: form ? form.internal === 0 : false, anonymous: !!form?.anonymous });
  // Who may share publicly (#819): asked while the survey is not public yet.
  const sharing = usePublicSharing(editable && tab === "share" && !(share.enabled && share.public));
  const toggle = async (key: "enabled" | "public" | "anonymous", on: boolean) => {
    const before = share;
    setShare({ ...share, [key]: on });
    const body = key === "public" ? { internal: !on } : { [key]: on };
    if (!(await act({ action: "form.update", ...body }))) setShare(before);
  };
  const items = survey.items;
  const item = items.find((i) => i.id === selected);
  const change = (next: SurveyItem[]) => {
    setSurvey({ ...survey, items: next });
    setDirty(true);
  };
  const update = (id: string, patch: Partial<SurveyQuestion> | Partial<SurveyItem>) => change(items.map((i) => (i.id === id ? ({ ...i, ...patch } as SurveyItem) : i)));
  const setText = (id: string, patch: Partial<{ title: string; options: string[] }>) => {
    setTexts({ ...texts, [id]: { ...texts[id], ...patch } as { title: string; options?: string[] } });
    setDirty(true);
  };
  const add = (type: SurveyType | "text" | "page") => {
    const at = item ? items.indexOf(item) + 1 : items.length;
    let created: SurveyItem;
    if (type === "text") created = { kind: "text", id: Math.random().toString(36).slice(2, 10), title: t("Abschnitt", "Section"), body: "" };
    else if (type === "page") created = { kind: "page", id: Math.random().toString(36).slice(2, 10), title: "" };
    else {
      const made = newQuestion(type, de);
      created = made.question;
      setTexts((x) => ({ ...x, [made.question.id]: { title: made.title, options: made.options } }));
    }
    change([...items.slice(0, at), created, ...items.slice(at)]);
    setSelected(created.id);
    setPicker(false);
  };
  const move = (id: string, d: number) => {
    const i = items.findIndex((x) => x.id === id);
    if (i + d < 0 || i + d >= items.length) return;
    const next = [...items];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    change(next);
  };
  const remove = (id: string) => {
    const q = items.find((x) => x.id === id);
    // Conditions that depended on the question are dropped.
    const fieldsOf = q && isQuestion(q) ? (q.type === "matrix" ? q.rows.map((r) => r.field) : [q.field]) : [];
    change(items.filter((x) => x.id !== id).map((x) => (x.showIf && fieldsOf.includes(x.showIf.field) ? { ...x, showIf: undefined } : x)));
    setSelected(null);
  };
  // What keeps the draft from being saved (checked here, so typing does not
  // produce error messages from the server).
  const problem = useMemo(() => {
    for (const q of items.filter(isQuestion)) {
      const text = texts[q.id];
      const name = text?.title.trim();
      if (!name) return t("Eine Frage hat noch keinen Text.", "A question has no text yet.");
      if (["single", "dropdown", "multiple", "ranking", "yesno"].includes(q.type)) {
        const options = text.options || [];
        if (!options.length) return t(`„${name}“ braucht mindestens eine Antwort.`, `“${name}” needs at least one answer.`);
        if (options.some((o) => !o.trim())) return t(`„${name}“ hat eine leere Antwort.`, `“${name}” has an empty answer.`);
      }
      if (q.type === "matrix" && (!q.rows.length || q.columns.length < 2 || q.rows.some((r) => !r.label.trim()) || q.columns.some((c) => !c.trim())))
        return t(`„${name}“: Jede Zeile und Spalte braucht einen Text.`, `“${name}”: every row and column needs a text.`);
      if (q.type === "scale" && (q.min ?? 1) >= (q.max ?? 5)) return t(`„${name}“: „Bis“ muss größer sein als „Von“.`, `“${name}”: “To” must be larger than “From”.`);
    }
    if (!followUpValid) return t("Die Weiterleitung braucht eine Adresse mit https://.", "The redirect needs an address starting with https://.");
    return "";
  }, [items, texts, t, followUpValid]);
  const save = async () => {
    if (saving.current || !editable) return;
    saving.current = true;
    const at = revision.current;
    setStatus("saving");
    const questions = Object.fromEntries(items.filter(isQuestion).map((q) => [q.id, texts[q.id]]));
    const result = (await act({ action: "survey.save", version: knownVersion.current, survey: { ...survey, redirect: undefined }, questions, form: formTexts })) as { fields: Record<string, string> } | null;
    saving.current = false;
    if (!result) {
      failedRevision.current = at;
      setStatus("failed");
      return;
    }
    knownVersion.current += 1;
    // New questions got their properties; the draft (which may have changed
    // while saving) takes the ids over.
    const id = (ref: string) => result.fields[ref] || ref;
    setSurvey((now) => ({
      ...now,
      items: now.items.map(
        (i) =>
          ({
            ...i,
            ...(i.showIf ? { showIf: { ...i.showIf, field: id(i.showIf.field) } } : {}),
            ...(isQuestion(i) ? { field: id(i.field), rows: i.rows.map((r) => ({ ...r, field: id(r.field) })) } : {}),
          }) as SurveyItem,
      ),
    }));
    if (revision.current === at) setDirtyState(false);
    setStatus("saved");
  };
  const latestSave = useRef(save);
  latestSave.current = save;
  const pending = useRef({ dirty, problem });
  pending.current = { dirty, problem };
  useEffect(() => {
    if (!editable || !dirty || status === "saving" || problem || failedRevision.current === revision.current) return;
    const timer = setTimeout(() => void latestSave.current(), 900);
    return () => clearTimeout(timer);
  }, [survey, texts, formTexts, dirty, status, problem, editable]);
  // Closing the builder right after typing still saves.
  useEffect(
    () => () => {
      if (pending.current.dirty && !pending.current.problem) void latestSave.current();
    },
    [],
  );
  // Fields for the preview: saved ones plus drafts of new questions.
  const previewFields: Field[] = useMemo(() => {
    const list = [...fields];
    for (const q of items.filter(isQuestion)) {
      const text = texts[q.id];
      const set = (id: string, name: string, options?: string[]) => {
        const at = list.findIndex((f) => f.id === id);
        const f = { id, name, type: "text" as const, options };
        if (at >= 0) list[at] = { ...list[at], name, options: options ?? list[at].options };
        else list.push(f);
      };
      if (q.type === "matrix") q.rows.forEach((r) => set(r.field, `${text?.title} – ${r.label}`, q.columns));
      else set(q.field, text?.title || "", text?.options);
    }
    return list;
  }, [fields, items, texts]);
  const previewSurvey = { ...survey, items: items.map((i) => (isQuestion(i) ? { ...i, title: texts[i.id]?.title || "" } : i)) };
  // A public survey on the address for public pages (#819, modules/publishing/public-pages.ts).
  const link = form?.token ? `${typeof location === "undefined" ? "" : share.public ? clientPublicBase() : location.origin}/forms/${form.token}` : "";
  const questionsBefore = (id: string) => items.slice(0, items.findIndex((x) => x.id === id)).filter(isQuestion);
  return (
    <div className="display-grid min-w-0 grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-b-border">
        <div className="no-select -mb-px flex self-end overflow-x-auto overflow-y-hidden overscroll-x-contain" role="tablist" aria-label={t("Umfrage", "Survey")}>
          {(
            [
              ["questions", t("Fragen", "Questions")],
              ["preview", t("Vorschau", "Preview")],
              ["settings", t("Einstellungen", "Settings")],
              ["share", t("Teilen", "Share")],
              ["results", t(`Ergebnisse (${rows.length})`, `Results (${rows.length})`)],
            ] as const
          ).map(([key, label]) => (
            <button key={key} role="tab" aria-selected={tab === key} className={cn("border-b-2 px-3 py-2.25 font-semibold whitespace-nowrap", tab === key ? "border-primary text-foreground" : "border-b-transparent text-secondary-text")} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </div>
        {editable && (
          <SaveStatus
            state={status === "failed" ? "failed" : dirty && problem ? "paused" : status === "saving" ? "saving" : dirty ? "pending" : "saved"}
            problem={problem}
            onRetry={() => {
              failedRevision.current = -1;
              void save();
            }}
          />
        )}
      </div>
      {tab === "questions" && (
        <div className="display-grid h-[min(62vh,38.75rem)] grid-cols-[minmax(14.375rem,18.75rem)_minmax(0,1fr)] items-stretch gap-5 builder-narrow:h-auto builder-narrow:grid-cols-1">
          <nav className="survey-outline flex min-h-0 min-w-0 flex-col gap-2.5 overflow-y-auto overscroll-contain pr-1 builder-narrow:overflow-visible" aria-label={t("Ablauf der Umfrage", "Survey outline")}>
            <ol className="m-0 display-grid list-none gap-0.5 p-0">
              {items.map((i, index) => {
                const Icon = i.kind === "question" ? typeInfo[i.type].icon : i.kind === "text" ? Article : Rows;
                const label = i.kind === "question" ? texts[i.id]?.title : i.kind === "text" ? i.title || t("Textblock", "Text block") : i.title || t("Neue Seite", "New page");
                const number = i.kind === "question" ? items.slice(0, index + 1).filter(isQuestion).length : null;
                const page = i.kind === "page" ? items.slice(0, index + 1).filter((x) => x.kind === "page").length + 1 : null;
                const chosen = selected === i.id && !picker;
                const pageBreak = i.kind === "page";
                return (
                  <li
                    key={i.id}
                    className={cn(
                      "flex min-w-0 items-center rounded-[0.5rem]",
                      // The shared `.selected` of globals.css (blue-light, blue text) as before.
                      chosen && "selected",
                      pageBreak && "mx-0 mt-1.5 mb-0.5 rounded-none border-t border-t-border [--tw-border-style:dashed] [&:hover]:rounded-[0.5rem]",
                      chosen ? "rounded-[0.5rem] bg-blue-light" : "[&:hover]:bg-surface",
                    )}
                  >
                    <button
                      type="button"
                      className={cn(
                        "flex min-w-0 flex-1 items-center justify-start gap-2.5 p-2 text-left text-md-plus",
                        pageBreak && "text-xs-plus font-semibold tracking-[0.04em] text-muted-foreground uppercase",
                        chosen && "text-accent-strong",
                      )}
                      aria-current={selected === i.id && !picker}
                      onClick={() => {
                        setSelected(i.id);
                        setPicker(false);
                      }}
                    >
                      {number !== null ? <span className={cn("display-grid h-5.5 w-5.5 flex-none place-items-center rounded-[0.375rem] text-xs-plus font-semibold tabular-nums", chosen ? "bg-primary text-primary-foreground" : "bg-surface text-secondary-text")}>{number}</span> : <Icon aria-hidden className="w-5.5 flex-none text-muted-foreground" />}
                      <span className="line-clamp-2 min-w-0 flex-1 wrap-anywhere">{page !== null ? `${t(`Seite ${page}`, `Page ${page}`)}${i.title ? ` · ${i.title}` : ""}` : label || <em className="text-muted-foreground">{t("Ohne Text", "No text")}</em>}</span>
                      {i.kind === "question" && i.required && (
                        <span className={cn(REQUIRED, "text-signal")} title={t("Pflichtfrage", "Required")}>
                          *
                        </span>
                      )}
                      {i.showIf && <span className="flex-none rounded-[0.25rem] bg-hover px-1.25 py-0 text-2xs font-semibold text-secondary-text">{t("wenn", "if")}</span>}
                    </button>
                    {editable && (
                      <span className={cn("no-select flex flex-none opacity-0 [transition:opacity_0.15s] focus-within:opacity-100 hover-none:opacity-100 [li:hover_&]:opacity-100 [&_.icon-button]:h-6.5 [&_.icon-button]:w-6.5", chosen && "opacity-100")}>
                        <button type="button" className="icon-button" aria-label={t(`${label} nach oben`, `${label} up`)} disabled={index === 0} onClick={() => move(i.id, -1)}>
                          <ArrowUp />
                        </button>
                        <button type="button" className="icon-button" aria-label={t(`${label} nach unten`, `${label} down`)} disabled={index === items.length - 1} onClick={() => move(i.id, 1)}>
                          <ArrowDown />
                        </button>
                        <button type="button" className="icon-button" aria-label={t(`${label} löschen`, `Delete ${label}`)} onClick={() => remove(i.id)}>
                          <Trash />
                        </button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
            {editable && (
              <div className="position-sticky bottom-0 mt-auto display-grid gap-1.5 border-t border-t-border bg-background pt-2.5">
                <button
                  type="button"
                  className={cn(ADD, "border border-dashed border-border text-primary", picker ? "border-solid border-primary bg-blue-light [&:hover]:text-foreground" : "[&:hover]:bg-surface [&:hover]:text-foreground")}
                  onClick={() => setPicker(true)}
                  aria-pressed={picker}
                >
                  <Plus aria-hidden /> {t("Frage hinzufügen", "Add question")}
                </button>
                <div className="display-grid grid-cols-2 gap-1">
                  <button type="button" className={cn(ADD, ADD_HOVER)} onClick={() => add("text")}>
                    <Article aria-hidden /> {t("Text", "Text")}
                  </button>
                  <button type="button" className={cn(ADD, ADD_HOVER)} onClick={() => add("page")}>
                    <Rows aria-hidden /> {t("Seitenumbruch", "Page break")}
                  </button>
                </div>
              </div>
            )}
          </nav>
          <div className={EDITOR}>
            {picker && editable ? (
              <div className="display-grid gap-4.5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="m-0 font-display text-[1.5rem] font-normal">{t("Welche Art von Frage?", "What kind of question?")}</h3>
                  {items.length > 0 && (
                    <button type="button" className="text-button" onClick={() => setPicker(false)}>
                      {t("Abbrechen", "Cancel")}
                    </button>
                  )}
                </div>
                {typeGroups.map((group) => (
                  <section key={group.en} aria-label={translate(de)(group.de, group.en)}>
                    <h4 className="mx-0 mt-0 mb-1.5 text-xs-plus font-semibold tracking-[0.04em] text-muted-foreground uppercase">{translate(de)(group.de, group.en)}</h4>
                    <div className="display-grid grid-cols-[repeat(auto-fill,minmax(10.625rem,1fr))] gap-1.5" role="group">
                      {group.types.map((type) => {
                        const Icon = typeInfo[type].icon;
                        return (
                          <button
                            key={type}
                            type="button"
                            className="flex items-center justify-start gap-2.5 rounded-md border border-border [background:var(--bg)] px-3 py-2.5 text-left text-md-plus [transition:border-color_0.15s,background_0.15s] focus-visible:border-primary focus-visible:bg-blue-light [&:hover]:border-primary [&:hover]:bg-blue-light"
                            onClick={() => add(type)}
                          >
                            <Icon aria-hidden className="h-4.5 w-4.5 flex-none text-primary" />
                            {translate(de)(typeInfo[type].de, typeInfo[type].en)}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            ) : !item ? (
              <div className="display-grid h-full min-h-50 place-items-center rounded-[0.75rem] border border-dashed border-border text-muted-foreground">
                <p>{items.length ? t("Wähle links eine Frage, um sie zu bearbeiten.", "Choose a question on the left to edit it.") : t("Füge die erste Frage hinzu.", "Add the first question.")}</p>
              </div>
            ) : item.kind === "page" ? (
              <div className="display-grid max-w-180 gap-3.5">
                <p className={EYEBROW}>
                  <Rows aria-hidden className="text-primary" /> {t("Seitenumbruch", "Page break")}
                </p>
                <label>
                  {t("Titel der neuen Seite (optional)", "Title of the new page (optional)")}
                  <input disabled={!editable} value={item.title} maxLength={300} onChange={(e) => update(item.id, { title: e.target.value })} />
                </label>
                <ConditionEditor page condition={item.showIf} before={questionsBefore(item.id)} texts={texts} fields={previewFields} disabled={!editable} onChange={(c) => update(item.id, { showIf: c })} />
              </div>
            ) : item.kind === "text" ? (
              <div className="display-grid max-w-180 gap-3.5">
                <p className={EYEBROW}>
                  <Article aria-hidden className="text-primary" /> {t("Textblock", "Text block")}
                </p>
                <label>
                  {t("Überschrift", "Heading")}
                  <input disabled={!editable} value={item.title} maxLength={300} onChange={(e) => update(item.id, { title: e.target.value })} />
                </label>
                <label>
                  {t("Text", "Text")}
                  <textarea disabled={!editable} rows={5} value={item.body} maxLength={5000} onChange={(e) => update(item.id, { body: e.target.value })} />
                </label>
                <ConditionEditor condition={item.showIf} before={questionsBefore(item.id)} texts={texts} fields={previewFields} disabled={!editable} onChange={(c) => update(item.id, { showIf: c })} />
              </div>
            ) : (
              <div className="display-grid max-w-180 gap-3.5">
                <p className={EYEBROW}>
                  {(() => {
                    const Icon = typeInfo[item.type].icon;
                    return <Icon aria-hidden className="text-primary" />;
                  })()}
                  {t(`Frage ${items.filter(isQuestion).indexOf(item) + 1}`, `Question ${items.filter(isQuestion).indexOf(item) + 1}`)} · {translate(de)(typeInfo[item.type].de, typeInfo[item.type].en)}
                </p>
                <QuestionEditor
                  q={item}
                  text={texts[item.id] || { title: "" }}
                  fields={previewFields}
                  before={questionsBefore(item.id)}
                  texts={texts}
                  disabled={!editable}
                  onChange={(patch) => update(item.id, patch)}
                  onText={(patch) => setText(item.id, patch)}
                />
              </div>
            )}
          </div>
        </div>
      )}
      {tab === "preview" && (
        <div className="max-w-170">
          <p className="muted">{t("So sieht die Umfrage für Teilnehmende aus. Antworten aus der Vorschau werden nicht gespeichert.", "This is how people see the survey. Answers in the preview are not saved.")}</p>
          <SurveyRunner
            key={JSON.stringify(previewSurvey).length}
            survey={previewSurvey}
            fields={previewFields}
            texts={{ ...formTexts, title: formTexts.title || pageTitle }}
            redirect={formTexts.redirectUrl ? { url: formTexts.redirectUrl, delay: formTexts.redirectDelay } : undefined}
            preview
            onSubmit={async () => {}}
          />
        </div>
      )}
      {tab === "settings" && (
        <div className={SETTINGS}>
          <fieldset disabled={!editable}>
            <legend>{t("Titel und Abschluss", "Title and ending")}</legend>
            <label>
              {t("Titel", "Title")}
              <input value={formTexts.title} placeholder={pageTitle} maxLength={200} onChange={(e) => (setFormTexts({ ...formTexts, title: e.target.value }), setDirty(true))} />
            </label>
            <div className={cn("field-group", TEXT_LABEL)}>
              <span>{t("Einleitung", "Introduction")}</span>
              <FormTextInput
                label={t("Einleitung", "Introduction")}
                value={formTexts.description}
                maxLength={3000}
                onChange={(description) => (setFormTexts((texts) => ({ ...texts, description })), setDirty(true))}
              />
            </div>
            <label>
              {t("Beschriftung zum Absenden", "Submit button label")}
              <input value={formTexts.submitLabel} maxLength={80} onChange={(e) => (setFormTexts({ ...formTexts, submitLabel: e.target.value }), setDirty(true))} />
            </label>
            <label>
              {t("Dankeschön-Titel", "Thank-you title")}
              <input value={formTexts.successTitle} maxLength={200} onChange={(e) => (setFormTexts({ ...formTexts, successTitle: e.target.value }), setDirty(true))} />
            </label>
            <label>
              {t("Dankeschön-Text", "Thank-you text")}
              <textarea rows={2} value={formTexts.successMessage} maxLength={3000} onChange={(e) => (setFormTexts({ ...formTexts, successMessage: e.target.value }), setDirty(true))} />
            </label>
          </fieldset>
          <FormFollowUpSettings
            value={formTexts}
            members={members}
            anonymous={share.anonymous}
            disabled={!editable}
            onChange={(patch) => (setFormTexts({ ...formTexts, ...patch }), setDirty(true))}
          />
          <fieldset disabled={!editable}>
            <legend>{t("Ablauf", "Flow")}</legend>
            <label className="checkbox-label">
              <input type="checkbox" checked={survey.welcome.enabled} onChange={(e) => (setSurvey({ ...survey, welcome: { ...survey.welcome, enabled: e.target.checked } }), setDirty(true))} />
              {t("Begrüßungsseite zeigen", "Show a welcome page")}
            </label>
            {survey.welcome.enabled && (
              <>
                <input aria-label={t("Titel der Begrüßung", "Welcome title")} placeholder={formTexts.title || pageTitle} value={survey.welcome.title} maxLength={200} onChange={(e) => (setSurvey({ ...survey, welcome: { ...survey.welcome, title: e.target.value } }), setDirty(true))} />
                <textarea aria-label={t("Text der Begrüßung", "Welcome text")} rows={2} value={survey.welcome.text} maxLength={3000} onChange={(e) => (setSurvey({ ...survey, welcome: { ...survey.welcome, text: e.target.value } }), setDirty(true))} />
                <input aria-label={t("Knopf der Begrüßung", "Welcome button")} placeholder={t("Los geht's", "Start||survey")} value={survey.welcome.button} maxLength={60} onChange={(e) => (setSurvey({ ...survey, welcome: { ...survey.welcome, button: e.target.value } }), setDirty(true))} />
              </>
            )}
            <label className="checkbox-label">
              <input type="checkbox" checked={survey.progress} onChange={(e) => (setSurvey({ ...survey, progress: e.target.checked }), setDirty(true))} />
              {t("Fortschrittsbalken bei mehreren Seiten", "Progress bar for several pages")}
            </label>
            <label className="checkbox-label">
              <input type="checkbox" checked={survey.onePerPerson} onChange={(e) => (setSurvey({ ...survey, onePerPerson: e.target.checked }), setDirty(true))} />
              {t("Nur eine Antwort pro Person", "One answer per person")}
            </label>
            <label>
              {t("Schließt am (optional)", "Closes on (optional)")}
              <input
                type="datetime-local"
                value={survey.closesAt ? toLocal(survey.closesAt) : ""}
                onChange={(e) => (setSurvey({ ...survey, closesAt: e.target.value ? new Date(e.target.value).toISOString() : undefined }), setDirty(true))}
              />
            </label>
            <label>
              {t("Höchstens so viele Antworten (optional)", "At most this many answers (optional)")}
              <input type="number" min={1} value={survey.limit ?? ""} onChange={(e) => (setSurvey({ ...survey, limit: e.target.value ? Math.max(1, Math.round(Number(e.target.value))) : undefined }), setDirty(true))} />
            </label>
            <div role="radiogroup" aria-label={t("Farbe", "Colour")} className="flex gap-2">
              {(["blue", "violet", "green", "orange", "rose", "slate"] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  role="radio"
                  aria-checked={survey.accent === a}
                  aria-label={a}
                  className={cn("h-7.5 w-7.5 rounded-[50%] border-2 border-background [background:var(--survey)] p-0", survey.accent === a ? "shadow-swatch-on" : "shadow-swatch", SURVEY_ACCENTS[a])}
                  onClick={() => (setSurvey({ ...survey, accent: a }), setDirty(true))} />
              ))}
            </div>
          </fieldset>
        </div>
      )}
      {tab === "share" && (
        <div className="display-grid gap-3 [&_label.checkbox-label]:flex">
          {dirty && problem && <p className="callout-inline">{t(`Noch nicht gespeichert – ${problem}`, `Not saved yet – ${problem}`)}</p>}
          <label className="checkbox-label">
            <input type="checkbox" disabled={!editable} checked={share.enabled} onChange={(e) => void toggle("enabled", e.target.checked)} />
            {t("Umfrage ist geöffnet (Link aktiv)", "Survey is open (link active)")}
          </label>
          <label className="checkbox-label">
            <input type="checkbox" disabled={!editable} checked={share.public} onChange={(e) => void toggle("public", e.target.checked)} />
            {t("Öffentlich: jede Person mit dem Link kann teilnehmen", "Public: anyone with the link can take part")}
          </label>
          {editable && !(share.enabled && share.public) && <PublicSharingNote status={sharing} />}
          <label className="checkbox-label">
            <input type="checkbox" disabled={!editable} checked={share.anonymous} onChange={(e) => void toggle("anonymous", e.target.checked)} />
            {t("Anonym: ohne Anmeldung und ohne Namen", "Anonymous: without signing in and without names")}
          </label>
          {share.enabled && link ? (
            <div className="copy-field">
              <input readOnly value={link} aria-label={t("Link zur Umfrage", "Survey link")} onFocus={(e) => e.currentTarget.select()} />
              <button
                type="button"
                className="button compact"
                onClick={async () => {
                  await navigator.clipboard.writeText(link).catch(() => {});
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                <Copy /> {copied ? t("Kopiert", "Copied") : t("Kopieren", "Copy")}
              </button>
              <a className="button compact" href={link} target="_blank" rel="noreferrer">
                {t("Öffnen", "Open")}
              </a>
            </div>
          ) : (
            <p className="muted">{t("Öffne die Umfrage, um den Link zu bekommen.", "Open the survey to get the link.")}</p>
          )}
          <p className="muted small">
            {t(
              "Jede Antwort wird ein Eintrag in dieser Datenbank – filtern, sortieren, auswerten, als CSV exportieren und mit Automationen weiterverarbeiten wie jeden anderen Eintrag.",
              "Every answer becomes a record in this database – filter, sort, analyse, export as CSV and process it with automations like any other record.",
            )}
          </p>
        </div>
      )}
      {tab === "results" && <SurveyResults survey={previewSurvey} fields={fields} rows={rows} />}
    </div>
  );
}
// The question types in the picker, grouped like people look for them.
const typeGroups: { de: string; en: string; types: SurveyType[] }[] = [
  { de: "Auswahl", en: "Choice", types: ["single", "multiple", "dropdown", "yesno", "ranking"] },
  { de: "Bewertung", en: "Rating", types: ["rating", "nps", "scale", "slider", "matrix"] },
  { de: "Text und Angaben", en: "Text and details", types: ["short", "long", "number", "email", "phone", "url", "date", "time", "file"] },
];

// The quiet save indicator: a dot and one short word. While typing it does
// not change its text; only a failed save or a draft that cannot be saved
// asks for attention.
function SaveStatus({ state, problem, onRetry }: { state: "saved" | "pending" | "saving" | "paused" | "failed"; problem: string; onRetry: () => void }) {
  const t = useT();
  const calm = state === "saved" || state === "pending" || state === "saving";
  return (
    <div
      className={cn(
        "survey-save-status mb-1 flex max-w-[min(26.25rem,100%)] min-w-0 items-center gap-2 text-sm-plus text-muted-foreground",
        state === "saved" && "is-saved",
        state === "pending" && "is-pending",
        state === "saving" && "is-saving",
        state === "paused" && "is-paused text-secondary-text",
        state === "failed" && "is-failed text-foreground",
      )}
      title={state === "paused" ? problem : calm ? t("Änderungen werden automatisch gespeichert", "Changes are saved automatically") : undefined}>
      <span
        className={cn(
          "h-1.75 w-1.75 flex-none rounded-[50%] bg-muted-foreground opacity-55 [transition:background_0.2s,opacity_0.2s,box-shadow_0.2s]",
          state === "pending" && "bg-transparent shadow-inset-muted",
          state === "saving" && "animate-save-pulse bg-primary opacity-100 motion-reduce:animate-none",
          (state === "paused" || state === "failed") && "bg-signal opacity-100",
        )}
        aria-hidden
      />
      <span role="status" className="truncate">{calm ? t("Automatisch gespeichert", "Saved automatically") : state === "paused" ? t(`Entwurf – ${problem}`, `Draft – ${problem}`) : t("Nicht gespeichert", "Not saved")}</span>
      {state === "failed" && (
        <button type="button" className="text-button text-sm-plus" onClick={onRetry}>
          {t("Erneut versuchen", "Try again")}
        </button>
      )}
    </div>
  );
}

const toLocal = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function QuestionEditor({
  q,
  text,
  fields,
  before,
  texts,
  disabled,
  onChange,
  onText,
}: {
  q: SurveyQuestion;
  text: { title: string; options?: string[] };
  fields: Field[];
  before: SurveyQuestion[];
  texts: Texts;
  disabled: boolean;
  onChange: (patch: Partial<SurveyQuestion>) => void;
  onText: (patch: Partial<{ title: string; options: string[] }>) => void;
}) {
  const t = useT();
  const de = useLocale();
  const options = text.options || [];
  const num = (v: string) => (v === "" ? undefined : Number(v));
  return (
    <div className="display-grid gap-3 [&_label.question-title]:gap-0 [&_label.question-title]:text-[0rem]">
      <label className="question-title">
        {t("Frage", "Question")}
        <textarea
          className="min-h-0 resize-none rounded-none border-0 border-b border-current border-b-border [border-style:none_none_solid] bg-transparent bg-position-[0_0] px-0 pt-1 pb-2 font-display text-[1.625rem] leading-[1.2] shadow-off field-sizing-content focus:border-b-primary focus:[outline:none]"
          rows={1}
          aria-label={t("Frage", "Question")}
          placeholder={t("Wie lautet die Frage?", "What is the question?")}
          value={text.title}
          disabled={disabled}
          maxLength={300}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          onChange={(e) => onText({ title: e.target.value.replace(/\s*\n\s*/g, " ") })}
        />
      </label>
      <div className={cn("field-group", TEXT_LABEL)}>
        <span>{t("Hinweis (optional)", "Hint (optional)")}</span>
        <FormTextInput
          key={q.id}
          label={t("Hinweis (optional)", "Hint (optional)")}
          placeholder={t("Erklärt die Frage, falls nötig", "Explains the question if needed")}
          value={q.description}
          disabled={disabled}
          maxLength={1000}
          onChange={(description) => onChange({ description })}
        />
      </div>
      <div className={ROW}>
        <label>
          {t("Fragetyp", "Question type")}
          <Select
            value={q.type}
            disabled={disabled}
            onChange={(e) => {
              const type = e.target.value as SurveyType;
              const fresh = newQuestion(type, de);
              // A new answer type is stored in a new property when saved.
              onChange({ ...fresh.question, id: q.id, field: q.field.startsWith("new:") || storageCompatible(q.type, type) ? q.field : `new:${q.id}-${type}`, title: q.title, description: q.description, required: q.required, showIf: q.showIf });
              if (fresh.options && !(choiceTypes.has(q.type) && choiceTypes.has(type))) onText({ options: fresh.options });
            }}
          >
            {(Object.keys(typeInfo) as SurveyType[]).map((type) => (
              <option key={type} value={type}>
                {translate(de)(typeInfo[type].de, typeInfo[type].en)}
              </option>
            ))}
          </Select>
        </label>
        <label className="checkbox-label">
          <input type="checkbox" disabled={disabled} checked={q.required} onChange={(e) => onChange({ required: e.target.checked })} />
          {t("Pflichtfrage", "Required")}
        </label>
      </div>
      {["single", "dropdown", "multiple", "ranking"].includes(q.type) && (
        <fieldset className={BOX}>
          <legend className={BOX_LEGEND}>{t("Antworten", "Answers")}</legend>
          {options.map((o, i) => (
            <div key={i} className={OPTION}>
              <input
                aria-label={t(`Antwort ${i + 1}`, `Answer ${i + 1}`)}
                value={o}
                disabled={disabled}
                maxLength={100}
                onChange={(e) => onText({ options: options.map((x, j) => (j === i ? e.target.value : x)) })}
                onPaste={(e) => {
                  // Several lines pasted: one answer each.
                  const lines = e.clipboardData.getData("text").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
                  if (lines.length < 2) return;
                  e.preventDefault();
                  onText({ options: [...options.slice(0, i), ...lines, ...options.slice(i + 1)].slice(0, 60) });
                }}
              />
              <button type="button" className="icon-button" aria-label={t(`Antwort ${i + 1} entfernen`, `Remove answer ${i + 1}`)} disabled={disabled || options.length <= 1} onClick={() => onText({ options: options.filter((_, j) => j !== i) })}>
                <Trash />
              </button>
            </div>
          ))}
          <button type="button" className="text-button" disabled={disabled || options.length >= 60} onClick={() => onText({ options: [...options, t(`Option ${options.length + 1}`, `Option ${options.length + 1}`)] })}>
            <Plus /> {t("Antwort hinzufügen", "Add answer")}
          </button>
          <small className="muted">{t("Tipp: mehrere Zeilen einfügen legt mehrere Antworten an.", "Tip: pasting several lines adds several answers.")}</small>
          <div className={ROW}>
            {q.type !== "ranking" && (
              <label className="checkbox-label">
                <input type="checkbox" disabled={disabled} checked={q.other} onChange={(e) => onChange({ other: e.target.checked })} />
                {t("„Andere“ mit Textfeld", "“Other” with a text field")}
              </label>
            )}
            <label className="checkbox-label">
              <input type="checkbox" disabled={disabled} checked={q.randomize} onChange={(e) => onChange({ randomize: e.target.checked })} />
              {t("Reihenfolge zufällig", "Random order")}
            </label>
          </div>
          {q.type === "multiple" && (
            <div className={ROW}>
              <label>
                {t("Mindestens", "At least")}
                <input type="number" min={0} disabled={disabled} value={q.minChoices ?? ""} onChange={(e) => onChange({ minChoices: num(e.target.value) })} />
              </label>
              <label>
                {t("Höchstens", "At most")}
                <input type="number" min={1} disabled={disabled} value={q.maxChoices ?? ""} onChange={(e) => onChange({ maxChoices: num(e.target.value) })} />
              </label>
            </div>
          )}
        </fieldset>
      )}
      {q.type === "yesno" && (
        <div className={ROW}>
          {options.map((o, i) => (
            <label key={i}>
              {i === 0 ? t("Ja-Antwort", "Yes answer") : t("Nein-Antwort", "No answer")}
              <input value={o} disabled={disabled} maxLength={100} onChange={(e) => onText({ options: options.map((x, j) => (j === i ? e.target.value : x)) })} />
            </label>
          ))}
        </div>
      )}
      {q.type === "rating" && (
        <label>
          {t("Anzahl Sterne", "Number of stars")}
          <Select value={String(q.max ?? 5)} disabled={disabled} onChange={(e) => onChange({ max: Number(e.target.value) })}>
            {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </label>
      )}
      {(q.type === "scale" || q.type === "slider" || q.type === "number") && (
        <div className={ROW}>
          <label>
            {t("Von", "From")}
            <input type="number" disabled={disabled} value={q.min ?? ""} onChange={(e) => onChange({ min: num(e.target.value) })} />
          </label>
          <label>
            {t("Bis", "To")}
            <input type="number" disabled={disabled} value={q.max ?? ""} onChange={(e) => onChange({ max: num(e.target.value) })} />
          </label>
          {q.type === "slider" && (
            <label>
              {t("Schritt", "Step")}
              <input type="number" min={0.01} disabled={disabled} value={q.step ?? ""} onChange={(e) => onChange({ step: num(e.target.value) })} />
            </label>
          )}
        </div>
      )}
      {q.type === "scale" && (q.min ?? 1) >= (q.max ?? 5) && <p className="error">{t("„Bis“ muss größer sein als „Von“.", "“To” must be larger than “From”.")}</p>}
      {["scale", "slider", "nps"].includes(q.type) && (
        <div className={ROW}>
          <label>
            {t("Beschriftung links", "Left label")}
            <input value={q.minLabel} disabled={disabled} maxLength={80} onChange={(e) => onChange({ minLabel: e.target.value })} />
          </label>
          <label>
            {t("Beschriftung rechts", "Right label")}
            <input value={q.maxLabel} disabled={disabled} maxLength={80} onChange={(e) => onChange({ maxLabel: e.target.value })} />
          </label>
        </div>
      )}
      {["short", "long", "email", "phone", "url", "number"].includes(q.type) && (
        <label>
          {t("Platzhalter (optional)", "Placeholder (optional)")}
          <input value={q.placeholder} disabled={disabled} maxLength={200} onChange={(e) => onChange({ placeholder: e.target.value })} />
        </label>
      )}
      {q.type === "matrix" && (
        <div className="display-grid grid-cols-[repeat(auto-fit,minmax(13.75rem,1fr))] gap-2.5">
          <fieldset className={BOX}>
            <legend className={BOX_LEGEND}>{t("Zeilen (Aussagen)", "Rows (statements)")}</legend>
            {q.rows.map((r, i) => (
              <div key={r.field} className={OPTION}>
                <input aria-label={t(`Zeile ${i + 1}`, `Row ${i + 1}`)} value={r.label} disabled={disabled} maxLength={300} onChange={(e) => onChange({ rows: q.rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                <button type="button" className="icon-button" aria-label={t(`Zeile ${i + 1} entfernen`, `Remove row ${i + 1}`)} disabled={disabled || q.rows.length <= 1} onClick={() => onChange({ rows: q.rows.filter((_, j) => j !== i) })}>
                  <Trash />
                </button>
              </div>
            ))}
            <button type="button" className="text-button" disabled={disabled || q.rows.length >= 30} onClick={() => onChange({ rows: [...q.rows, { field: `new:${q.id}-${Math.random().toString(36).slice(2, 7)}`, label: t(`Aussage ${q.rows.length + 1}`, `Statement ${q.rows.length + 1}`) }] })}>
              <Plus /> {t("Zeile", "Row")}
            </button>
          </fieldset>
          <fieldset className={BOX}>
            <legend className={BOX_LEGEND}>{t("Spalten (Antworten)", "Columns (answers)")}</legend>
            {q.columns.map((c, i) => (
              <div key={i} className={OPTION}>
                <input aria-label={t(`Spalte ${i + 1}`, `Column ${i + 1}`)} value={c} disabled={disabled} maxLength={100} onChange={(e) => onChange({ columns: q.columns.map((x, j) => (j === i ? e.target.value : x)) })} />
                <button type="button" className="icon-button" aria-label={t(`Spalte ${i + 1} entfernen`, `Remove column ${i + 1}`)} disabled={disabled || q.columns.length <= 2} onClick={() => onChange({ columns: q.columns.filter((_, j) => j !== i) })}>
                  <Trash />
                </button>
              </div>
            ))}
            <button type="button" className="text-button" disabled={disabled || q.columns.length >= 12} onClick={() => onChange({ columns: [...q.columns, t(`Antwort ${q.columns.length + 1}`, `Answer ${q.columns.length + 1}`)] })}>
              <Plus /> {t("Spalte", "Column")}
            </button>
          </fieldset>
        </div>
      )}
      <ConditionEditor condition={q.showIf} before={before} texts={texts} fields={fields} disabled={disabled} onChange={(c) => onChange({ showIf: c })} />
    </div>
  );
}

// "Only show if <earlier question> <is / is not / …> <answer>".
function ConditionEditor({
  condition,
  before,
  texts,
  fields,
  disabled,
  onChange,
  page = false,
}: {
  condition?: Condition;
  before: SurveyQuestion[];
  texts: Texts;
  fields: Field[];
  disabled: boolean;
  onChange: (c: Condition | undefined) => void;
  page?: boolean;
}) {
  const t = useT();
  const kind = (q: SurveyQuestion): ConditionTarget["kind"] =>
    ["multiple", "ranking"].includes(q.type) ? "multi" : ["single", "dropdown", "yesno", "matrix"].includes(q.type) ? "choice" : ["rating", "nps", "scale", "slider", "number"].includes(q.type) ? "number" : "text";
  const targets: ConditionTarget[] = before.flatMap((q) =>
    q.type === "matrix"
      ? q.rows.map((r) => ({ field: r.field, label: `${texts[q.id]?.title} – ${r.label}`, options: q.columns, kind: "choice" as const }))
      : q.type === "file"
        ? []
        : [{ field: q.field, label: texts[q.id]?.title || "", options: ["single", "dropdown", "yesno", "multiple", "ranking"].includes(q.type) ? texts[q.id]?.options || [] : [], kind: kind(q) }],
  );
  void fields;
  return <FormConditionEditor condition={condition} targets={targets} disabled={disabled} label={page ? t("Seite nur zeigen, wenn …", "Only show this page if …") : undefined} onChange={onChange} />;
}

// Changing between these keeps the same property (same stored type).
function storageCompatible(a: SurveyType, b: SurveyType) {
  const group = (x: SurveyType) =>
    ["short", "long", "time"].includes(x) ? "text" : ["single", "dropdown", "yesno"].includes(x) ? "select" : ["multiple", "ranking"].includes(x) ? "multi" : ["rating", "nps", "scale", "slider", "number"].includes(x) ? "number" : x;
  return group(a) === group(b);
}
