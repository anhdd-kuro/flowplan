"use client";
// Settings → Benachrichtigungen in two tabs (modules/settings/settings-tabs.ts): "Was &
// wo" – the kinds per channel – and "Kanäle" – the sound in the open app,
// chat apps, the weekly digest, push on this device and its test, and who
// sees when you are busy. Every switch saves at once; the state shows next
// to it.
import { useEffect, useRef, useState } from "react";
import type { MessengerOverview } from "@/modules/notifications/messenger-services";
import { NotificationSettings } from "@/modules/notifications/ui/notification-settings";
import { MessengerSettings } from "@/modules/notifications/ui/messenger-settings";
import { WeeklyDigestSettings } from "@/modules/notifications/ui/weekly-digest-settings";
import { NotificationSoundSettings } from "@/modules/notifications/ui/notification-sound-settings";
import PushSettings from "@/modules/notifications/ui/push-settings";
import { api } from "@/modules/ui/ui/ui";
import { useUserSettings } from "../user-context";
import { NotificationPreview } from "../previews";
import { FreeBusySetting } from "@/modules/scheduling/ui/freebusy-setting";
import { SECTION_TABS } from "@/modules/settings/settings-tabs";
import { useT } from "@/modules/i18n/ui/i18n";
import { SettingsTabs } from "../settings-tabs";

export default function NotificationsSection() {
  const t = useT();
  const { boot, mutate, onError } = useUserSettings();
  // Chat apps (modules/notifications/messengers.ts): what the instance allows and what is
  // connected. Not in the demo and not with API tokens – then none.
  const [messengers, setMessengers] = useState<MessengerOverview | null>(null);
  const errorRef = useRef(onError);
  errorRef.current = onError;
  useEffect(() => {
    if (boot.user.demo) return;
    api<MessengerOverview>("/api/messengers")
      .then(setMessengers)
      .catch((e) => errorRef.current((e as Error).message));
  }, [boot.user.demo]);
  const chatApps = !!messengers && messengers.services.length > 0;
  return (
    <SettingsTabs
      def={SECTION_TABS.notifications}
      label={t("Bereiche der Benachrichtigungen", "Parts of the notifications")}
      names={{ what: t("Was & wo", "What & where"), channels: t("Kanäle", "Channels") }}
    >
      {(tab) =>
        tab === "channels" ? (
          <>
            <NotificationSoundSettings save={mutate} />
            {chatApps && <MessengerSettings overview={messengers} onChange={setMessengers} />}
            <WeeklyDigestSettings prefs={boot.weeklyDigest} ai={boot.ai} mail={!!boot.instance?.mail} save={mutate} />
            <PushSettings group />
            <FreeBusySetting />
          </>
        ) : (
          <>
            <NotificationPreview />
            {boot.notificationPrefs && (
              <NotificationSettings
                prefs={boot.notificationPrefs}
                messenger={chatApps}
                admin={!!boot.user.isAdmin}
                threshold={boot.incidentThreshold}
                // Only what changed (#945): the server keeps the rest as stored.
                onThreshold={(threshold) => mutate({ action: "notification.prefs", kind: "incident", threshold })}
                onReset={() => mutate({ action: "notification.reset" })}
                onChange={(kind, change) => mutate({ action: "notification.prefs", kind, ...change })}
              />
            )}
          </>
        )
      }
    </SettingsTabs>
  );
}
