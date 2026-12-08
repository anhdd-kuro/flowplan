// Reading SQL text without parsing it: where strings, quoted names and
// comments are, and the items of a parenthesised list. For the SQLite
// bridge of the query builder (orm.ts) and the notification hook (db.ts).

// The SQL with what is not SQL blanked out, at the same offsets: the
// content of strings and quoted names becomes "_" (the quotes stay), a
// `--` or `/* */` comment becomes spaces. Scanners read this, cut the
// original.
export function code(sql: string): string {
  let out = "";
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (c === "'" || c === '"') {
      const end = closing(sql, i, c);
      out += c + "_".repeat(Math.max(0, end - i - 1)) + (end < sql.length ? c : "");
      i = end;
    } else if ((c === "-" && sql[i + 1] === "-") || (c === "/" && sql[i + 1] === "*")) {
      const close = c === "-" ? sql.indexOf("\n", i) : sql.indexOf("*/", i + 2);
      const end = close < 0 ? sql.length : c === "-" ? close : close + 2;
      out += " ".repeat(end - i);
      i = end - 1;
    } else out += c;
  }
  return out;
}

// The comma-separated items of the parenthesised list at `start`, and
// where it ends (the index of its closing parenthesis).
export function tuple(sql: string, start: number): { items: string[]; end: number } {
  if (sql[start] !== "(") throw new Error(`Expected "(" at ${start}: ${sql.slice(0, 200)}`);
  const items: string[] = [];
  let depth = 0;
  let from = start + 1;
  for (let i = start; i < sql.length; i++) {
    const c = sql[i];
    if (c === "'" || c === '"') i = closing(sql, i, c);
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) {
      items.push(sql.slice(from, i).trim());
      return { items, end: i };
    } else if (c === "," && depth === 1) {
      items.push(sql.slice(from, i).trim());
      from = i + 1;
    }
  }
  throw new Error(`Unbalanced parentheses: ${sql.slice(0, 200)}`);
}

export function closing(sql: string, start: number, quote: string) {
  for (let i = start + 1; i < sql.length; i++) {
    if (sql[i] !== quote) continue;
    if (sql[i + 1] === quote) {
      i++;
      continue;
    }
    return i;
  }
  return sql.length;
}
