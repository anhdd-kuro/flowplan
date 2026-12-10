// Shared by the paste (modules/documents/chat-paste.ts) and the LaTeX
// conversion (modules/math/latex-convert.ts).

// The longest formula: KaTeX renders no more (modules/ui/math-render.ts), the
// formula field takes no more, and no dollar formula is longer
// (modules/math/math-dollars.ts).
export const MAX_MATH_LENGTH = 10000;

// Formulas written as text: \[ … \] and $$ … $$ (display), \( … \) (inline).
export const LATEX_PATTERN = /\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)/g;
export const hasLatexText = (text: string) => new RegExp(LATEX_PATTERN.source).test(text);
// The formula of a match of LATEX_PATTERN.
export const latexExpression = (match: RegExpMatchArray) => (match[1] ?? match[2] ?? match[3]).trim();
// The display formulas a text is made of, or null when it holds anything
// else (text, an inline formula): such a paragraph becomes formula blocks.
export function displayFormulasOnly(text: string): string[] | null {
  const matches = [...text.matchAll(LATEX_PATTERN)];
  if (!matches.length || matches.some((m) => m[3] !== undefined) || text.replace(LATEX_PATTERN, "").trim()) return null;
  return matches.map(latexExpression);
}
