// Shared by the paste (modules/documents/chat-paste.ts) and the LaTeX
// conversion (modules/math/latex-convert.ts).

// Formulas written as text: \[ … \] and $$ … $$ (display), \( … \) (inline).
export const LATEX_PATTERN = /\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)/g;
export const hasLatexText = (text: string) => /\\\[[\s\S]+?\\\]|\$\$[\s\S]+?\$\$|\\\([\s\S]+?\\\)/.test(text);
