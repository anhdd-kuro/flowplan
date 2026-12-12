export const relativeDateNames = {
  today: "Heute",
  yesterday: "Gestern",
  tomorrow: "Morgen",
  this_week: "Diese Woche",
  last_week: "Letzte Woche",
  next_week: "Nächste Woche",
  this_month: "Dieser Monat",
  last_month: "Letzter Monat",
  next_month: "Nächster Monat",
  this_year: "Dieses Jahr",
  last_year: "Letztes Jahr",
  next_year: "Nächstes Jahr",
  last_7_days: "Letzte 7 Tage (inkl. heute)",
  last_30_days: "Letzte 30 Tage (inkl. heute)",
  next_7_days: "Nächste 7 Tage (inkl. heute)",
  next_30_days: "Nächste 30 Tage (inkl. heute)",
  past_days: "Letzte N Tage (inkl. heute)",
  next_days: "Nächste N Tage (inkl. heute)",
};

export const isRelativeOperator = (op: string) =>
  op === "in_relative" || op === "not_in_relative";

export function validTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
