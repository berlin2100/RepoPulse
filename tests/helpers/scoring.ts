import type {
  CommitDTO,
  ContributorDTO,
  FileTreeEntryDTO,
  ProjectIndicatorsDTO,
  RepositorySnapshotDTO,
} from "@repopulse/shared";
import { buildSnapshot } from "./github";

export const ANALYZED_AT = "2026-12-09T00:00:00.000Z";
const DAY_MS = 86_400_000;

export function daysBefore(days: number): string {
  return new Date(Date.parse(ANALYZED_AT) - days * DAY_MS).toISOString();
}

export function makeCommit(
  daysAgo: number,
  index = 0,
  suffix = "aaaaaaaa",
): CommitDTO {
  const date = daysBefore(daysAgo);
  const sha = `${suffix}${String(index).padStart(4, "0")}`;
  return {
    sha,
    message: `test commit ${index}`,
    author: {
      name: "Test Author",
      email: "author@example.com",
      login: "author",
      avatarUrl: null,
    },
    committer: {
      name: "Test Author",
      email: "author@example.com",
      login: "author",
      avatarUrl: null,
    },
    date,
    url: `https://api.github.com/repos/acme/demo/commits/${sha}`,
    htmlUrl: `https://github.com/acme/demo/commit/${sha}`,
  };
}

export function makeContributor(
  index: number,
  contributions: number,
): ContributorDTO {
  return {
    username: `contributor-${index}`,
    profileUrl: `https://github.com/contributor-${index}`,
    contributions,
    avatarUrl: null,
    type: "User",
  };
}

export function entry(
  path: string,
  type: FileTreeEntryDTO["type"] = "blob",
): FileTreeEntryDTO {
  return {
    path,
    type,
    size: type === "blob" ? 100 : null,
    sha: `sha-${path}`,
    url: null,
  };
}

export function entries(paths: readonly string[]): FileTreeEntryDTO[] {
  return paths.map((path) => entry(path));
}

export const PERFECT_INDICATORS: ProjectIndicatorsDTO = {
  readme: { present: true, files: ["README.md"] },
  license: { present: true, files: ["LICENSE"] },
  packageJson: true,
  tsconfig: true,
  testDirectories: ["tests"],
  githubActions: {
    present: true,
    files: [".github/workflows/ci.yml"],
    workflowFiles: [".github/workflows/ci.yml"],
  },
  configFiles: [".eslintrc.json", "tsconfig.json"],
};

export const PERFECT_TREE = [
  "README.md",
  "LICENSE",
  "CONTRIBUTING.md",
  "CHANGELOG.md",
  "SECURITY.md",
  "CODE_OF_CONDUCT.md",
  "docs/guide.md",
  "tests/example.test.ts",
  "jest.config.js",
  ".github/workflows/ci.yml",
  ".gitlab-ci.yml",
  ".nycrc",
  ".eslintrc.json",
  "tsconfig.json",
  "src/index.ts",
] as const;

export function denseCommits(): CommitDTO[] {
  const ages = [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 22, 29, 36, 43, 50, 57, 64,
    71, 78,
  ];
  return ages.map((days, index) => makeCommit(days, index));
}

/** A snapshot that should score near the top of the model. */
export function perfectSnapshot(): RepositorySnapshotDTO {
  return buildSnapshot({
    analyzedAt: ANALYZED_AT,
    repository: {
      description: "A well documented example repository.",
      homepage: "https://example.com/demo",
      pushedAt: daysBefore(1),
      updatedAt: daysBefore(1),
      defaultBranch: "main",
      archived: false,
      disabled: false,
      stargazersCount: 5000,
      forksCount: 500,
    },
    commits: denseCommits(),
    contributors: Array.from({ length: 10 }, (_, index) =>
      makeContributor(index, 10),
    ),
    fileTree: {
      entries: entries(PERFECT_TREE),
      count: PERFECT_TREE.length,
      truncated: false,
      truncatedReason: null,
    },
    indicators: PERFECT_INDICATORS,
  });
}

/** A snapshot where no factor has enough evidence to be available. */
export function zeroFactorSnapshot(): RepositorySnapshotDTO {
  return buildSnapshot({
    analyzedAt: ANALYZED_AT,
    repository: {
      description: null,
      homepage: null,
      pushedAt: null,
      updatedAt: null,
      defaultBranch: null,
      archived: false,
      disabled: null,
      stargazersCount: null,
      forksCount: null,
    },
    commits: [],
    contributors: [],
    fileTree: {
      entries: [],
      count: 0,
      truncated: false,
      truncatedReason: null,
    },
    indicators: {
      readme: { present: false, files: [] },
      license: { present: false, files: [] },
      packageJson: false,
      tsconfig: false,
      testDirectories: [],
      githubActions: {
        present: false,
        files: [],
        workflowFiles: [],
      },
      configFiles: [],
    },
  });
}
