export type DiagnosticsChannel = "beta" | "release" | "";

// What GET /api/diagnostics answers, and what the boot data carries.
export type BackendDiagnostics = {
  // "admin": the instance details below are included; "member": not.
  scope: "member" | "admin";
  version: string;
  channel: DiagnosticsChannel;
  // The short commit (7 characters), "" when not known.
  commit: string;
  // ISO 8601, "" when not known.
  builtAt: string;
  // Instance admins only.
  node?: string;
  database?: "sqlite" | "postgres";
  // PostgreSQL's major version (null: not known; SQLite: always null).
  databaseVersion?: number | null;
  storage?: "local" | "s3";
  mode?: "single" | "cluster";
  // FLOWPLAN_INSTALL_METHOD when set (cleaned), otherwise what was detected
  // ("kubernetes", "docker", "podman", "no container").
  installMethod?: string;
  installMethodSource?: "setting" | "detected";
  // The backend line: "Flowplan …".
  text: string;
};

// Whether a newer Flowplan release than the running one exists, for the
// instance's administrators (Settings → Instanz auf einen Blick, Instanz →
// Name & Version, monitoring, the admin app). The server asks GitHub's
// Releases API for the latest release at most once a day – the time and the
// last good answer are kept in instance_state, so a restart does not ask
// again and the replicas of a cluster share one answer (the first to claim
// the day asks, the others read). The request carries nothing about the
// instance: no version, no address, no id, no cookie, a fixed User-Agent.
// GitHub unreachable, rate-limited or answering nonsense: silence, the last
// good answer stays, nothing fails. Off with FLOWPLAN_UPDATE_CHECK=off (wins)
// or the setting updateCheck (Administration → Name & Version);
// FLOWPLAN_UPDATE_URL asks a mirror instead (and the tests a local mock).
// "Jetzt prüfen" (checkUpdateNow) asks right away, ignoring the day, but at
// most once a minute per instance – the same stored row is the claim.
export type UpdateStatus = {
  current: string;
  latest: string;
  // The release's page (its notes) on GitHub; "" when the answer had none.
  url: string;
  name: string;
  publishedAt: string | null;
  // The lines of the release notes' "Security" section (plain text).
  security: string[];
  // A :beta build (FLOWPLAN_CHANNEL=beta): `current` is the release it was
  // built on, and `latest` a stable release that came out after it.
  beta: boolean;
};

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
