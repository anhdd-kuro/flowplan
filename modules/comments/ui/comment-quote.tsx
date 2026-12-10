"use client";
import { Fragment } from "react";
import { useT } from "@/modules/i18n/ui/i18n";

// The quoted passage of a text comment (modules/document-model/comment-positions.ts
// commentQuote): line breaks stay line breaks (white-space in the CSS),
// embedded media, formulas, mentions … (U+FFFC) show as a placeholder.
// Quotes stored before hard breaks became line breaks show one there too.
export function CommentQuote({ quote }: { quote: string }) {
  const t = useT();
  return (
    <>
      {quote.split("￼").map((part, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <span className="mx-0.5 my-0 inline-block rounded-[0.25rem] bg-hover px-1.5 py-0 text-[0.85em] whitespace-nowrap text-secondary-text italic">
              {t("Medienblock", "media block")}
            </span>
          )}
          {part}
        </Fragment>
      ))}
    </>
  );
}
