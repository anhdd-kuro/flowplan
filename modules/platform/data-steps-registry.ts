// Compose platform services here, where every entry point already supplies
// the data migrations. Keep storage synchronous up to its first query so SQLite
// installs its triggers before subsequent writes.
import { setupStorage, ensureStorageTriggers } from "./storage";
import { restorePendingIntoPostgres } from "./db-restore";
import { installOpeningSteps, type DataStepsProvider } from "./data-steps-provider";
export { DATA_STEPS_NOT_REGISTERED, DataStepsNotRegisteredError, isDataStepsNotRegistered, registeredDataSteps, type DataStepsProvider } from "./data-steps-provider";

export function registerDataSteps(provider: DataStepsProvider): void {
  installOpeningSteps({
    ...provider,
    setupStorage,
    restorePendingIntoPostgres,
    ensureStorageTriggers,
    ensureSearchStore: async () => (await import("./search-store")).ensureSearchStore(),
    ensureVectorStore: async () => (await import("./vector-store")).ensureVectorStore(),
  });
}
