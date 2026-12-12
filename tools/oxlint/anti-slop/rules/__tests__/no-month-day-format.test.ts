import { fileURLToPath } from "node:url"

import { RuleTester } from "oxlint/plugins-dev"

import { noMonthDayFormatRule } from "../no-month-day-format.ts"

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })
const error = { messageId: "monthDay" }
const filename = fileURLToPath(new URL("../../../../../src/a.ts", import.meta.url))
const monthDay = "new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })"

tester.run("anti-slop/no-month-day-format", noMonthDayFormatRule, {
  valid: [
    "new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' })",
    "new Intl.DateTimeFormat(locale, { month: 'long' })",
    "new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })",
    "date.toLocaleTimeString(locale, { month: 'short', day: 'numeric' })",
    "date.toLocaleDateString(locale, { ...base, month: 'short', day: 'numeric' })",
    "date.toLocaleDateString(locale, options)",
    "formatter.format({ month: 'short', day: 'numeric' })",
    { code: monthDay, filename, options: [{ allow: { "src/a.ts": 1 } }] },
  ],
  invalid: [
    { name: "new DateTimeFormat", code: monthDay, errors: [error] },
    { name: "DateTimeFormat call", code: "Intl.DateTimeFormat('ja', { month: 'numeric', day: 'numeric' })", errors: [error] },
    { name: "toLocaleDateString", code: "date.toLocaleDateString(locale, { month: 'short', day: 'numeric', weekday: 'short' })", errors: [error] },
    { name: "toLocaleString", code: "date.toLocaleString(undefined, { 'month': 'short', 'day': '2-digit' })", errors: [error] },
    { name: "stale allowance", code: monthDay, filename, options: [{ allow: { "src/a.ts": 2 } }], errors: [{ messageId: "stale" }] },
    {
      name: "over allowance",
      code: `${monthDay}; ${monthDay}`,
      filename,
      options: [{ allow: { "src/a.ts": 1 } }],
      errors: [error, error],
    },
  ],
})
