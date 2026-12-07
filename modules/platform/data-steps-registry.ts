// The data steps of the migrations (modules/api/data-steps.ts) read features,
// so platform does not import them: that file registers them here when it
// loads, and the database's opening (modules/platform/db.ts), the cluster's
// restore (cluster/duties.ts) and readiness (cluster/health.ts) take them from
// here. Every entry point loads it before the database is opened
// (docs/architecture/modules.md, "Data steps"); one that does not fails at the
// opening with this error instead of skipping the steps. On globalThis
// because bundles may hold this module more than once.
export type DataStepsProvider = {
  runDataSteps: (only?: string[]) => Promise<void>;
  failedDataSteps: () => Map<string, string>;
};

const holder = globalThis as unknown as { flowplanDataSteps?: DataStepsProvider };

export function registerDataSteps(provider: DataStepsProvider): void {
  holder.flowplanDataSteps = provider;
}

export function registeredDataSteps(): DataStepsProvider {
  const provider = holder.flowplanDataSteps;
  if (!provider)
    throw new Error('Data steps are not registered: import "@/modules/api/data-steps" before the database is opened (it registers them; docs/architecture/modules.md, "Data steps").');
  return provider;
}
