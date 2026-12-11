import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/modules/auth/auth";
import { demoEnabled } from "@/modules/auth/demo";
import { serverT } from "@/modules/auth/i18n-server";
import { DemoStart } from "@/modules/auth/ui/demo-start";
import { authFrame } from "@/modules/auth/auth-frame";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await serverT())("Demo · Flowplan", "Demo · Flowplan") };
}
// Starts a demo account (administration → public demo); the account is
// created by a request from this page.
export default async function DemoPage() {
  if (await currentUser()) redirect("/");
  if (!(await demoEnabled())) redirect("/login");
  return <DemoStart {...await authFrame()} />;
}
