import type { Metadata } from "next";
import AccountLink from "@/modules/auth/ui/account-link";
import { serverT } from "@/modules/auth/i18n-server";
import { authFrame } from "@/modules/auth/auth-frame";
export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: (await serverT())("Konto reaktivieren · Flowplan", "Reactivate account · Flowplan"),
    referrer: "no-referrer",
  };
}
// The links of the e-mails about a dormant account (modules/auth/dormant-accounts.ts):
// the reactivation link after a sign-in, and "Konto behalten" (keep=1)
// before a deletion. Opening the page changes nothing (mail scanners open
// links too) – its button does.
export default async function ReactivatePage({ searchParams }: { searchParams: Promise<{ token?: string; keep?: string }> }) {
  const params = await searchParams;
  return <AccountLink token={params.token || ""} keep={!!params.keep} {...await authFrame()} />;
}
