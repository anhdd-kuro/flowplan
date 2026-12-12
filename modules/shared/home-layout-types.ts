import type { HomeLayout } from "@/modules/shared/home-layout-schema";

// Where the layout shown came from (the editor offers what fits).
export type HomeSource = "workspace" | "personal" | "team" | "builtin";

export type HomeState = {
  layout: HomeLayout;
  source: HomeSource;
  // What "Reset" leads to: the layout below this one.
  fallback: HomeLayout;
  fallbackSource: Exclude<HomeSource, "workspace">;
  // The workspace has a default for its members (owners can change it).
  teamDefault: boolean;
  updatedAt: number | null;
};
