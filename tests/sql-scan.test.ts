// Reading SQL text without parsing it (modules/platform/sql-scan.ts): what
// is a string, a quoted name or a comment, at the same offsets, and the
// items of a parenthesised list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { code, next, tuple } from "../modules/platform/sql-scan";

test("code(): strings and quoted names keep their quotes, their content is blanked", () => {
  assert.equal(code(`a 'x,y' "b)c" d`), `a '___' "___" d`);
  assert.equal(code(`'it''s' x`), `'_____' x`);
  // Unterminated: to the end.
  assert.equal(code(`a 'xy`), `a '__`);
});

test("code(): an E-string ends at an unescaped quote", () => {
  assert.equal(code(`E'a\\'b)' x`), `E'_____' x`);
  assert.equal(code(`e'a\\\\' x`), `e'___' x`);
  assert.equal(code(`E'a''b' x`), `E'____' x`);
  // A name ending in e is not an E-string.
  assert.equal(code(`same'a\\' x`), `same'__' x`);
});

test("code(): dollar-quoted strings, with and without a tag", () => {
  assert.equal(code(`a $$x)'y$$ b`), `a $$____$$ b`);
  assert.equal(code(`$fn$ $$ ) $fn$ b`), `$fn$______$fn$ b`);
  // $1 is a parameter, a$b$ a name with dollars.
  assert.equal(code(`$1, a$b$ c`), `$1, a$b$ c`);
});

test("code(): comments become spaces, block comments nest", () => {
  assert.equal(code(`a -- it's )\nb`), `a ${" ".repeat(9)}\nb`);
  assert.equal(code(`a /* x /* y */ ) */ b`), `a ${" ".repeat(17)} b`);
  assert.equal(code(`a /* open`), `a ${" ".repeat(7)}`);
});

test("next(): the next character that is SQL, past spaces and comments", () => {
  const sql = `( 1 ) -- c\n /* d */ , (2)`;
  assert.equal(sql[next(sql, 5)], ",");
  assert.equal(next("a  ", 1), 3);
});

test("tuple(): items split at top-level commas, outside strings, names and comments", () => {
  const list = `(a, f(b, c), 'x,)', "y,)") tail`;
  assert.deepEqual(tuple(list, 0), { items: ["a", "f(b, c)", "'x,)'", `"y,)"`], end: list.indexOf(" tail") - 1 });
  assert.deepEqual(tuple(`($1, $$a)b$$, E'\\'),' , $t$)$t$)`, 0).items, ["$1", "$$a)b$$", "E'\\'),'", "$t$)$t$"]);
  // A comment at the edge of an item is not part of it; one inside is.
  assert.deepEqual(tuple(`(/* ) */ $1, -- ,)\n $2, f(/*,*/x))`, 0).items, ["$1", "$2", "f(/*,*/x)"]);
  assert.throws(() => tuple(`x`, 0), /Expected "\("/);
  assert.throws(() => tuple(`(a, 'b)`, 0), /Unbalanced/);
});
