"use client";
// Settings → KI: one's AI features, an own provider and what the AI may
// read. The AI quota (#382) lives under Speicher & KI; here a line with
// what is left and the link.
import { LOCALE_TAG } from "@/modules/i18n/locale-tag";
import { aiSummary, quotaPossible } from "@/modules/admin/limits-summary";
import { UserAiSettings } from "@/modules/ai/ui/ai-settings";
import { useAiQuota } from "@/modules/admin/ui/ai-quota";
import { useT } from "@/modules/i18n/ui/i18n";
import { useUserSettings } from "../user-context";
import { UsageMovedNote } from "./usage";

export default function AiSection() {
  const t = useT();
  const { boot, onError, onRefresh } = useUserSettings();
  const quota = useAiQuota(quotaPossible(boot.ai, !!boot.user.demo));
  const summary = aiSummary(boot.ai, quota, t, LOCALE_TAG);
  return (
    <>
      {!boot.user.demo && <UsageMovedNote summary={summary.state === "quota" ? t(`KI-Kontingent: ${summary.text}`, `AI quota: ${summary.text}`) : undefined} />}
      <UserAiSettings boot={boot} onError={onError} onRefresh={onRefresh} />
    </>
  );
}
