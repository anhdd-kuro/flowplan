import { acceptInviteToken, currentUser } from "@/modules/auth/auth";
import { acceptInviteLink } from "@/modules/workspaces/invite-links";
import { clientAddress } from "@/modules/platform/client-address";
import { one } from "@/modules/platform/db";
import type { Bootstrap, User } from "@/modules/shared/types";
import { legalLinks } from "@/modules/platform/legal-links";
import { bootstrap } from "@/modules/api/api";
import { ensureWorkspace } from "@/modules/workspaces/seed";
import { withContentLocale } from "@/modules/platform/content-locale";
import { rememberLocale } from "@/modules/platform/user-locale";
import { requestLocale } from "@/modules/auth/i18n-server";
import { AppEntry } from "@/modules/app-shell/ui/app-entry";
import { phoneUserAgent } from "@/modules/shared/start-screen";
import { MoveBanner } from "@/modules/admin/ui/move-banner";
import { readOnlyState } from "@/modules/instance/instance-read-only";
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { WORKSPACE_COOKIE, lastWorkspace } from "@/modules/workspaces/last-workspace";
import { LAYOUT_COOKIE, parseLayout } from "@/modules/app-shell/layout-cookie";
import { sourceUrl } from "@/modules/instance/about";
import { maintenanceNotice } from "@/modules/admin/admin-ops";
import { instanceSettings } from "@/modules/instance/instance-settings";
import { authFrame } from "@/modules/auth/auth-frame";
import { SecondFactorRequired, SignIn as Login } from "@/modules/auth/ui/sign-in-entry";
import { loginOptions } from "@/modules/auth/local-auth";
import { marketplaceConfig } from "@/modules/marketplace/marketplace-config";
import { MarketplaceSignInReceiver } from "@/modules/marketplace/ui/marketplace-signin-receiver";
export const dynamic = "force-dynamic";
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ authError?: string; useTemplate?: string; invite?: string; join?: string; confirmed?: string; setup?: string }>;
}) {
  // An instance that has moved (modules/admin/instance-move.ts) may send the browser
  // to its new address; otherwise a banner says where it went.
  const move = await readOnlyState();
  if (move.redirect && move.movedTo) redirect(move.movedTo);
  const user = await currentUser();
  // Visitors sign in.
  if (!user)
    return (
      <>
        <MoveBanner initial={move} poll={false} />
        {/* A template from the marketplace (#marketplace-import) waits in this browser until signing in. */}
        <MarketplaceSignInReceiver config={await marketplaceConfig()} />
        <Login
          legal={legalLinks()}
          {...await loginOptions((await searchParams).setup, (await searchParams).invite, (await searchParams).join, clientAddress(await headers()))}
          error={(await searchParams).authError}
          notice={(await searchParams).confirmed ? "confirmed" : undefined}
          instanceName={(await instanceSettings()).name}
          sourceUrl={sourceUrl()}
        />
      </>
    );
  // The instance requires a second factor this account does not have yet.
  if (user.twoFactorSetup) return <SecondFactorRequired name={user.name} {...await authFrame()} />;
  const locale = await requestLocale();
  await rememberLocale(user.id, locale);
  await withContentLocale(locale, async () => await ensureWorkspace(user.id));
  const { useTemplate, invite, join } = await searchParams;
  // An invitation link: taken over by whoever opens it signed in, and the
  // app opens in that workspace.
  const invited = invite ? (await acceptInviteToken((await one<User>("SELECT * FROM users WHERE id=?", user.id))!, invite)) : null;
  // An invitation link for several people (#320, modules/workspaces/invite-links.ts): the
  // person joins with the link's role (a member already stays as is).
  const joined = join && !invite ? await acceptInviteLink((await one<User>("SELECT * FROM users WHERE id=?", user.id))!, join, clientAddress(await headers())) : null;
  // Otherwise the workspace last open on this device (#188); bootstrap
  // falls back to the first one when the person is no longer a member.
  const jar = await cookies();
  const remembered = lastWorkspace(jar.get(WORKSPACE_COOKIE)?.value);
  const head = await headers();
  const initial = (await bootstrap(user, invited || (joined && joined.status !== "refused" ? joined.workspaceId : null) || remembered)) as unknown as Bootstrap;
  // "Beim Öffnen auf dem Handy: Schnellerfassung" (modules/shared/start-screen.ts): on
  // a phone the capture may come first – modules/capture/ui/start-capture.tsx
  // decides on the device and loads the workspace only when it is needed
  // (modules/app-shell/ui/app-entry.tsx). Invitations and templates always open the
  // workspace.
  const startGate = initial.startScreen === "capture" && !invite && !join && !useTemplate && phoneUserAgent(head.get("user-agent"), head.get("sec-ch-ua-mobile"));
  return (
    <>
      <MoveBanner initial={move} poll />
      <AppEntry
        startGate={startGate}
        // A scheduled maintenance announced in Administration → Operations:
        // a bar in the page above the top bar (#683).
        maintenance={await maintenanceNotice()}
        initial={initial as never}
        inviteResult={invite ? (invited ? "accepted" : "invalid") : undefined}
        joinResult={joined ? (joined.status === "refused" ? joined.reason : joined.status) : undefined}
        // The sidebar and "KI fragen" widths kept on this device, so the
        // first paint has them (modules/app-shell/layout-cookie.ts).
        layout={parseLayout(jar.get(LAYOUT_COOKIE)?.value)}
        useTemplate={
          useTemplate && (/^[0-9a-f-]{36}$/i.test(useTemplate) || /^starter:[A-Za-z]{1,40}$/.test(useTemplate))
            ? useTemplate
            : undefined
        }
      />
    </>
  );
}
