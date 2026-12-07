import { assetLinksResponse } from "@/modules/mobile/app-site-links";

// App Links for the Android app (#972, modules/mobile/app-site-links.ts): only with
// APP_LINKS_ANDROID_SHA256, 404 otherwise. Public, without sign-in.
export const dynamic = "force-dynamic";

export function GET() {
  return assetLinksResponse();
}
