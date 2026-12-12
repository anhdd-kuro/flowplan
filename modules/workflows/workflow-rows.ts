export type WorkflowRow = {
  page_id: string;
  workspace_id: string;
  status: "draft" | "active" | "paused" | "auto_paused";
  active_version_id: string | null;
  runner_id: string | null;
  settings: string;
  failure_streak: number;
  throttled: number;
};

export type RunRow = {
  id: string;
  page_id: string;
  workspace_id: string;
  version_id: string;
  runner_id: string | null;
  mode: "live" | "test" | "dry";
  trigger_node_id: string;
  event_id: string | null;
  status: string;
  depth: number;
  origin_run_id: string | null;
  steps: number;
  error: string | null;
};
