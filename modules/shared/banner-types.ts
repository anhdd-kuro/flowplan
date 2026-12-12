export const BANNER_TONES = ["info", "promo", "success", "warning"] as const;

export const BANNER_AUDIENCES = ["all", "admins"] as const;

// "browser": not in the Flowplan apps (desktop, iPhone, Android) – e.g. a
// banner that advertises the apps themselves.
export const BANNER_SURFACES = ["everywhere", "browser"] as const;

export type Banner = {
  id: string;
  title: string;
  message: string;
  linkUrl: string | null;
  linkLabel: string | null;
  tone: (typeof BANNER_TONES)[number];
  audience: (typeof BANNER_AUDIENCES)[number];
  surface: (typeof BANNER_SURFACES)[number];
  startsAt: number | null;
  endsAt: number | null;
};
