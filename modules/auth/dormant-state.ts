export const DORMANT = "inactive";
export const LOCKED = "admin";

export type Disabled = { disabled: number; disabled_reason?: string | null };
// Locked (not merely resting): no sign-in, no link, no request.
export const lockedOut = (u: Disabled | undefined | null) => !u || (!!u.disabled && u.disabled_reason !== DORMANT);
export const isDormant = (u: Disabled | undefined | null) => !!u?.disabled && u.disabled_reason === DORMANT;
