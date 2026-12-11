// The person behind a device installation, with the session's rights, for
// work in the background (widget and Live Activity pushes); null once the
// session ended. Cut out of ./device-session.ts so the widget push flush
// (./widget-push-flush.ts) need not load the device-token session handling.
import { one } from "@/modules/platform/db";
import type { Identity, User } from "@/modules/shared/types";

// Device sessions always carry read scope, including those of administrators.
export function sessionUser(row: User & { groups_json: string }): Identity {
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
