// Settings levels per person (#294, like PrusaSlicer's modes): Einsteiger /
// Normal / Experte. Every personal setting carries a level
// (modules/settings-kit/settings-sections.ts); a person sees the settings up to their own
// level, the search still finds everything. Administration settings are not
// levelled.
//   users.settings_level  the person's level, NULL: none of their own – the
//                         instance's default (settingsLevelDefault,
//                         Administration → Instanz; "Instanz-Standard" in
//                         Administration → Benutzer)
// Accounts from before #294 got "expert" once (modules/api/data-steps.ts), so
// nothing they knew disappears; new accounts follow the default ("normal").
export const SETTINGS_LEVELS = ["beginner", "normal", "expert"] as const;

export type SettingsLevel = (typeof SETTINGS_LEVELS)[number];

// What the bootstrap carries: the level that applies and whether it is the
// person's own (false: the instance's default).
export type SettingsLevelBoot = { level: SettingsLevel; own: boolean };
