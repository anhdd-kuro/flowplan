// Banners people click away once (Administration → Maintenance & notices):
// unlike the lasting notice for everyone, each person sees a banner until
// they close it or follow its link – then never again, on no device. For
// news like the apps or a community: text, an optional link, a colour, who
// sees it (everyone or administrators), where (everywhere or only in the
// browser, not in the apps) and optionally from when until when. Banners
// that went out can be paused, shown again to everyone or deleted; the
// administration sees how many closed and how many followed the link.
import { z } from "zod";
import { and, count, desc, eq, gt, isNull, lte, notExists, or, sql as q } from "drizzle-orm";
import { audit, id, run, sql } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { usersTable } from "@/modules/platform/db-schema/users";
import { instanceBannersTable } from "@/modules/admin/db-schema/instance-banners";
import { instanceBannerSeenTable } from "@/modules/admin/db-schema/instance-banner-seen";
import { keepUntil } from "@/modules/platform/read-memo";
import { adminUserIds } from "@/modules/auth/admin-users";
import { HttpError } from "@/modules/platform/http-error";
import type { Identity } from "@/modules/shared/types";

export const BANNER_TONES = ["info", "promo", "success", "warning"] as const;
export const BANNER_AUDIENCES = ["all", "admins"] as const;
// "browser": not in the Flowplan apps (desktop, iPhone, Android) – e.g. a
// banner that advertises the apps themselves.
export const BANNER_SURFACES = ["everywhere", "browser"] as const;
export const MAX_BANNERS = 50;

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
export type AdminBanner = Banner & {
  paused: boolean;
  createdAt: number;
  updatedAt: number;
  closed: number;
  clicked: number;
  // People who would see it (signed-in accounts of its audience).
  reach: number;
  state: "active" | "planned" | "ended" | "paused";
};

const b = instanceBannersTable,
  seen = instanceBannerSeenTable;
// Every column of BannerRow.
const BANNER_ROW = {
  id: b.id,
  title: b.title,
  message: b.message,
  link_url: b.link_url,
  link_label: b.link_label,
  tone: b.tone,
  audience: b.audience,
  surface: b.surface,
  starts_at: b.starts_at,
  ends_at: b.ends_at,
  paused: b.paused,
  created_at: b.created_at,
  updated_at: b.updated_at,
};
const bannerExists = async (bannerId: string) => (await orm.select({ one: q`1` }).from(b).where(eq(b.id, bannerId)).limit(1)).length > 0;

type BannerRow = {
  id: string;
  title: string;
  message: string;
  link_url: string | null;
  link_label: string | null;
  tone: string;
  audience: string;
  surface: string;
  starts_at: number | null;
  ends_at: number | null;
  paused: number;
  created_at: number;
  updated_at: number;
};

// Links: https addresses, or a place in this instance ("/…", "#…").
export function safeBannerLink(value: string) {
  const link = value.trim();
  if (!link) return null;
  if (/^#[^\s]*$/.test(link) || /^\/(?!\/)[^\s]*$/.test(link)) return link;
  try {
    const url = new URL(link);
    if (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) return url.toString();
  } catch {}
  return undefined;
}

const input = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().max(80).default(""),
  message: z.string().trim().min(1).max(300),
  linkUrl: z.string().trim().max(500).default(""),
  linkLabel: z.string().trim().max(40).default(""),
  tone: z.enum(BANNER_TONES).default("info"),
  audience: z.enum(BANNER_AUDIENCES).default("all"),
  surface: z.enum(BANNER_SURFACES).default("everywhere"),
  startsAt: z.number().int().positive().nullable().default(null),
  endsAt: z.number().int().positive().nullable().default(null),
  paused: z.boolean().default(false),
});

const toBanner = (r: BannerRow): Banner => ({
  id: r.id,
  title: r.title,
  message: r.message,
  linkUrl: r.link_url,
  linkLabel: r.link_label,
  tone: (BANNER_TONES as readonly string[]).includes(r.tone) ? (r.tone as Banner["tone"]) : "info",
  audience: r.audience === "admins" ? "admins" : "all",
  surface: r.surface === "browser" ? "browser" : "everywhere",
  startsAt: r.starts_at,
  endsAt: r.ends_at,
});

const requireAdmin = (user: Identity) => {
  if (!user.isAdmin || user.apiScope) throw new HttpError(403, "Nur für Administratoren.");
};

function stateOf(r: BannerRow, now: number): AdminBanner["state"] {
  if (r.ends_at && r.ends_at <= now) return "ended";
  if (r.paused) return "paused";
  if (r.starts_at && r.starts_at > now) return "planned";
  return "active";
}

export async function listBanners(user: Identity, now = Date.now()): Promise<AdminBanner[]> {
  requireAdmin(user);
  const people = (await orm.select({ n: count() }).from(usersTable).where(eq(usersTable.disabled, 0)))[0]?.n ?? 0;
  const rows: (BannerRow & { closed: number; clicked: number })[] = await orm
    .select({ ...BANNER_ROW, closed: count(seen.user_id), clicked: q<number>`coalesce(sum(${seen.clicked}),0)` })
    .from(b)
    .leftJoin(seen, eq(seen.banner_id, b.id))
    .groupBy(b.id)
    .orderBy(desc(b.created_at));
  const admins = rows.some((r) => r.audience === "admins") ? (await adminCount()) : 0;
  return rows.map((r) => ({
    ...toBanner(r),
    paused: !!r.paused,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    closed: Number(r.closed) || 0,
    clicked: Number(r.clicked) || 0,
    reach: r.audience === "admins" ? admins : people,
    state: stateOf(r, now),
  }));
}
const adminCount = async () => (await adminUserIds()).length;

export async function saveBanner(user: Identity, body: unknown, now = Date.now()) {
  requireAdmin(user);
  const v = input.parse(body);
  const link = safeBannerLink(v.linkUrl);
  if (link === undefined) throw new HttpError(400, "Der Link muss mit https:// beginnen oder auf eine Seite dieser Instanz zeigen.");
  if (v.startsAt && v.endsAt && v.endsAt <= v.startsAt) throw new HttpError(400, "Das Ende muss nach dem Beginn liegen.");
  if (v.endsAt && v.endsAt <= now && !v.id) throw new HttpError(400, "Das Ende liegt in der Vergangenheit.");
  const values = {
    title: v.title,
    message: v.message,
    link_url: link,
    link_label: link ? v.linkLabel || null : null,
    tone: v.tone,
    audience: v.audience,
    surface: v.surface,
    starts_at: v.startsAt,
    ends_at: v.endsAt,
    paused: v.paused ? 1 : 0,
    updated_at: now,
  };
  if (v.id) {
    if (!(await bannerExists(v.id))) throw new HttpError(404, "Banner nicht gefunden.");
    await orm.update(b).set(values).where(eq(b.id, v.id));
    await audit(user.id, "admin.banner.update", v.id, v.message.slice(0, 80));
    return v.id;
  }
  if (((await orm.select({ n: count() }).from(b))[0]?.n ?? 0) >= MAX_BANNERS)
    throw new HttpError(400, `Höchstens ${MAX_BANNERS} Banner – lösche zuerst alte.`);
  const bannerId = id();
  await orm.insert(b).values({ ...values, id: bannerId, created_by: user.id, created_at: now });
  await audit(user.id, "admin.banner.create", bannerId, v.message.slice(0, 80));
  return bannerId;
}

export async function deleteBanner(user: Identity, bannerId: string) {
  requireAdmin(user);
  await orm.delete(b).where(eq(b.id, bannerId));
  await audit(user.id, "admin.banner.delete", bannerId, "");
}
// Everyone sees it again, also those who closed it.
export async function showBannerAgain(user: Identity, bannerId: string) {
  requireAdmin(user);
  await orm.delete(seen).where(eq(seen.banner_id, bannerId));
  await audit(user.id, "admin.banner.reset", bannerId, "");
}

// The banners for this person right now, newest first, at most three.
export async function bannersFor(user: Identity, now = Date.now()): Promise<Banner[]> {
  if (user.apiScope || user.demo) return [];
  // A kept bootstrap (modules/platform/kept-answers.ts) ends when a banner starts or ends.
  // The earliest start and the earliest end still ahead (one MIN over both
  // as before; Drizzle's UNION parenthesizes its parts, which SQLite refuses).
  const [next] = await orm
    .select({
      start: q<number | null>`min(case when ${b.starts_at} > ${now} then ${b.starts_at} end)`,
      end: q<number | null>`min(case when ${b.ends_at} > ${now} then ${b.ends_at} end)`,
    })
    .from(b)
    .where(eq(b.paused, 0));
  const ahead = [next?.start, next?.end].filter((at) => at != null).map(Number);
  if (ahead.length) keepUntil(Math.min(...ahead));
  const rows: BannerRow[] = await orm
    .select(BANNER_ROW)
    .from(b)
    .where(
      and(
        eq(b.paused, 0),
        or(isNull(b.starts_at), lte(b.starts_at, now)),
        or(isNull(b.ends_at), gt(b.ends_at, now)),
        user.isAdmin ? undefined : eq(b.audience, "all"),
        notExists(orm.select({ one: q`1` }).from(seen).where(and(eq(seen.banner_id, b.id), eq(seen.user_id, user.id)))),
      ),
    )
    .orderBy(desc(b.created_at))
    .limit(3);
  return rows.map(toBanner);
}

// Closed, or its link followed: gone for this person.
export async function dismissBanner(user: Identity, bannerId: string, clicked: boolean, now = Date.now()) {
  if (user.apiScope) throw new HttpError(403, "Nicht mit einem API-Token.");
  if (!(await bannerExists(bannerId))) return { ok: false };
  // Raw: sql.greatest is dialect SQL (MAX on SQLite, greatest on PostgreSQL).
  await run(
    `INSERT INTO instance_banner_seen(banner_id,user_id,dismissed_at,clicked) VALUES(?,?,?,?) ON CONFLICT(banner_id,user_id) DO UPDATE SET clicked=${sql.greatest("instance_banner_seen.clicked", "excluded.clicked")}`,
    bannerId,
    user.id,
    now,
    clicked ? 1 : 0,
  );
  return { ok: true };
}
