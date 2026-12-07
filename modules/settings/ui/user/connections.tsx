"use client";
// Settings → Kalender & Issues: Google and Microsoft calendars, Apple
// Calendar by configuration profile (CalDAV), GitHub, GitLab and Forgejo/Gitea issues.
import { CalendarConnections } from "@/modules/calendar/ui/calendar-connections";
import { CalDavProfile } from "@/modules/calendar/ui/caldav-profile";
import { IssueSyncSettings } from "@/modules/issues/ui/issue-sync-settings";
import { useUserSettings } from "../user-context";

export default function ConnectionsSection() {
  const { boot, onError } = useUserSettings();
  return (
    <>
      {!boot.user.demo && <CalendarConnections onError={onError} />}
      {!boot.user.demo && <CalDavProfile onError={onError} />}
      <IssueSyncSettings workspaceId={boot.workspace.id} onError={onError} />
    </>
  );
}
