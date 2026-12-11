import type { Metadata } from "next";
import EmailChangeLink from "@/modules/auth/ui/email-change-link";
import { serverT } from "@/modules/auth/i18n-server";
import { authFrame } from "@/modules/auth/auth-frame";
export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: (await serverT())("E-Mail-Adresse ändern · Flowplan", "Change e-mail address · Flowplan"),
    referrer: "no-referrer",
  };
}
// The links of a change of the e-mail address (#405, modules/auth/email-change.ts):
// opening the page changes nothing (mail scanners open links too) – its
// button does.
export default async function EmailChangePage({ searchParams }: { searchParams: Promise<{ token?: string; cancel?: string }> }) {
  const params = await searchParams;
  return <EmailChangeLink token={params.token || ""} cancel={!!params.cancel} {...await authFrame()} />;
}
