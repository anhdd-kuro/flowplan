import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerCatalog, translateCatalog } from "../modules/i18n/i18n-catalogs";

const catalog = (code: string): Record<string, string> =>
  JSON.parse(readFileSync(new URL(`../locales/${code}.json`, import.meta.url), "utf8"));

test("a pattern with more fixed text wins over one made mostly of placeholders", () => {
  registerCatalog("xx", {
    "{0} {1} of {2}": "{0} {2}件中{1}件目",
    "Open preview of “{0}”": "「{0}」のプレビューを開く",
    "Card {0} of {1}": "カード {1}件中{0}件目",
  });
  assert.equal(translateCatalog("xx", "Open preview of “x”"), "「x」のプレビューを開く");
  assert.equal(translateCatalog("xx", "Card 2 of 5"), "カード 5件中2件目");
  assert.equal(translateCatalog("xx", "Page 2 of 5"), "Page 5件中2件目");
});

test("every Japanese pattern translates its own text, not another pattern's", () => {
  const ja = catalog("ja");
  registerCatalog("ja", ja);
  assert.equal(translateCatalog("ja", "Open preview of “x”"), "「x」のプレビューを開く");
  const values = ["Zed", "7", "12", "Q3"];
  const fill = (text: string) => text.replace(/\{(\d+)\}/g, (_, n: string) => values[Number(n) % values.length]);
  const wrong: string[] = [];
  for (const [key, translation] of Object.entries(ja)) {
    // "{0} of {1}{2}": adjacent placeholders cannot be told apart.
    if (!translation || !key.includes("{0}") || /\}\{/.test(key)) continue;
    const english = fill(key);
    if (ja[english]) continue;
    const got = translateCatalog("ja", english);
    if (got !== fill(translation)) wrong.push(`${key} → ${got}`);
  }
  assert.deepEqual(wrong, []);
});
