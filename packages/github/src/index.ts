export const GITHUB_PACKAGE_NAME = "@repopulse/github";

export const GITHUB_INTEGRATION_STATUS = "implemented" as const;

export {
  GITHUB_API_BASE_URL,
  GITHUB_API_VERSION,
  GitHubClient,
  type FetchLike,
  type GitHubClientOptions,
  type PaginatedResult,
  type PaginationOptions,
  type RequestJsonOptions,
} from "./http";

export {
  fetchGitBlobText,
  type FetchGitBlobTextOptions,
  type GitBlobTextFailure,
  type GitBlobTextFailureReason,
  type GitBlobTextResult,
  type GitBlobTextSuccess,
} from "./blobs";

export {
  GitHubAuthError,
  GitHubError,
  GitHubForbiddenError,
  GitHubHttpError,
  GitHubInvalidDataError,
  GitHubInvalidResponseError,
  GitHubNetworkError,
  GitHubNotFoundError,
  GitHubRateLimitError,
  GitHubResponseTooLargeError,
  GitHubServerError,
  GitHubTimeoutError,
  GitHubUnprocessableError,
} from "./errors";

export {
  RepositoryInputError,
  parseRepositoryInput,
  type RepositoryInputErrorCode,
  type RepositoryRef,
} from "./ref";

export {
  fetchRepository,
  normalizeRepository,
} from "./repository";
export { fetchLanguages, normalizeLanguages } from "./languages";
export {
  fetchRecentCommits,
  normalizeCommits,
  type CommitCollection,
} from "./commits";
export {
  fetchContributors,
  normalizeContributors,
  type ContributorCollection,
} from "./contributors";
export {
  fetchFileTree,
  normalizeFileTree,
} from "./tree";
export {
  CONFIG_FILE_NAMES,
  computeProjectIndicators,
} from "./indicators";
export {
  GitHubIngestion,
  type GitHubIngestionOptions,
} from "./snapshot";
export {
  createGitHubClientFromEnv,
  createGitHubIngestionFromEnv,
  resolveGitHubTreeEntryLimit,
  type EnvRecord,
  type GitHubIngestionFactoryOverrides,
} from "./factory";
