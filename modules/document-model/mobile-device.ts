// The installation behind "Authorization: Bearer fpd_…" and its person,
// while their session lasts. `lastSeenAt` is the time before this request.
export type MobileDevice = { id: string; platform: string; lastSeenAt: number; createdAt: number; approvalKey: string | null };
