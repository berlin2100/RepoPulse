import { describe, expect, test } from "bun:test";
import {
  createGitHubIngestionFromEnv,
  GitHubClient,
  GitHubError,
  GitHubIngestion,
  GitHubNotFoundError,
  parseRepositoryInput,
} from "@repopulse/github";
import {
  commitsFixture,
  contributorsFixture,
  createFetchMock,
  jsonResponse,
  languagesFixture,
  repositoryFixture,
  statusResponse,
  treeFixture,
  type FetchMock,
  type RecordedRequest,
} from "./helpers/github";

const FIXED_NOW = 1_767_225_600_000; // 2026-01-01T00:00:00.000Z

type Endpoint = "repository" | "languages" | "commits" | "contributors" | "tree";
type Overrides = Partial<Record<Endpoint, (request: RecordedRequest) => Response>>;

function snapshotFetch(overrides: Overrides = {}): FetchMock {
  return createFetchMock((request) => {
    const path = request.url.pathname;
    if (path === "/repos/acme/demo") {
      return (
        overrides.repository?.(request) ?? jsonResponse(repositoryFixture)
      );
    }
    if (path === "/repos/acme/demo/languages") {
      return overrides.languages?.(request) ?? jsonResponse(languagesFixture);
    }
    if (path === "/repos/acme/demo/commits") {
      return overrides.commits?.(request) ?? jsonResponse(commitsFixture);
    }
    if (path === "/repos/acme/demo/contributors") {
      return (
        overrides.contributors?.(request) ??
        jsonResponse(contributorsFixture)
      );
    }
    if (path === "/repos/acme/demo/git/trees/main") {
      return overrides.tree?.(request) ?? jsonResponse(treeFixture);
    }
    return statusResponse(404);
  });
}

function createIngestion(
  mock: FetchMock,
  options: {
    cacheTtlMs?: number;
    commitLimit?: number;
    maxCommitPages?: number;
    contributorsLimit?: number;
    maxTreeEntries?: number;
  } = {},
): GitHubIngestion {
  const client = new GitHubClient({
    fetch: mock.fetch,
    maxRetries: 0,
    cacheTtlMs: 0,
    sleep: async () => {},
  });
  return new GitHubIngestion({
    client,
    now: () => FIXED_NOW,
    cacheTtlMs: options.cacheTtlMs ?? 60_000,
    commitLimit: options.commitLimit ?? 30,
    maxCommitPages: options.maxCommitPages ?? 2,
    contributorsLimit: options.contributorsLimit ?? 30,
    maxTreeEntries: options.maxTreeEntries ?? 5000,
  });
}

describe("GitHubIngestion — complete snapshot", () => {
  test("collects and normalizes every module", async () => {
    const mock = snapshotFetch();
    const ingestion = createIngestion(mock);

    const snapshot = await ingestion.analyze(
      parseRepositoryInput("acme/demo"),
    );

    expect(snapshot.schemaVersion).toBe("1.0");
    expect(snapshot.analyzedAt).toBe(new Date(FIXED_NOW).toISOString());
    expect(snapshot.source).toEqual({
      provider: "github",
      apiBaseUrl: "https://api.github.com",
      apiVersion: "2022-11-28",
    });
    expect(snapshot.repository.fullName).toBe("acme/demo");
    expect(snapshot.languages.mainLanguage).toBe("TypeScript");
    expect(snapshot.commits).toHaveLength(2);
    expect(snapshot.contributors).toHaveLength(3);
    expect(snapshot.fileTree.count).toBe(11);
    expect(snapshot.indicators.readme.present).toBe(true);
    expect(snapshot.indicators.license.present).toBe(true);
    expect(snapshot.collectionWarnings).toEqual([]);
    expect(mock.calls).toHaveLength(5);
  });

  test("serves a complete snapshot from cache", async () => {
    const mock = snapshotFetch();
    const ingestion = createIngestion(mock);
    const ref = parseRepositoryInput("acme/demo");

    const first = await ingestion.analyze(ref);
    const second = await ingestion.analyze(ref);

    expect(second).toBe(first);
    expect(mock.calls).toHaveLength(5);
  });

  test("deduplicates simultaneous analyses of the same repository", async () => {
    const mock = snapshotFetch();
    const ingestion = createIngestion(mock);
    const ref = parseRepositoryInput("acme/demo");

    const [first, second] = await Promise.all([
      ingestion.analyze(ref),
      ingestion.analyze(ref),
    ]);

    expect(first).toBe(second);
    expect(mock.calls).toHaveLength(5);
  });

  test("does not cache snapshots with warnings", async () => {
    const mock = snapshotFetch({
      languages: () => statusResponse(500),
    });
    const ingestion = createIngestion(mock);
    const ref = parseRepositoryInput("acme/demo");

    const first = await ingestion.analyze(ref);
    expect(first.languages.mainLanguage).toBeNull();
    expect(first.collectionWarnings.map((warning) => warning.code)).toEqual([
      "languages_unavailable",
    ]);

    await ingestion.analyze(ref);
    expect(mock.calls).toHaveLength(10);
  });

  test("does not cache snapshots with a truncated tree", async () => {
    const mock = snapshotFetch({
      tree: () => jsonResponse({ ...treeFixture, truncated: true }),
    });
    const ingestion = createIngestion(mock);
    const ref = parseRepositoryInput("acme/demo");

    const first = await ingestion.analyze(ref);
    expect(first.fileTree.truncated).toBe(true);
    expect(first.collectionWarnings.map((warning) => warning.code)).toEqual([
      "tree_truncated",
    ]);

    await ingestion.analyze(ref);
    expect(mock.calls).toHaveLength(10);
  });
});

describe("GitHubIngestion — warnings", () => {
  test("turns optional collection failures into warnings", async () => {
    const mock = snapshotFetch({
      languages: () => statusResponse(500),
      commits: () => statusResponse(500),
      contributors: () => statusResponse(500),
      tree: () => statusResponse(500),
    });
    const ingestion = createIngestion(mock);

    const snapshot = await ingestion.analyze(
      parseRepositoryInput("acme/demo"),
    );

    expect(snapshot.repository.fullName).toBe("acme/demo");
    expect(snapshot.languages.languages).toEqual([]);
    expect(snapshot.commits).toEqual([]);
    expect(snapshot.contributors).toEqual([]);
    expect(snapshot.fileTree.entries).toEqual([]);
    expect(snapshot.collectionWarnings.map((warning) => warning.code)).toEqual(
      [
        "languages_unavailable",
        "commits_unavailable",
        "contributors_unavailable",
        "tree_unavailable",
      ],
    );
  });

  test("warns when the default branch is unknown", async () => {
    const mock = snapshotFetch({
      repository: () =>
        jsonResponse({ ...repositoryFixture, default_branch: null }),
    });
    const ingestion = createIngestion(mock);

    const snapshot = await ingestion.analyze(
      parseRepositoryInput("acme/demo"),
    );

    expect(snapshot.fileTree.count).toBe(0);
    expect(snapshot.collectionWarnings.map((warning) => warning.code)).toEqual(
      ["tree_unavailable"],
    );
    expect(mock.calls).toHaveLength(4);
  });

  test("warns when commits are truncated by the page budget", async () => {
    const mock = snapshotFetch({
      commits: () =>
        jsonResponse(commitsFixture, {
          headers: {
            link: '<https://api.github.com/repos/acme/demo/commits?page=2>; rel="next"',
          },
        }),
    });
    const ingestion = createIngestion(mock, { maxCommitPages: 1 });

    const snapshot = await ingestion.analyze(
      parseRepositoryInput("acme/demo"),
    );

    expect(snapshot.commits).toHaveLength(2);
    expect(snapshot.collectionWarnings.map((warning) => warning.code)).toContain(
      "commits_truncated",
    );
  });

  test("warns when contributors are truncated", async () => {
    const mock = snapshotFetch({
      contributors: () =>
        jsonResponse(contributorsFixture, {
          headers: {
            link: '<https://api.github.com/repos/acme/demo/contributors?page=2>; rel="next"',
          },
        }),
    });
    const ingestion = createIngestion(mock);

    const snapshot = await ingestion.analyze(
      parseRepositoryInput("acme/demo"),
    );

    expect(snapshot.collectionWarnings.map((warning) => warning.code)).toEqual([
      "contributors_truncated",
    ]);
  });

  test("warns when the local tree entry cap is reached", async () => {
    const mock = snapshotFetch();
    const ingestion = createIngestion(mock, { maxTreeEntries: 5 });

    const snapshot = await ingestion.analyze(
      parseRepositoryInput("acme/demo"),
    );

    expect(snapshot.fileTree.count).toBe(5);
    expect(snapshot.fileTree.truncatedReason).toBe("entry_limit");
    expect(snapshot.collectionWarnings.map((warning) => warning.code)).toEqual([
      "tree_entry_limit",
    ]);
  });

  test("treats an empty contributor list as valid", async () => {
    const mock = snapshotFetch({
      contributors: () => statusResponse(204),
    });
    const ingestion = createIngestion(mock);

    const snapshot = await ingestion.analyze(
      parseRepositoryInput("acme/demo"),
    );

    expect(snapshot.contributors).toEqual([]);
    expect(snapshot.collectionWarnings).toEqual([]);
  });
});

describe("GitHubIngestion — fatal failures", () => {
  test("fails when repository metadata is unavailable", async () => {
    const mock = snapshotFetch({
      repository: () => statusResponse(404),
    });
    const ingestion = createIngestion(mock);

    await expect(
      ingestion.analyze(parseRepositoryInput("acme/missing")),
    ).rejects.toBeInstanceOf(GitHubNotFoundError);
    expect(mock.calls).toHaveLength(1);
  });

  test("fails when repository metadata is invalid", async () => {
    const mock = snapshotFetch({
      repository: () => jsonResponse({ name: "demo" }),
    });
    const ingestion = createIngestion(mock);

    await expect(
      ingestion.analyze(parseRepositoryInput("acme/demo")),
    ).rejects.toMatchObject({ code: "github_invalid_data" });
  });
});

describe("createGitHubIngestionFromEnv", () => {
  test("builds a service with the default GitHub API settings", () => {
    const mock = snapshotFetch();
    const ingestion = createGitHubIngestionFromEnv(
      {},
      { fetch: mock.fetch },
    );

    expect(ingestion.apiBaseUrl).toBe("https://api.github.com");
    expect(ingestion.apiVersion).toBe("2022-11-28");
  });

  test("accepts the documented trailing-slash base URL form", () => {
    const mock = snapshotFetch();
    const ingestion = createGitHubIngestionFromEnv(
      { GITHUB_API_BASE_URL: "https://api.github.com/" },
      { fetch: mock.fetch },
    );
    expect(ingestion.apiBaseUrl).toBe("https://api.github.com");
  });

  test("rejects any other API base URL", () => {
    for (const value of [
      "http://api.github.com",
      "https://example.com",
      "https://api.github.com/v3",
      "https://user:pass@api.github.com",
      "https://api.github.com?x=1",
      "not a url",
    ]) {
      expect(() =>
        createGitHubIngestionFromEnv({ GITHUB_API_BASE_URL: value }),
      ).toThrow(GitHubError);
    }
  });
});
