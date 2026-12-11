// CalDAV (calendar) vs CardDAV (contacts) field labels after the Tailwind
// conversion. At base the calendar labels sat inside .calendar-subscribe,
// whose label rule set font-weight 600; the later .caldav-sync label rule set
// no weight, so 600 stood. The contacts labels had no .calendar-subscribe
// ancestor and kept the generic label weight (500, app/globals.css). The
// utilities keep that split: font-semibold (600) on the calendar field only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const fieldLabel = (file: string) => {
  const text = readFileSync(join(process.cwd(), file), "utf8");
  const m = text.match(/const field = [\s\S]*?<label className="([^"]*)"/);
  assert.ok(m, `${file}: field() label found`);
  return m[1];
};

test("calendar CalDAV field labels keep the 600 weight; contacts CardDAV labels keep the generic one", () => {
  const calendar = fieldLabel("modules/calendar/ui/calendar-subscribe.tsx");
  const contacts = fieldLabel("modules/contacts/ui/contacts.tsx");
  assert.equal(calendar, "display-grid gap-1 text-[0.8125rem] font-semibold");
  assert.equal(contacts, "display-grid gap-1 text-[0.8125rem]");
});
