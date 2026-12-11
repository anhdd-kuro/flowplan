import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { touchSession } from "@/modules/auth/auth";
import { one } from "@/modules/platform/db";
import { mobileDevicesTable as devices } from "@/modules/platform/db-schema/mobile-devices";
import { orm } from "@/modules/platform/orm";
import type { Identity, User } from "@/modules/shared/types";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function deviceTokenHash(header: string | null) {
  const token = header?.match(/^Bearer\s+(fpd_[A-Za-z0-9_-]{20,80})$/)?.[1];
  return token ? hashToken(token) : null;
}

// Device sessions always carry read scope, including those of administrators.
function sessionUser(row: User & { groups_json: string }): Identity {
  let groups: string[] = [];
  try {
    groups = JSON.parse(row.groups_json);
  } catch {}
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    disabled: row.disabled,
    created_at: row.created_at,
    avatar: row.avatar,
    demo_until: row.demo_until ?? null,
    demo: !!row.demo_until,
    groups,
    isAdmin: false,
    apiScope: "read",
  };
}

// The person behind a device, with the rights of its session, for work in
// the background (Live Activity pushes); null once the session ended.
export async function deviceIdentity(deviceId: string): Promise<Identity | null> {
  // Raw: the whole user row (u.*) is read as a User.
  const row = await one<User & { groups_json: string }>(
    `SELECT u.*,s.groups_json FROM mobile_devices d JOIN users u ON u.id=d.user_id JOIN sessions s ON s.token=d.session_token
     WHERE d.id=? AND s.expires>? AND u.disabled=0`,
    deviceId,
    Date.now(),
  );
  return row ? sessionUser(row) : null;
}

// The installation behind "Authorization: Bearer fpd_…" and its person,
// while their session lasts. `lastSeenAt` is the time before this request.
export type MobileDevice = { id: string; platform: string; lastSeenAt: number; createdAt: number; approvalKey: string | null };
export async function deviceFromToken(header: string | null): Promise<{ user: Identity; device: MobileDevice } | null> {
  const tokenHash = deviceTokenHash(header);
  if (!tokenHash) return null;
  const now = Date.now();
  // Raw: the whole user row (u.*) is read as a User.
  const row = await one<User & { device_id: string; device_platform: string; device_created: number; approval_key: string | null; last_seen_at: number; groups_json: string; session_token: string; expires: number; session_created: number | null; remember: number; sso: number; app: number; last_seen: number | null }>(
    `SELECT u.*,d.id device_id,d.platform device_platform,d.created_at device_created,d.approval_key,d.last_seen_at,d.session_token,s.groups_json,s.expires,s.created_at session_created,s.remember,s.sso,s.app,s.last_seen FROM mobile_devices d
       JOIN users u ON u.id=d.user_id JOIN sessions s ON s.token=d.session_token
     WHERE d.token_hash=? AND s.expires>? AND u.disabled=0`,
    tokenHash,
    now,
  );
  if (!row) return null;
  if (now - row.last_seen_at > 60_000) await orm.update(devices).set({ last_seen_at: now }).where(eq(devices.id, row.device_id));
  // The widgets are the app in the background: they keep its session alive
  // like the app's web view does (a remembered session slides, never beyond
  // its maximum).
  await touchSession(
    { token: row.session_token, expires: row.expires, created_at: row.session_created, remember: row.remember, sso: row.sso, app: row.app, last_seen: row.last_seen, demo_until: row.demo_until },
    now,
  );
  return {
    user: sessionUser(row),
    device: { id: row.device_id, platform: row.device_platform, lastSeenAt: row.last_seen_at, createdAt: row.device_created, approvalKey: row.approval_key },
  };
}

// The person behind "Authorization: Bearer fpd_…", while their session lasts.
export async function identityFromDeviceToken(header: string | null): Promise<Identity | null> {
  return (await deviceFromToken(header))?.user ?? null;
}
