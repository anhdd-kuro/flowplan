"use client";
// Settings → Block-Erweiterungen: own block types from allowed addresses.
// Hidden with the marketplace block (#836): the hint to turn it back on
// instead (switched off in this workspace: the reason).
import { moduleShownIn } from "@/modules/feature-modules/feature-modules";
import { useHiddenModules } from "@/modules/feature-modules/feature-modules-client";
import { HiddenFeatureHint } from "@/modules/feature-modules/ui/hidden-feature-hint";
import { PluginSettings } from "@/modules/marketplace/ui/plugin-settings";
import { useUserSettings } from "../user-context";

export default function ExtensionsSection() {
  const { boot, owner, onError } = useUserSettings();
  const shown = moduleShownIn(useHiddenModules(), "marketplace");
  if (!shown) return <HiddenFeatureHint module="marketplace" />;
  return <PluginSettings workspaceId={boot.workspace.id} owner={owner} pages={boot.pages.filter((p) => !p.deleted_at)} onError={onError} />;
}
