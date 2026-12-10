"use client";
// The parts of a flashcard in the focus mode (modules/study/ui/focus.tsx):
// a side (text as React text, documents through ReadOnlyDocument), cloze
// text with the card's gaps hidden or marked, the field of a typed answer
// with its comparison and the options of a multiple choice card (the
// picture of an image occlusion card: ./occlusion-image.tsx).
// Nothing from a cell is ever rendered as HTML; documents come sanitized
// from the server (modules/study/study.ts), their gaps already rewritten.
import { Fragment, useMemo } from "react";
import { Check, X as Cross } from "@phosphor-icons/react";
import { useT } from "@/modules/i18n/ui/i18n";
import { InlineText } from "@/modules/ui/ui/inline-text";
import { ReadOnlyDocument } from "@/modules/documents/ui/read-only-document";
import { parseClozeText } from "@/modules/study/study-cloze";
import { seededRank } from "@/modules/study/study-queue";
import type { DiffPart, TypedResult } from "@/modules/study/study-compare";

export type StudySide = { text: string; formatted?: boolean; cloze?: { n: number; reveal: boolean } } | { html: string };

// Tailwind (unit U4+): class names kept as hooks of tests and scenes:
// study-text (sized by the side it sits in, ./focus-core.tsx,
// ./public-study.tsx), cloze-gap and cloze-answer (rules shared with the
// cards' HTML from the server, modules/study/study-cloze.ts), study-diff,
// study-typed-result, study-typed-expected, study-choice with right/wrong,
// study-choice-mark.
const VERDICT_COLOR = { right: "text-study-good", almost: "text-study-hard", wrong: "text-study-again" } as const;
const VERDICT_LINE = "mt-1.5 mx-0 mb-0";
const MARK = "study-choice-mark ml-auto inline-flex items-center gap-1 text-md font-semibold whitespace-nowrap";

const plainOrInline = (text: string, formatted?: boolean) => (formatted ? <InlineText value={text} /> : text);

// Cloze text: card N's gaps as "[…]" (or "[hint]") before revealing, their
// answers marked after; other gaps as their plain answer.
function ClozeText({ text, formatted, n, reveal }: { text: string; formatted?: boolean; n: number; reveal: boolean }) {
  const t = useT();
  const segments = useMemo(() => parseClozeText(text), [text]);
  return (
    <>
      {segments.map((s, i) =>
        s.type === "text" ? (
          <Fragment key={i}>{plainOrInline(s.text, formatted)}</Fragment>
        ) : s.n !== n ? (
          <Fragment key={i}>{plainOrInline(s.answer, formatted)}</Fragment>
        ) : reveal ? (
          <mark key={i} className="cloze-answer">
            {plainOrInline(s.answer, formatted)}
          </mark>
        ) : (
          // A span's aria-label is not read (#773): the brackets are for the
          // eyes, a screen reader hears "Gap: hint".
          <span key={i} className="cloze-gap">
            <span aria-hidden="true">[{s.hint || "…"}]</span>
            <span className="sr-only">{s.hint ? t(`Lücke: ${s.hint}`, `Gap: ${s.hint}`) : t("Lücke", "Gap")}</span>
          </span>
        ),
      )}
    </>
  );
}

// Handwriting comes drawn from the server (modules/study/study.ts withCardInk); a
// block without its picture is fetched through its record (`rowId`).
export function Side({ side, pageId, rowId, shareToken }: { side: StudySide; pageId: string; rowId?: string; shareToken?: string }) {
  if ("html" in side) return <ReadOnlyDocument html={side.html} pageId={pageId} rowId={rowId} shareToken={shareToken} className="text-left [&_img]:max-w-full [&_img]:h-auto" />;
  return (
    <p className="study-text m-0 whitespace-pre-wrap">
      {side.cloze ? <ClozeText text={side.text} formatted={side.formatted} n={side.cloze.n} reveal={side.cloze.reveal} /> : plainOrInline(side.text, side.formatted)}
    </p>
  );
}

// The typed text against the expected answer: removed (typed, not
// expected) and added (expected, not typed) characters.
export function AnswerDiff({ parts }: { parts: DiffPart[] }) {
  return (
    <span className="study-diff [font-family:var(--font-mono)] text-[1.0625rem] wrap-anywhere">
      {parts.map((p, i) =>
        p.type === "same" ? (
          <span key={i}>{p.text}</span>
        ) : p.type === "removed" ? (
          <del key={i} className="text-study-again line-through decoration-2 [background:color-mix(in_srgb,var(--study-again)_12%,transparent)]">
            {p.text}
          </del>
        ) : (
          <ins key={i} className="text-study-good underline decoration-2 [background:color-mix(in_srgb,var(--study-good)_12%,transparent)]">
            {p.text}
          </ins>
        ),
      )}
    </span>
  );
}

export function TypedVerdict({ result, typed }: { result: TypedResult; typed: string }) {
  const t = useT();
  const text =
    result.verdict === "right"
      ? t("Richtig", "Correct")
      : result.verdict === "almost"
        ? result.distance === 1
          ? t("Fast richtig: 1 Zeichen anders", "Almost: 1 character different")
          : t(`Fast richtig: ${result.distance} Zeichen anders`, `Almost: ${result.distance} characters different`)
        : typed.trim()
          ? t("Nicht ganz", "Not quite")
          : t("Keine Antwort eingetippt", "No answer typed");
  return (
    <div className={`study-typed-result ${result.verdict} text-center`} role="status">
      <strong className={`inline-flex gap-1.5 items-center ${VERDICT_COLOR[result.verdict]}`}>
        {result.verdict === "right" ? <Check aria-hidden /> : result.verdict === "wrong" ? <Cross aria-hidden /> : null} {text}
      </strong>
      {result.verdict !== "right" && typed.trim() && (
        <p className={VERDICT_LINE}>
          <span className="sr-only">{t("Dein Vergleich: ", "Your comparison: ")}</span>
          <AnswerDiff parts={result.parts} />
        </p>
      )}
      {result.verdict !== "right" && (
        <p className={`study-typed-expected text-secondary-text ${VERDICT_LINE}`}>
          {t("Erwartet: ", "Expected: ")}
          <strong className={`inline-flex gap-1.5 items-center ${VERDICT_COLOR[result.verdict]}`}>{result.expected}</strong>
        </p>
      )}
    </div>
  );
}

// The order of the options for one review: shuffled with the review's id
// as seed, so it stays the same while the card is shown.
export function choiceOrder(options: string[], seed: string) {
  return options.map((_, i) => i).sort((a, b) => seededRank(seed, `${a}:${options[a]}`) - seededRank(seed, `${b}:${options[b]}`));
}
export const CHOICE_KEYS = ["A", "B", "C", "D", "E"];

export function ChoiceOptions({
  options,
  order,
  correct,
  picked,
  onPick,
}: {
  options: string[];
  order: number[];
  correct: number;
  picked: number | null;
  onPick: (index: number) => void;
}) {
  const t = useT();
  const answered = picked !== null;
  return (
    <div className="study-choices display-grid gap-2 w-[min(32.5rem,100%)] mx-auto my-0" role="group" aria-label={t("Antwortmöglichkeiten", "Answer options")}>
      {order.map((index, position) => {
        const state = !answered
          ? ""
          : index === correct
            ? " right border-study-good [background:color-mix(in_srgb,var(--study-good)_12%,transparent)]"
            : index === picked
              ? " wrong border-study-again [background:color-mix(in_srgb,var(--study-again)_12%,transparent)]"
              : "";
        return (
          <button
            key={index}
            type="button"
            className={`study-choice justify-start gap-2.5 py-2.5 px-3 text-left text-lg min-h-11 [&_kbd]:opacity-70 disabled:opacity-100 disabled:cursor-default button${state}`}
            disabled={answered}
            aria-keyshortcuts={CHOICE_KEYS[position]}
            onClick={(e) => {
              e.stopPropagation();
              onPick(index);
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <kbd>{CHOICE_KEYS[position]}</kbd>
            <span>{options[index]}</span>
            {/* Right and wrong not by colour alone: a mark and its word. */}
            {answered && index === correct && (
              <span className={`${MARK} text-study-good`}>
                <Check aria-hidden weight="bold" /> {t("richtig", "correct")}
              </span>
            )}
            {answered && index === picked && index !== correct && (
              <span className={`${MARK} text-study-again`}>
                <Cross aria-hidden weight="bold" /> {t("deine Wahl, falsch", "your choice, wrong")}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
