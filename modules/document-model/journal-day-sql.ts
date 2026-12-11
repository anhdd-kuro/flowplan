// The journal day of a page in SQL, cut verbatim out of modules/search/search-index.ts (which
// re-exports it) so that the AI's journal questions (modules/ai/ask.ts) read it without
// loading the search index. `p` is the pages table in the query.
export const JOURNAL_DAY_SQL = "COALESCE(p.journal_date,(SELECT d.journal_date FROM pages d WHERE d.id=p.parent_id))";
