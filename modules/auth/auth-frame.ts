// What every page before signing in shows around its content
// (modules/auth/ui/auth-screen.tsx, #737): the instance's name, its legal links
// and the source of the running code. Server only.
import { legalLinks } from "@/modules/platform/legal-links";
import { sourceUrl } from "@/modules/instance/about";
import { instanceSettings } from "@/modules/instance/instance-settings";

export async function authFrame() {
  return { instanceName: (await instanceSettings()).name, legal: legalLinks(), sourceUrl: sourceUrl() };
}
