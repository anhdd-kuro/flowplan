"use client";
import { Truck } from "@phosphor-icons/react";
import { useT } from "@/modules/i18n/ui/i18n";
import { useInstanceNotices } from "./instance-notices";
import type { ReadOnlyState } from "@/modules/instance/instance-read-only";

// An instance that is moving (modules/admin/instance-move.ts): read-only for the final
// sync, or moved to its new address. A banner for everyone, signed in or
// not, that cannot be hidden. Open tabs of signed-in people hear of a change
// over the workspace's live stream, and poll only while it is not live
// (modules/admin/ui/instance-notices.ts, #515).
// Fixed at the top in the middle, over everything, not to be hidden
// (Tailwind, unit U4+; `move-banner` stays for tests/browser/instance-move.spec.ts).
// width: max-content, as left: 50% would leave it only half the width to wrap in.
const BANNER =
  "move-banner position-fixed z-61 top-[calc(0.625rem+var(--safe-top,0rem))] left-1/2 [transform:translateX(-50%)] flex items-center gap-2 w-max max-w-[min(42.5rem,calc(100vw-2rem))] py-2 px-3.5 border border-move-banner-edge rounded-md bg-move-banner text-move-banner-text shadow-raised text-md dark:border-move-banner-edge-dark dark:bg-move-banner-dark dark:text-move-banner-text-dark print:hidden";
const LINK = "text-inherit font-semibold wrap-anywhere";

export function MoveBanner({ initial, poll }: { initial: ReadOnlyState; poll: boolean }) {
  const t = useT();
  const state = useInstanceNotices({ move: initial }, poll).move;
  if (!state.readOnly) return null;
  return (
    <div className={BANNER} role="status">
      <Truck size={16} aria-hidden />
      {state.movedTo ? (
        <span>
          {t("Diese Instanz ist umgezogen nach", "This instance has moved to")} <a className={LINK} href={state.movedTo}>{state.movedTo}</a>.{" "}
          {t("Änderungen sind nur noch dort möglich.", "Changes are only possible there.")}
        </span>
      ) : (
        <span>
          <strong>{t("Umzug läuft:", "Move in progress:")}</strong>{" "}
          {t("Diese Instanz ist schreibgeschützt. Lesen geht weiter; Änderungen sind erst auf der neuen Instanz wieder möglich.", "This instance is read-only. Reading still works; changes are possible again on the new instance.")}
        </span>
      )}
    </div>
  );
}
