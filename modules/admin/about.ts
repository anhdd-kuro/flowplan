// Settings → Über Flowplan: version, licence and source, decided on the
// server so the page shows the right thing at once.
//
// The source link (AGPL-3.0 §13: whoever runs modified code offers *its*
// source) is the official repository unless FLOWPLAN_SOURCE_URL names
// another http(s) address. It is always shown, as is the licence.
import { buildInfo } from "@/modules/platform/build-info";

// No server-only imports: the settings page and the sign-in page use the
// addresses below as well.
export const GITHUB_URL = "https://github.com/anhdd-kuro/flowplan";

export const LICENSE_URL = "https://www.gnu.org/licenses/agpl-3.0.html";
export const DISCORD_URL = "https://discord.gg/bCEdB6MPrR";
export const ISSUES_URL = `${GITHUB_URL}/issues`;

export type ReleaseChannel = "beta" | "release" | "";

export type AboutInfo = {
  version: string;
  commit: string;
  builtAt: string;
  // From the image build (FLOWPLAN_CHANNEL, .github/workflows/docker.yml);
  // "" when not known (development, own builds).
  channel: ReleaseChannel;
  // The source of the running code; `customSource`: FLOWPLAN_SOURCE_URL.
  sourceUrl: string;
  customSource: boolean;
  // Link to the commit, only on the official repository.
  commitUrl: string;
};

type Env = Record<string, string | undefined>;

// The configured source address, or null when none (or no http(s) one).
function customSourceUrl(env: Env) {
  const v = (env.FLOWPLAN_SOURCE_URL || "").trim();
  return /^https?:\/\/[^\s"'<>]+$/i.test(v) ? v.replace(/\/+$/, "") : null;
}

export const sourceUrl = (env: Env = process.env) => customSourceUrl(env) || GITHUB_URL;

// The image build sets FLOWPLAN_CHANNEL (next.config.ts bakes it in); a
// value given at runtime wins.
export function releaseChannel(value: string | undefined): ReleaseChannel {
  const c = (value || "").trim().toLowerCase();
  return c === "beta" || c === "release" ? c : "";
}

export function aboutInfo(env: Env = process.env): AboutInfo {
  const build = buildInfo();
  const custom = customSourceUrl(env);
  return {
    version: build.version,
    commit: build.commit,
    builtAt: build.builtAt,
    channel: releaseChannel(env.FLOWPLAN_CHANNEL ?? process.env.FLOWPLAN_CHANNEL),
    sourceUrl: custom || GITHUB_URL,
    customSource: !!custom,
    commitUrl: build.commit && !custom ? `${build.repository}/commit/${build.commit}` : "",
  };
}

