import type { noticeEvents } from "@/modules/notifications/notification-templates";

export const webhookEvents = {
  "row.created": "Neuer Eintrag in einer Datenbank",
  "row.updated": "Eintrag geändert",
  "row.done": "Eintrag erledigt",
  "form.submitted": "Formularantwort",
  "page.created": "Neue Seite",
  "comment.created": "Neuer Kommentar",
  mention: "Erwähnung",
  "digest.due": "Tägliche Übersicht fälliger Einträge",
} as const satisfies Record<(typeof noticeEvents)[number], string>;

export type WebhookEvent = keyof typeof webhookEvents;
