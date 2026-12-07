import type { Metadata } from "next";
import { legalLinks } from "@/modules/platform/legal-links";
import { sourceUrl } from "@/modules/instance/about";
import { redirect } from "next/navigation";
import { currentUser } from "@/modules/auth/auth";
import Login from "@/modules/auth/ui/login";
import { loginOptions } from "@/modules/auth/local-auth";
import { instanceSettings } from "@/modules/instance/instance-settings";
import { serverT } from "@/modules/i18n/i18n-server";
export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return {
    title: t("Anmelden · Flowplan", "Sign in · Flowplan"),
    description: t("Melde dich bei Flowplan an – mit Passkey, Passwort oder Single Sign-on.", "Sign in to Flowplan – with a passkey, password or single sign-on."),
    alternates: { canonical: "/login" },
    robots: { index: true, follow: true },
  };
}
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ authError?: string }>;
}) {
  if (await currentUser()) redirect("/");
  return (
    <Login
        legal={legalLinks()}
      {...await loginOptions()}
      error={(await searchParams).authError}
      instanceName={(await instanceSettings()).name}
      sourceUrl={sourceUrl()}
    />
  );
}
