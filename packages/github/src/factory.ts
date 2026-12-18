import { parseBoundedInt } from "@repopulse/shared";
import { GitHubClient, GITHUB_API_BASE_URL, type FetchLike } from "./http";
import { GitHubError } from "./errors";
import { GitHubIngestion } from "./snapshot";

export type EnvRecord = Readonly<Record<string, string | undefined>>;

export interface GitHubIngestionFactoryOverrides {
  fetch?: FetchLike;
}

function resolveApiBaseUrl(value: string | undefined): string {
  if (value === undefined || value.trim() === "") {
    return GITHUB_API_BASE_URL;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new GitHubError(
      "github_invalid_config",
      "GITHUB_API_BASE_URL must be a valid URL.",
    );
  }

  const allowed =
    url.protocol === "https:" &&
    url.hostname === "api.github.com" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    url.search === "" &&
    url.hash === "" &&
    (url.pathname === "/" || url.pathname === "");

  if (!allowed) {
    throw new GitHubError(
      "github_invalid_config",
      "GITHUB_API_BASE_URL must be https://api.github.com for this phase.",
    );
  }

  return GITHUB_API_BASE_URL;
}

function resolveCacheTtlMs(env: EnvRecord): number {
  return parseBoundedInt(
    env.GITHUB_CACHE_TTL_MS,
    60_000,
    0,
    3_600_000,
  );
}

/**
 * Resolve the bounded file-tree entry limit from environment configuration.
 * Shared by tree-consuming services so limits stay consistent.
 */
export function resolveGitHubTreeEntryLimit(
  env: EnvRecord = process.env,
): number {
  return parseBoundedInt(env.GITHUB_MAX_TREE_ENTRIES, 5_000, 100, 20_000);
}

/**
 * Build a GitHub client from environment configuration.
 *
 * Only server-side or CLI code should call this with its environment; the
 * token is never passed to browser code.
 */
export function createGitHubClientFromEnv(
  env: EnvRecord = process.env,
  overrides: GitHubIngestionFactoryOverrides = {},
): GitHubClient {
  const token = env.GITHUB_TOKEN?.trim();

  return new GitHubClient({
    apiBaseUrl: resolveApiBaseUrl(env.GITHUB_API_BASE_URL),
    requestTimeoutMs: parseBoundedInt(
      env.GITHUB_REQUEST_TIMEOUT_MS,
      10_000,
      1_000,
      60_000,
    ),
    maxRetries: parseBoundedInt(env.GITHUB_MAX_RETRIES, 2, 0, 5),
    maxConcurrentRequests: parseBoundedInt(
      env.GITHUB_MAX_CONCURRENT_REQUESTS,
      4,
      1,
      10,
    ),
    cacheTtlMs: resolveCacheTtlMs(env),
    ...(token !== undefined && token.length > 0 ? { token } : {}),
    ...(overrides.fetch !== undefined ? { fetch: overrides.fetch } : {}),
  });
}

/**
 * Build the ingestion service from environment configuration.
 *
 * Only the server or CLI process should call this with its environment; the
 * token is never passed to browser code.
 */
export function createGitHubIngestionFromEnv(
  env: EnvRecord = process.env,
  overrides: GitHubIngestionFactoryOverrides = {},
): GitHubIngestion {
  const cacheTtlMs = resolveCacheTtlMs(env);
  const client = createGitHubClientFromEnv(env, overrides);

  return new GitHubIngestion({
    client,
    cacheTtlMs,
    commitLimit: parseBoundedInt(env.GITHUB_COMMIT_LIMIT, 30, 1, 1_000),
    maxCommitPages: parseBoundedInt(
      env.GITHUB_MAX_COMMIT_PAGES,
      2,
      1,
      20,
    ),
    contributorsLimit: parseBoundedInt(
      env.GITHUB_CONTRIBUTOR_LIMIT,
      30,
      1,
      1_000,
    ),
    maxTreeEntries: resolveGitHubTreeEntryLimit(env),
  });
}
