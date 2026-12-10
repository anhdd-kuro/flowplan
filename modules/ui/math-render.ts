import katex from "katex";
import { MAX_MATH_LENGTH } from "@/modules/shared/latex-pattern";
import { localeTag, translate, type Locale } from "@/modules/i18n/i18n";
const options = {
  trust: false,
  maxExpand: 1000,
  maxSize: 20,
  strict: "ignore" as const,
};
// Why a formula cannot be saved, in the editor's language; KaTeX's own parse
// errors stay in English.
export function mathError(expression: string, inline: boolean, locale: Locale): string | null {
  const t = translate(locale);
  if (!expression.trim()) return t("Bitte eine Formel eingeben.", "Please enter a formula.");
  if (expression.length > MAX_MATH_LENGTH) {
    const cap = MAX_MATH_LENGTH.toLocaleString(localeTag(locale));
    return t(`Die Formel darf höchstens ${cap} Zeichen enthalten.`, `The formula can be at most ${cap} characters long.`);
  }
  try {
    katex.renderToString(expression, {
      ...options,
      displayMode: !inline,
      throwOnError: true,
    });
    return null;
  } catch (error) {
    return error instanceof Error
      ? error.message.replace(/^KaTeX parse error: /, "")
      : t("Ungültige Formel.", "Invalid formula.");
  }
}
export function renderMath(expression: string, inline: boolean): string {
  if (expression.length > MAX_MATH_LENGTH)
    return '<span class="katex-error">Formel zu lang</span>';
  return katex.renderToString(expression, {
    ...options,
    displayMode: !inline,
    throwOnError: false,
  });
}
