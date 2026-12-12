import type { SettingsLevel } from "@/modules/shared/settings-level-types";

export type SettingsArea = "settings" | "admin";

export type Text = { de: string; en: string };

// A single setting inside a section, for the search ("Passkeys" finds
// Konto & Sicherheit). `anchor` is the id of an element in the section the
// result scrolls to (#settings/account/passkeys); without it the section
// opens at the top.
export type SettingsEntry = { title: Text; keywords?: Text; anchor?: string; level?: SettingsLevel };

export type SectionMeta = {
  id: string;
  area: SettingsArea;
  group: string;
  // Phosphor icon name, resolved in modules/settings/ui/registry.tsx.
  icon: string;
  title: Text;
  description: Text;
  keywords: Text;
  entries?: SettingsEntry[];
  // The level of the section and, by default, of its entries (#294).
  level?: SettingsLevel;
};
