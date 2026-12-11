// API writes in any tab can trigger rule or workflow notifications. The sound
// check uses the latest write, including this tab’s when storage is unavailable.
const OWN_KEY = "flowplan:own-change";
let ownAt = 0;
export function noteOwnAction(now = Date.now()) {
  ownAt = now;
  try {
    localStorage.setItem(OWN_KEY, String(now));
  } catch {}
}
export function ownActionAgo(now = Date.now()) {
  let at = ownAt;
  try {
    at = Math.max(at, Number(localStorage.getItem(OWN_KEY)) || 0);
  } catch {}
  return at ? now - at : Infinity;
}
