import {
  createGitHubBlobTextFetcher,
  collectDependencyManifests,
  type DependencyBlobTextFetcher,
} from "@repopulse/dependencies";
import {
  createGitHubClientFromEnv,
  fetchFileTree,
  fetchRepository,
  resolveGitHubTreeEntryLimit,
  type EnvRecord,
  type GitHubClient,
  type GitHubIngestionFactoryOverrides,
  type RepositoryRef,
} from "@repopulse/github";
import type {
  DependencyIntelligenceDTO,
  RepositoryRecordIdentityDTO,
} from "@repopulse/shared";

const DEFAULT_MAX_TREE_ENTRIES = 5_000;

export interface DependencyService {
  collect(ref: RepositoryRef): Promise<DependencyIntelligenceDTO>;
}

export interface GitHubDependencyServiceOptions {
  client: GitHubClient;
  maxTreeEntries?: number;
}

export interface GitHubDependencyServiceFactoryOverrides
  extends GitHubIngestionFactoryOverrides {
  maxTreeEntries?: number;
}

function resolveOptionTreeEntryLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_MAX_TREE_ENTRIES;
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError("maxTreeEntries must be a positive integer.");
  }
  return value;
}

/**
 * Collect Dependency Intelligence evidence for one repository using the
 * existing GitHub repository, recursive tree, and secure Git blob APIs.
 *
 * Repository metadata and tree failures propagate so the HTTP layer can map
 * them to the established safe error responses instead of presenting a failed
 * collection as a successful empty inventory. Per-manifest blob failures are
 * recorded by the shared collection pipeline with its existing diagnostics.
 */
export class GitHubDependencyService implements DependencyService {
  private readonly client: GitHubClient;
  private readonly maxTreeEntries: number;

  constructor(options: GitHubDependencyServiceOptions) {
    this.client = options.client;
    this.maxTreeEntries = resolveOptionTreeEntryLimit(options.maxTreeEntries);
  }

  async collect(ref: RepositoryRef): Promise<DependencyIntelligenceDTO> {
    const repository = await fetchRepository(this.client, ref);
    const identity: RepositoryRecordIdentityDTO = {
      id: repository.id,
      name: repository.name,
      fullName: repository.fullName,
      htmlUrl: repository.htmlUrl,
    };
    const fetchBlobText: DependencyBlobTextFetcher =
      createGitHubBlobTextFetcher(this.client, ref);

    if (repository.defaultBranch === null) {
      return collectDependencyManifests({
        entries: [],
        repository: identity,
        fetchBlobText,
        treeTruncated: false,
        treeTruncatedReason: null,
      });
    }

    const tree = await fetchFileTree(
      this.client,
      ref,
      repository.defaultBranch,
      this.maxTreeEntries,
    );

    return collectDependencyManifests({
      entries: tree.entries,
      repository: identity,
      fetchBlobText,
      treeTruncated: tree.truncated,
      treeTruncatedReason: tree.truncatedReason,
    });
  }
}

export function createGitHubDependencyService(
  options: GitHubDependencyServiceOptions,
): DependencyService {
  return new GitHubDependencyService(options);
}

export function createGitHubDependencyServiceFromEnv(
  env: EnvRecord = process.env,
  overrides: GitHubDependencyServiceFactoryOverrides = {},
): DependencyService {
  const client = createGitHubClientFromEnv(env, overrides);
  return createGitHubDependencyService({
    client,
    maxTreeEntries:
      overrides.maxTreeEntries ?? resolveGitHubTreeEntryLimit(env),
  });
}
