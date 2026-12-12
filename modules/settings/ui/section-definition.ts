import type { ComponentType } from "react";
import type { Icon } from "@phosphor-icons/react";
import type { SectionMeta } from "@/modules/settings-kit/section-types";

export type SectionDef = SectionMeta & { Icon: Icon; Component: ComponentType };
