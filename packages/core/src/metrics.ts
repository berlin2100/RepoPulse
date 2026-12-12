import type {
  CommitDTO,
  ContributorDTO,
  FileTreeEntryDTO,
  RepositoryDTO,
  RepositorySnapshotDTO,
} from "@repopulse/shared";
import {
  resolveMetricOptions,
  type MetricOptions,
  type ResolvedMetricOptions,
} from "./options";
import {
  DAY_MS,
  daysBetween,
  parseTimestamp,
  roundTwo,
} from "./time";
import {
  detectCoverageConfigFiles,
  detectDocumentationEvidence,
  detectGithubWorkflows,
  detectLintConfigFiles,
  detectOtherCiFiles,
  detectTestConfigFiles,
  detectTestFiles,
  detectTypecheckConfigFiles,
} from "./tree-evidence";

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function maxOrNull(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let max = values[0] ?? Number.NEGATIVE_INFINITY;
  for (const value of values) if (value > max) max = value;
  return max;
}

function minOrNull(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let min = values[0] ?? Number.POSITIVE_INFINITY;
  for (const value of values) if (value < min) min = value;
  return min;
}

function nonEmpty(value: string | null): boolean {
  return value !== null && value.trim().length > 0;
}

export interface CommitMetrics {
  hasCommitData: boolean;
  collectedCommitCount: number;
  datedCommitCount: number;
  newestCommitDate: string | null;
  newestCommitAgeDays: number | null;
  oldestCommitAgeDays: number | null;
  historySpanDays: number | null;
  recentCommitCount: number;
  midCommitCount: number;
  longCommitCount: number;
  activeWeeks: number;
  consistencyWindowWeeks: number;
  truncated: boolean;
}

export interface MaintenanceMetrics {
  archived: boolean;
  disabled: boolean | null;
  hasDefaultBranch: boolean;
  pushedAt: string | null;
  updatedAt: string | null;
  pushedAgeDays: number | null;
  updatedAgeDays: number | null;
  createdAgeDays: number | null;
  stale: boolean;
  openIssuesCount: number | null;
}

export interface DocumentationMetrics {
  treeAvailable: boolean;
  treeTruncated: boolean;
  readmePresent: boolean;
  readmeFiles: string[];
  licensePresent: boolean;
  licenseFiles: string[];
  contributionGuides: string[];
  changelogs: string[];
  securityPolicies: string[];
  codeOfConducts: string[];
  documentationDirectories: string[];
  descriptionPresent: boolean;
  homepagePresent: boolean;
}

export interface TestingMetrics {
  treeAvailable: boolean;
  treeTruncated: boolean;
  testFiles: string[];
  testDirectories: string[];
  testConfigFiles: string[];
  githubWorkflows: string[];
  otherCiFiles: string[];
  coverageConfigFiles: string[];
  lintConfigFiles: string[];
  typecheckConfigFiles: string[];
}

export interface CommunityMetrics {
  hasContributorData: boolean;
  contributorCount: number;
  totalContributions: number;
  topContributorShare: number | null;
  activeContributors: number;
  truncated: boolean;
  stars: number | null;
  forks: number | null;
  watchers: number | null;
}

/**
 * Raw, deterministic observations extracted from a snapshot.
 *
 * Metrics never encode a quality judgment; the scoring package turns these
 * observations into weighted factor scores.
 */
export interface RepositoryMetrics {
  analyzedAt: string;
  analyzedAtMs: number;
  nowMs: number;
  repository: RepositoryDTO;
  commit: CommitMetrics;
  maintenance: MaintenanceMetrics;
  documentation: DocumentationMetrics;
  testing: TestingMetrics;
  community: CommunityMetrics;
  warningCodes: string[];
  window: ResolvedMetricOptions;
}

function ageDays(
  nowMs: number,
  timestamp: string | null,
): number | null {
  const parsed = parseTimestamp(timestamp);
  if (parsed === null) return null;
  return roundTwo(daysBetween(nowMs, parsed));
}

function extractCommitMetrics(
  commits: readonly CommitDTO[],
  warningCodes: readonly string[],
  window: ResolvedMetricOptions,
  nowMs: number,
): CommitMetrics {
  const timestamps: number[] = [];
  let newestCommitDate: string | null = null;
  let newestMs: number | null = null;

  for (const commit of commits) {
    const parsed = parseTimestamp(commit.date);
    if (parsed === null) continue;
    timestamps.push(parsed);
    if (newestMs === null || parsed > newestMs) {
      newestMs = parsed;
      newestCommitDate = commit.date;
    }
  }

  const datedCount = timestamps.length;
  const newest = maxOrNull(timestamps);
  const oldest = minOrNull(timestamps);

  let recentCommitCount = 0;
  let midCommitCount = 0;
  let longCommitCount = 0;
  const weekBuckets = new Set<number>();
  const consistencyMs = window.consistencyWindowDays * DAY_MS;

  for (const timestamp of timestamps) {
    const ageMs = Math.max(0, nowMs - timestamp);
    if (ageMs <= window.recentWindowDays * DAY_MS) recentCommitCount += 1;
    if (ageMs <= window.midWindowDays * DAY_MS) midCommitCount += 1;
    if (ageMs <= window.longWindowDays * DAY_MS) longCommitCount += 1;
    if (ageMs <= consistencyMs) {
      weekBuckets.add(Math.floor(ageMs / (7 * DAY_MS)));
    }
  }

  return {
    hasCommitData: datedCount > 0,
    collectedCommitCount: commits.length,
    datedCommitCount: datedCount,
    newestCommitDate,
    newestCommitAgeDays:
      newest === null ? null : roundTwo(daysBetween(nowMs, newest)),
    oldestCommitAgeDays:
      oldest === null ? null : roundTwo(daysBetween(nowMs, oldest)),
    historySpanDays:
      newest === null || oldest === null
        ? null
        : roundTwo(daysBetween(newest, oldest)),
    recentCommitCount,
    midCommitCount,
    longCommitCount,
    activeWeeks: weekBuckets.size,
    consistencyWindowWeeks: Math.max(
      1,
      Math.floor(window.consistencyWindowDays / 7),
    ),
    truncated: warningCodes.includes("commits_truncated"),
  };
}

function extractMaintenanceMetrics(
  repository: RepositoryDTO,
  window: ResolvedMetricOptions,
  nowMs: number,
): MaintenanceMetrics {
  const pushedAgeDays = ageDays(nowMs, repository.pushedAt);
  const updatedAgeDays = ageDays(nowMs, repository.updatedAt);
  const archived = repository.archived === true;
  const pushedAge = pushedAgeDays;
  const stale =
    !archived &&
    pushedAge !== null &&
    pushedAge > window.staleAfterDays;

  return {
    archived,
    disabled: repository.disabled,
    hasDefaultBranch: nonEmpty(repository.defaultBranch),
    pushedAt: repository.pushedAt,
    updatedAt: repository.updatedAt,
    pushedAgeDays,
    updatedAgeDays,
    createdAgeDays: ageDays(nowMs, repository.createdAt),
    stale,
    openIssuesCount: repository.openIssuesCount,
  };
}

function extractDocumentationMetrics(
  snapshot: RepositorySnapshotDTO,
  treeAvailable: boolean,
  treeTruncated: boolean,
): DocumentationMetrics {
  const entries = snapshot.fileTree.entries;
  const detected = detectDocumentationEvidence(entries);
  const readmeFiles = uniqueSorted([
    ...snapshot.indicators.readme.files,
    ...detectRootFiles(entries, /^readme(?:\.[a-z0-9]+)?$/i),
  ]);
  const licenseFiles = uniqueSorted([
    ...snapshot.indicators.license.files,
    ...detectRootFiles(
      entries,
      /^(?:license|licence|copying)(?:\.[a-z0-9]+)?$/i,
    ),
  ]);

  return {
    treeAvailable,
    treeTruncated,
    readmePresent:
      snapshot.indicators.readme.present || readmeFiles.length > 0,
    readmeFiles,
    licensePresent:
      snapshot.indicators.license.present || licenseFiles.length > 0,
    licenseFiles,
    contributionGuides: detected.contributionGuides,
    changelogs: detected.changelogs,
    securityPolicies: detected.securityPolicies,
    codeOfConducts: detected.codeOfConducts,
    documentationDirectories: detected.documentationDirectories,
    descriptionPresent: nonEmpty(snapshot.repository.description),
    homepagePresent: nonEmpty(snapshot.repository.homepage),
  };
}

function detectRootFiles(
  entries: readonly FileTreeEntryDTO[],
  pattern: RegExp,
): string[] {
  return entries
    .filter(
      (entry) =>
        entry.type === "blob" &&
        !entry.path.includes("/") &&
        pattern.test(entry.path),
    )
    .map((entry) => entry.path);
}

function extractTestingMetrics(
  snapshot: RepositorySnapshotDTO,
  treeAvailable: boolean,
  treeTruncated: boolean,
): TestingMetrics {
  const entries = snapshot.fileTree.entries;
  const githubWorkflows = uniqueSorted([
    ...snapshot.indicators.githubActions.workflowFiles,
    ...detectGithubWorkflows(entries),
  ]);

  return {
    treeAvailable,
    treeTruncated,
    testFiles: detectTestFiles(entries),
    testDirectories: uniqueSorted(snapshot.indicators.testDirectories),
    testConfigFiles: detectTestConfigFiles(entries),
    githubWorkflows,
    otherCiFiles: detectOtherCiFiles(entries),
    coverageConfigFiles: detectCoverageConfigFiles(entries),
    lintConfigFiles: detectLintConfigFiles(entries),
    typecheckConfigFiles: detectTypecheckConfigFiles(entries),
  };
}

function dedupeContributors(
  contributors: readonly ContributorDTO[],
): ContributorDTO[] {
  const byUsername = new Map<string, ContributorDTO>();
  for (const contributor of contributors) {
    const key = contributor.username.trim().toLowerCase();
    if (key.length === 0) continue;
    const existing = byUsername.get(key);
    if (existing === undefined) {
      byUsername.set(key, contributor);
      continue;
    }
    if (contributor.contributions > existing.contributions) {
      byUsername.set(key, contributor);
    }
  }
  return [...byUsername.values()];
}

function extractCommunityMetrics(
  snapshot: RepositorySnapshotDTO,
  warningCodes: readonly string[],
): CommunityMetrics {
  const contributors = dedupeContributors(snapshot.contributors);
  const contributorCount = contributors.length;
  const totalContributions = contributors.reduce(
    (sum, contributor) =>
      sum + Math.max(0, Number.isFinite(contributor.contributions) ? contributor.contributions : 0),
    0,
  );

  let topContributorShare: number | null = null;
  if (contributorCount > 0 && totalContributions > 0) {
    let top = 0;
    for (const contributor of contributors) {
      if (contributor.contributions > top) top = contributor.contributions;
    }
    topContributorShare = roundTwo(top / totalContributions);
  } else if (contributorCount > 0) {
    topContributorShare = roundTwo(1 / contributorCount);
  }

  return {
    hasContributorData: contributorCount > 0,
    contributorCount,
    totalContributions,
    topContributorShare,
    activeContributors: contributors.filter(
      (contributor) => contributor.contributions >= 5,
    ).length,
    truncated: warningCodes.includes("contributors_truncated"),
    stars: snapshot.repository.stargazersCount,
    forks: snapshot.repository.forksCount,
    watchers: snapshot.repository.watchersCount,
  };
}

/**
 * Extract every deterministic metric the scoring model needs from a snapshot.
 *
 * `options.now` is optional. When omitted, the snapshot's `analyzedAt` value is
 * used so scoring the same snapshot twice yields identical results.
 */
export function extractRepositoryMetrics(
  snapshot: RepositorySnapshotDTO,
  options: MetricOptions = {},
): RepositoryMetrics {
  const window = resolveMetricOptions(options);
  const analyzedAtMs = parseTimestamp(snapshot.analyzedAt) ?? 0;
  const nowMs = options.now ?? analyzedAtMs;
  const warningCodes = snapshot.collectionWarnings.map(
    (warning) => warning.code,
  );

  const treeUnavailable = warningCodes.includes("tree_unavailable");
  const hasTreeEntries =
    snapshot.fileTree.entries.length > 0 || snapshot.fileTree.count > 0;
  const treeAvailable = !treeUnavailable && hasTreeEntries;
  const treeTruncated = snapshot.fileTree.truncated;

  return {
    analyzedAt: snapshot.analyzedAt,
    analyzedAtMs,
    nowMs,
    repository: snapshot.repository,
    commit: extractCommitMetrics(
      snapshot.commits,
      warningCodes,
      window,
      nowMs,
    ),
    maintenance: extractMaintenanceMetrics(
      snapshot.repository,
      window,
      nowMs,
    ),
    documentation: extractDocumentationMetrics(
      snapshot,
      treeAvailable,
      treeTruncated,
    ),
    testing: extractTestingMetrics(snapshot, treeAvailable, treeTruncated),
    community: extractCommunityMetrics(snapshot, warningCodes),
    warningCodes,
    window,
  };
}
