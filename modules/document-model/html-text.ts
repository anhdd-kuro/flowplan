// The plain text of HTML for the search index and the readers that match it:
// tags dropped, entities decoded, a flashcard cloze as the words it stands
// for. Cut verbatim out of modules/search/search-index.ts, which re-exports
// htmlText, so the AI's inbox sorting reads an item's text without loading the
// indexer.
import { clozeFilled } from "./study-cloze";

// Marks inside a word ("<strong>Pro</strong>jektmappe", "H<sub>2</sub>O")
// leave it whole; every other tag separates words.
const INLINE_TAG = /<\/?(?:a|b|i|u|s|em|strong|span|mark|sub|sup|code)(?:\s[^>]*)?>/gi;
// Clozes of flashcards in Anki's syntax ("{{c1::Zelle::Hinweis}}") count as the
// words they stand for ("Zelle", modules/study/study-cloze.ts); the editor's mark is a
// span and its text a word already.
export function htmlText(html: string) {
  return clozeFilled(markupText(html));
}
function markupText(html: string) {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(INLINE_TAG, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
