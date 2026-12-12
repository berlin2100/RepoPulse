import {
  SNAPSHOT_SCHEMA_VERSION,
  type CollectionWarningDTO,
  type CommitDTO,
  type ContributorDTO,
  type FileTreeDTO,
  type LanguageStatsDTO,
  type ProjectIndicatorsDTO,
  type RepositoryDTO,
  type RepositorySnapshotDTO,
} from "@repopulse/shared";
import type { FetchLike } from "@repopulse/github";

import commitsFixture from "../fixtures/github/commits.json";
import contributorsFixture from "../fixtures/github/contributors.json";
import languagesFixture from "../fixtures/github/languages.json";
import repositoryFixture from "../fixtures/github/repository.json";
import treeFixture from "../fixtures/github/tree.json";

export { commitsFixture, contributorsFixture, languagesFixture, repositoryFixture, treeFixture };

export interface RecordedRequest {
  url: URL;
  headers: Headers;
}

export type RouteHandler = (
  request: RecordedRequest,
) => Response | Promise<Response>;

export interface FetchMock {
  fetch: FetchLike;
  calls: RecordedRequest[];
}

/**
 * Build an injectable fetch that records every request. Routing is explicit so
 * tests never depend on the network.
 */
export function createFetchMock(handler: RouteHandler): FetchMock {
  const calls: RecordedRequest[] = [];
  return {
    calls,
    fetch: async (input, init) => {
      const request: RecordedRequest = {
        url: new URL(input),
        headers: new Headers(init?.headers),
      };
      calls.push(request);
      return await handler(request);
    },
  };
}

export function jsonResponse(
  body: unknown,
  options: { status?: number; headers?: Record<string, string> } = {},
): Response {
  return new Response(JSON.stringify(body), {
    status: options.status ?? 200,
    headers: {
      "content-type": "application/json",
      ...options.headers,
    },
  });
}

export function textResponse(
  body: string,
  options: { status?: number; headers?: Record<string, string> } = {},
): Response {
  return new Response(body, {
    status: options.status ?? 200,
    headers: {
      "content-type": "application/json",
      ...options.headers,
    },
  });
}

export function statusResponse(status: number, headers: Record<string, string> = {}): Response {
  const nullBody = status === 204 || status === 205 || status === 304;
  return new Response(nullBody ? null : "{}", {
    status,
    headers: {
      "content-type": "application/json",
      ...headers,
    },
  });
}

export const DEFAULT_INDICATORS: ProjectIndicatorsDTO = {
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
  configFiles: [".eslintrc.json"],
};

export function buildRepository(
  overrides: Partial<RepositoryDTO> = {},
): RepositoryDTO {
  return {
    id: 424242,
    name: "demo",
    fullName: "acme/demo",
    description: "Fixture repository for RepoPulse tests",
    htmlUrl: "https://github.com/acme/demo",
    homepage: null,
    createdAt: "2020-01-02T03:04:05.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    pushedAt: "2026-12-08T12:00:00.000Z",
    defaultBranch: "main",
    stargazersCount: 1234,
    watchersCount: 50,
    forksCount: 42,
    openIssuesCount: 7,
    sizeKb: 512,
    visibility: "public",
    archived: false,
    disabled: false,
    license: {
      key: "mit",
      name: "MIT License",
      spdxId: "MIT",
      url: "https://api.github.com/licenses/mit",
    },
    topics: ["typescript", "tooling"],
    ...overrides,
  };
}

export function buildLanguages(
  overrides: Partial<LanguageStatsDTO> = {},
): LanguageStatsDTO {
  return {
    totalBytes: 10_000,
    mainLanguage: "TypeScript",
    languages: [
      { name: "TypeScript", bytes: 8000, percentage: 80 },
      { name: "CSS", bytes: 1500, percentage: 15 },
      { name: "Shell", bytes: 500, percentage: 5 },
    ],
    ...overrides,
  };
}

export function buildFileTree(
  overrides: Partial<FileTreeDTO> = {},
): FileTreeDTO {
  return {
    sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    entries: [
      {
        path: "README.md",
        type: "blob",
        size: 1200,
        sha: "b1",
        url: "https://api.github.com/repos/acme/demo/git/blobs/b1",
      },
      {
        path: "src/index.ts",
        type: "blob",
        size: 4200,
        sha: "b7",
        url: "https://api.github.com/repos/acme/demo/git/blobs/b7",
      },
    ],
    count: 2,
    truncated: false,
    truncatedReason: null,
    ...overrides,
  };
}

export function buildSnapshot(
  overrides: {
    repository?: Partial<RepositoryDTO>;
    languages?: Partial<LanguageStatsDTO>;
    commits?: CommitDTO[];
    contributors?: ContributorDTO[];
    fileTree?: Partial<FileTreeDTO>;
    indicators?: ProjectIndicatorsDTO;
    collectionWarnings?: CollectionWarningDTO[];
    analyzedAt?: string;
  } = {},
): RepositorySnapshotDTO {
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    analyzedAt: overrides.analyzedAt ?? "2026-12-09T00:00:00.000Z",
    source: {
      provider: "github",
      apiBaseUrl: "https://api.github.com",
      apiVersion: "2022-11-28",
    },
    repository: buildRepository(overrides.repository),
    languages: buildLanguages(overrides.languages),
    commits: overrides.commits ?? [
      {
        sha: "1111111111111111111111111111111111111111",
        message: "feat: add ingestion engine",
        author: {
          name: "Ada Lovelace",
          email: "ada@example.com",
          login: "ada",
          avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
        },
        committer: {
          name: "Ada Lovelace",
          email: "ada@example.com",
          login: "ada",
          avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
        },
        date: "2026-12-08T12:00:00.000Z",
        url: "https://api.github.com/repos/acme/demo/commits/1111111111111111111111111111111111111111",
        htmlUrl:
          "https://github.com/acme/demo/commit/1111111111111111111111111111111111111111",
      },
    ],
    contributors: overrides.contributors ?? [
      {
        username: "ada",
        profileUrl: "https://github.com/ada",
        contributions: 120,
        avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
        type: "User",
      },
    ],
    fileTree: buildFileTree(overrides.fileTree),
    indicators: overrides.indicators ?? DEFAULT_INDICATORS,
    collectionWarnings: overrides.collectionWarnings ?? [],
  };
}
