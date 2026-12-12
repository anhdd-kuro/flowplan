export const DAY_TITLE_FORMATS = ["long", "short", "iso", "iso-weekday", "weekday-iso", "custom"] as const;

export type DayTitleFormat = (typeof DAY_TITLE_FORMATS)[number];
