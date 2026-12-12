import type { WorkflowGraph } from "@/modules/workflows/graph";
import type { Workspace } from "@/modules/workflows/ui/model";

export type PickerContext = {
  graph: WorkflowGraph;
  nodeId: string;
  ws: Workspace;
  // Outputs of the last test run, per node.
  values: Map<string, unknown>;
};
