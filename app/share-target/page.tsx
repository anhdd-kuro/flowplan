import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/modules/auth/auth";
import { loginOptions } from "@/modules/auth/local-auth";
import Login from "@/modules/auth/ui/login";
import { legalLinks } from "@/modules/platform/legal-links";
import { sourceUrl } from "@/modules/instance/about";
import { instanceSettings } from "@/modules/instance/instance-settings";
import { ShareTarget } from "@/modules/capture/ui/share-target";
import { serverT } from "@/modules/auth/i18n-server";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await serverT())("In K-Note speichern", "Save to K-Note") };
}

// Target of "Teilen" on phones (manifest share_target). Only shows what
// arrived; saving is a normal, origin-checked command.
export default async function ShareTargetPage({
  searchParams,
}: {
  searchParams: Promise<{ title?: string; text?: string; url?: string }>;
}) {
  const shared = await searchParams;
  const pick = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const input = { title: pick(shared.title, 300), text: pick(shared.text, 20_000), url: pick(shared.url, 2000) };
  if (!(await currentUser())) {
    const options = await loginOptions();
    // Without OIDC, keep the shared content here through local sign-in.
    if (!options.configured) {
      return <Login {...options} legal={legalLinks()} instanceName={(await instanceSettings()).name} sourceUrl={sourceUrl()} />;
    }
    const query = new URLSearchParams(Object.entries(input).filter(([, v]) => v)).toString();
    redirect(`/api/auth/login?returnTo=${encodeURIComponent(`/share-target?${query}`)}`);
  }
  return <ShareTarget {...input} />;
}
