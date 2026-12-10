// A result of a calculation (modules/math/math-solve.ts) as the text menu and
// the formula editor show it, without the "= " or "⇒ " it is inserted with
// ("= 11/12" → "11/12", "⇒ x = 4" → "x = 4"); "Ergebnis kopieren" copies
// this – the Unicode a person sees (², √, −), which pastes as plain text
// into any other app, not the LaTeX form. Without mathjs: it loads only when
// a calculation is asked for.
export function mathActionResult(action: { text: string }) {
  return action.text.replace(/^[=⇒]\s*/, "");
}
