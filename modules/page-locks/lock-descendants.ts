// The root and all descendants, including archived and trashed pages. UNION stops cycles.
export const JOURNAL_TREE = `WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT p.id FROM pages p JOIN tree t ON p.parent_id=t.id)`;
