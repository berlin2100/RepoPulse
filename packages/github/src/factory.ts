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
  const token = env.GITHUB_TOKEN?.trim();
  const cacheTtlMs = parseBoundedInt(
    env.GITHUB_CACHE_TTL_MS,
    60_000,
    0,
    3_600_000,
  );

  const client = new GitHubClient({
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
    cacheTtlMs,
    ...(token !== undefined && token.length > 0 ? { token } : {}),
    ...(overrides.fetch !== undefined ? { fetch: overrides.fetch } : {}),
  });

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
    maxTreeEntries: parseBoundedInt(
      env.GITHUB_MAX_TREE_ENTRIES,
      5_000,
      100,
      20_000,
    ),
  });
}
