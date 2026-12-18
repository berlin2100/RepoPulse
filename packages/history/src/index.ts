export const HISTORY_PACKAGE_NAME = "@repopulse/history";
export const HISTORY_STATUS = "implemented" as const;

export {
  HistoryIdentifierError,
  HistoryQueryError,
  HistoryStorageError,
  HistoryStore,
  createHistoryStore,
  defaultHistoryDirectory,
  repositoryFilePath,
  type HistoryStoreOptions,
} from "./store";

export {
  isRepositoryHistoryFile,
  isRepositoryHistoryRecord,
  isRepositoryRecordIdentity,
} from "./validate";

export { computeRepositoryTrends } from "./trends";
