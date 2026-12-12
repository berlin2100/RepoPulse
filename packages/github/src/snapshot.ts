import {
  SNAPSHOT_SCHEMA_VERSION,
  type CollectionWarningDTO,
  type FileTreeDTO,
  type LanguageStatsDTO,
  type RepositorySnapshotDTO,
} from "@repopulse/shared";
import type { GitHubClient } from "./http";
import type { RepositoryRef } from "./ref";
import { fetchRepository } from "./repository";
import { fetchLanguages } from "./languages";
import { fetchRecentCommits, type CommitCollection } from "./commits";
import {
  fetchContributors,
  type ContributorCollection,
} from "./contributors";
import { fetchFileTree } from "./tree";
import { computeProjectIndicators } from "./indicators";

export interface GitHubIngestionOptions {
  client: GitHubClient;
  cacheTtlMs?: number;
  commitLimit?: number;
  maxCommitPages?: number;
  contributorsLimit?: number;
  maxTreeEntries?: number;
  maxSnapshotEntries?: number;
  now?: () => number;
}

interface CachedSnapshot {
  snapshot: RepositorySnapshotDTO;
  storedAt: number;
}

interface SafeResult<T> {
  value: T;
  warning: CollectionWarningDTO | null;
}

const EMPTY_LANGUAGES: LanguageStatsDTO = {
  totalBytes: 0,
  mainLanguage: null,
  languages: [],
};

const EMPTY_TREE: FileTreeDTO = {
  sha: null,
  entries: [],
  count: 0,
  truncated: false,
  truncatedReason: null,
};

function emptyCommitCollection(): CommitCollection {
  return { commits: [], truncated: false };
}

function emptyContributorCollection(): ContributorCollection {
  return { contributors: [], truncated: false };
}

async function collectSafely<T>(
  prefix: string,
  label: string,
  collect: () => Promise<T>,
  fallback: T,
): Promise<SafeResult<T>> {
  try {
    return { value: await collect(), warning: null };
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : "unknown collection error";
    return {
      value: fallback,
      warning: {
        code: `${prefix}_unavailable`,
        message: `Could not collect ${label}: ${detail}`,
      },
    };
  }
}

function clampPositive(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isInteger(value) || value < 1) {
    return fallback;
  }
  return value;
}

function clampNonNegative(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isInteger(value) || value < 0) {
    return fallback;
  }
  return value;
}

/**
 * Coordinates GitHub collection and normalization into a repository snapshot.
 *
 * Failures in optional collections (languages, commits, contributors, tree)
 * become `collectionWarnings` instead of failing the whole snapshot. Failures
 * in repository metadata are fatal because the snapshot would have no identity.
 *
 * Snapshots with warnings or truncation are never cached, so partial data is
 * not served as a complete cached result.
 */
export class GitHubIngestion {
  private readonly client: GitHubClient;
  private readonly cacheTtlMs: number;
  private readonly commitLimit: number;
  private readonly maxCommitPages: number;
  private readonly contributorsLimit: number;
  private readonly maxTreeEntries: number;
  private readonly maxSnapshotEntries: number;
  private readonly now: () => number;
  private readonly cache = new Map<string, CachedSnapshot>();
  private readonly inFlight = new Map<
    string,
    Promise<RepositorySnapshotDTO>
  >();

  constructor(options: GitHubIngestionOptions) {
    this.client = options.client;
    this.cacheTtlMs = clampNonNegative(options.cacheTtlMs, 60_000);
    this.commitLimit = clampPositive(options.commitLimit, 30);
    this.maxCommitPages = clampPositive(options.maxCommitPages, 2);
    this.contributorsLimit = clampPositive(options.contributorsLimit, 30);
    this.maxTreeEntries = clampPositive(options.maxTreeEntries, 5_000);
    this.maxSnapshotEntries = clampPositive(options.maxSnapshotEntries, 50);
    this.now = options.now ?? (() => Date.now());
  }

  get apiBaseUrl(): string {
    return this.client.apiBaseUrl;
  }

  get apiVersion(): string {
    return this.client.apiVersion;
  }

  clearCache(): void {
    this.cache.clear();
    this.client.clearCache();
  }

  async analyze(ref: RepositoryRef): Promise<RepositorySnapshotDTO> {
    const key = ref.fullName.toLowerCase();
    const cached = this.cache.get(key);
    if (
      cached !== undefined &&
      this.cacheTtlMs > 0 &&
      this.now() - cached.storedAt < this.cacheTtlMs
    ) {
      return cached.snapshot;
    }

    const existing = this.inFlight.get(key);
    if (existing !== undefined) return existing;

    const promise = this.collect(ref);
    this.inFlight.set(key, promise);

    try {
      const snapshot = await promise;
      if (
        this.cacheTtlMs > 0 &&
        snapshot.collectionWarnings.length === 0 &&
        !snapshot.fileTree.truncated
      ) {
        this.storeSnapshot(key, snapshot);
      }
      return snapshot;
    } finally {
      this.inFlight.delete(key);
    }
  }

  private storeSnapshot(key: string, snapshot: RepositorySnapshotDTO): void {
    if (this.cache.size >= this.maxSnapshotEntries) {
      let oldestKey: string | null = null;
      let oldestAt = Number.POSITIVE_INFINITY;
      for (const [entryKey, entry] of this.cache) {
        if (entry.storedAt < oldestAt) {
          oldestAt = entry.storedAt;
          oldestKey = entryKey;
        }
      }
      if (oldestKey !== null) this.cache.delete(oldestKey);
    }
    this.cache.set(key, { snapshot, storedAt: this.now() });
  }

  private async collect(
    ref: RepositoryRef,
  ): Promise<RepositorySnapshotDTO> {
    const repository = await fetchRepository(this.client, ref);
    const branch = repository.defaultBranch;

    const treeTask: Promise<SafeResult<FileTreeDTO>> =
      branch === null
        ? Promise.resolve({
            value: EMPTY_TREE,
            warning: {
              code: "tree_unavailable",
              message:
                "Could not collect the file tree: the default branch is unknown.",
            },
          })
        : collectSafely(
            "tree",
            "the file tree",
            () =>
              fetchFileTree(
                this.client,
                ref,
                branch,
                this.maxTreeEntries,
              ),
            EMPTY_TREE,
          );

    const [languagesTask, commitsTask, contributorsTask, treeResult] =
      await Promise.all([
        collectSafely(
          "languages",
          "language statistics",
          () => fetchLanguages(this.client, ref),
          EMPTY_LANGUAGES,
        ),
        collectSafely(
          "commits",
          "recent commits",
          () =>
            fetchRecentCommits(this.client, ref, {
              limit: this.commitLimit,
              maxPages: this.maxCommitPages,
            }),
          emptyCommitCollection(),
        ),
        collectSafely(
          "contributors",
          "contributors",
          () =>
            fetchContributors(this.client, ref, {
              limit: this.contributorsLimit,
            }),
          emptyContributorCollection(),
        ),
        treeTask,
      ]);

    const warnings: CollectionWarningDTO[] = [];
    if (languagesTask.warning) warnings.push(languagesTask.warning);
    if (commitsTask.warning) warnings.push(commitsTask.warning);
    if (contributorsTask.warning) warnings.push(contributorsTask.warning);
    if (treeResult.warning) warnings.push(treeResult.warning);

    if (commitsTask.value.truncated) {
      warnings.push({
        code: "commits_truncated",
        message:
          "Additional commits exist beyond the configured collection limit.",
      });
    }
    if (contributorsTask.value.truncated) {
      warnings.push({
        code: "contributors_truncated",
        message:
          "Additional contributors exist beyond the configured collection limit.",
      });
    }
    if (treeResult.value.truncatedReason === "github") {
      warnings.push({
        code: "tree_truncated",
        message: "GitHub truncated the recursive tree response.",
      });
    } else if (treeResult.value.truncatedReason === "entry_limit") {
      warnings.push({
        code: "tree_entry_limit",
        message: `The file tree was capped at ${this.maxTreeEntries} entries.`,
      });
    }

    return {
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      analyzedAt: new Date(this.now()).toISOString(),
      source: {
        provider: "github",
        apiBaseUrl: this.client.apiBaseUrl,
        apiVersion: this.client.apiVersion,
      },
      repository,
      languages: languagesTask.value,
      commits: commitsTask.value.commits,
      contributors: contributorsTask.value.contributors,
      fileTree: treeResult.value,
      indicators: computeProjectIndicators(treeResult.value.entries),
      collectionWarnings: warnings,
    };
  }
}
