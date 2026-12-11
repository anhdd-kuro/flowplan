// Moved to modules/workspaces/page-locks.ts (the checks of workspaces, auth and files need them below
// page-locks); the importers keep this path.
export * from "@/modules/workspaces/page-locks";
// The notice a notification shows for a locked page lives with the notifications that ask it; the upstream tests import it here.
export { LOCKED_NOTICE, lockedNotification } from "@/modules/notifications/locked-notification";
