// The relative dates of the built-in templates' example entries ("@+3",
// modules/templates/template-catalog.ts) as dates: for a template set up on
// the server, in the gallery and in a database made offline
// (modules/offline/offline-local-database.ts).
// "@+3" → date in three days (YYYY-MM-DD), relative to `today`.
export function resolveCatalogDates(cells: Record<string, unknown>, today = new Date()) {
  return Object.fromEntries(
    Object.entries(cells).map(([key, value]) => {
      const match = typeof value === "string" ? /^@([+-]\d+)$/.exec(value) : null;
      if (!match) return [key, value];
      const date = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() + Number(match[1])));
      return [key, date.toISOString().slice(0, 10)];
    }),
  );
}
