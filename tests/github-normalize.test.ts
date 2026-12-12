import { describe, expect, test } from "bun:test";
import {
  GitHubInvalidDataError,
  computeProjectIndicators,
  normalizeCommits,
  normalizeContributors,
  normalizeFileTree,
  normalizeLanguages,
  normalizeRepository,
} from "@repopulse/github";
import {
  commitsFixture,
  contributorsFixture,
  languagesFixture,
  repositoryFixture,
  treeFixture,
} from "./helpers/github";

describe("normalizeRepository", () => {
  test("normalizes the repository fixture", () => {
    const repository = normalizeRepository(repositoryFixture);

    expect(repository.id).toBe(424242);
    expect(repository.name).toBe("demo");
    expect(repository.fullName).toBe("acme/demo");
    expect(repository.description).toBe(
      "Fixture repository for RepoPulse tests",
    );
    expect(repository.htmlUrl).toBe("https://github.com/acme/demo");
    expect(repository.homepage).toBeNull();
    expect(repository.createdAt).toBe("2020-01-02T03:04:05.000Z");
    expect(repository.pushedAt).toBe("2026-12-08T12:00:00.000Z");
    expect(repository.defaultBranch).toBe("main");
    expect(repository.stargazersCount).toBe(1234);
    expect(repository.watchersCount).toBe(50);
    expect(repository.forksCount).toBe(42);
    expect(repository.openIssuesCount).toBe(7);
    expect(repository.sizeKb).toBe(512);
    expect(repository.visibility).toBe("public");
    expect(repository.archived).toBe(false);
    expect(repository.disabled).toBe(false);
    expect(repository.license).toEqual({
      key: "mit",
      name: "MIT License",
      spdxId: "MIT",
      url: "https://api.github.com/licenses/mit",
    });
    expect(repository.topics).toEqual(["typescript", "tooling"]);
  });

  test("preserves missing optional fields as null", () => {
    const repository = normalizeRepository({
      id: 1,
      name: "demo",
      full_name: "acme/demo",
      html_url: "https://github.com/acme/demo",
    });

    expect(repository.description).toBeNull();
    expect(repository.homepage).toBeNull();
    expect(repository.createdAt).toBeNull();
    expect(repository.pushedAt).toBeNull();
    expect(repository.defaultBranch).toBeNull();
    expect(repository.stargazersCount).toBeNull();
    expect(repository.license).toBeNull();
    expect(repository.topics).toEqual([]);
  });

  test("rejects invalid dates instead of fabricating them", () => {
    const repository = normalizeRepository({
      id: 1,
      name: "demo",
      full_name: "acme/demo",
      html_url: "https://github.com/acme/demo",
      created_at: "not-a-date",
      updated_at: 123,
    });

    expect(repository.createdAt).toBeNull();
    expect(repository.updatedAt).toBeNull();
  });

  test("deduplicates topics and drops non-strings", () => {
    const repository = normalizeRepository({
      id: 1,
      name: "demo",
      full_name: "acme/demo",
      html_url: "https://github.com/acme/demo",
      topics: ["a", "a", "", 42, "b"],
    });

    expect(repository.topics).toEqual(["a", "b"]);
  });

  test("rejects payloads without required identity fields", () => {
    expect(() => normalizeRepository(null)).toThrow(GitHubInvalidDataError);
    expect(() => normalizeRepository({ name: "demo" })).toThrow(
      GitHubInvalidDataError,
    );
    expect(() =>
      normalizeRepository({
        id: 1,
        full_name: "acme/demo",
        html_url: "https://github.com/acme/demo",
      }),
    ).toThrow(GitHubInvalidDataError);
    expect(() =>
      normalizeRepository({
        id: 1,
        name: "demo",
        html_url: "https://github.com/acme/demo",
      }),
    ).toThrow(GitHubInvalidDataError);
  });
});

describe("normalizeLanguages", () => {
  test("sorts languages and computes percentages", () => {
    const languages = normalizeLanguages(languagesFixture);

    expect(languages.totalBytes).toBe(10_000);
    expect(languages.mainLanguage).toBe("TypeScript");
    expect(languages.languages).toEqual([
      { name: "TypeScript", bytes: 8000, percentage: 80 },
      { name: "CSS", bytes: 1500, percentage: 15 },
      { name: "Shell", bytes: 500, percentage: 5 },
    ]);
  });

  test("handles empty language maps", () => {
    const languages = normalizeLanguages({});
    expect(languages).toEqual({
      totalBytes: 0,
      mainLanguage: null,
      languages: [],
    });
  });

  test("ignores invalid byte counts", () => {
    const languages = normalizeLanguages({
      TypeScript: 100,
      Bad: "many",
      Negative: -5,
      Null: null,
    });
    expect(languages.languages).toEqual([
      { name: "TypeScript", bytes: 100, percentage: 100 },
    ]);
  });

  test("rejects non-object payloads", () => {
    expect(() => normalizeLanguages([])).toThrow(GitHubInvalidDataError);
    expect(() => normalizeLanguages("TypeScript")).toThrow(
      GitHubInvalidDataError,
    );
  });
});

describe("normalizeCommits", () => {
  test("normalizes commit fixtures", () => {
    const commits = normalizeCommits(commitsFixture);

    expect(commits).toHaveLength(2);
    expect(commits[0]).toMatchObject({
      sha: "1111111111111111111111111111111111111111",
      message: "feat: add ingestion engine",
      date: "2026-12-08T12:00:00.000Z",
    });
    expect(commits[0]?.author).toEqual({
      name: "Ada Lovelace",
      email: "ada@example.com",
      login: "ada",
      avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
    });
  });

  test("skips malformed entries and tolerates missing fields", () => {
    const commits = normalizeCommits([
      null,
      { sha: "" },
      { sha: "abc", commit: null, author: null, committer: null },
      {
        sha: "def",
        commit: {
          message: "fix",
          author: { name: "A", email: null, date: "2026-01-01T00:00:00Z" },
          committer: null,
        },
        author: { login: null },
      },
    ]);

    expect(commits).toHaveLength(2);
    expect(commits[0]).toMatchObject({
      sha: "abc",
      message: "",
      url: null,
      htmlUrl: null,
    });
    expect(commits[0]?.author.login).toBeNull();
    expect(commits[1]?.date).toBe("2026-01-01T00:00:00.000Z");
    expect(commits[1]?.author.login).toBeNull();
  });

  test("rejects non-array payloads", () => {
    expect(() => normalizeCommits({})).toThrow(GitHubInvalidDataError);
  });
});

describe("normalizeContributors", () => {
  test("normalizes contributor fixtures", () => {
    const contributors = normalizeContributors(contributorsFixture);

    expect(contributors).toHaveLength(3);
    expect(contributors[0]).toEqual({
      username: "ada",
      profileUrl: "https://github.com/ada",
      contributions: 120,
      avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
      type: "User",
    });
    expect(contributors[2]?.type).toBe("Bot");
  });

  test("skips entries without a login and defaults contributions", () => {
    const contributors = normalizeContributors([
      { login: "", contributions: 1 },
      { login: "ada" },
      { login: "grace", contributions: "many" },
    ]);

    expect(contributors).toHaveLength(2);
    expect(contributors[0]).toEqual({
      username: "ada",
      profileUrl: null,
      contributions: 0,
      avatarUrl: null,
      type: null,
    });
    expect(contributors[1]?.contributions).toBe(0);
  });

  test("rejects non-array payloads", () => {
    expect(() => normalizeContributors(null)).toThrow(
      GitHubInvalidDataError,
    );
  });
});

describe("normalizeFileTree", () => {
  test("normalizes the tree fixture", () => {
    const tree = normalizeFileTree(treeFixture, 5000);

    expect(tree.sha).toBe("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(tree.count).toBe(11);
    expect(tree.entries).toHaveLength(11);
    expect(tree.truncated).toBe(false);
    expect(tree.truncatedReason).toBeNull();
    expect(tree.entries[0]).toEqual({
      path: "README.md",
      type: "blob",
      size: 1200,
      sha: "b1",
      url: "https://api.github.com/repos/acme/demo/git/blobs/b1",
    });
  });

  test("reports GitHub truncation", () => {
    const tree = normalizeFileTree(
      { sha: "x", truncated: true, tree: [] },
      5000,
    );
    expect(tree.truncated).toBe(true);
    expect(tree.truncatedReason).toBe("github");
  });

  test("enforces the local entry limit", () => {
    const tree = normalizeFileTree(treeFixture, 5);
    expect(tree.entries).toHaveLength(5);
    expect(tree.count).toBe(5);
    expect(tree.truncated).toBe(true);
    expect(tree.truncatedReason).toBe("entry_limit");
  });

  test("skips malformed entries and maps unknown types", () => {
    const tree = normalizeFileTree(
      {
        tree: [
          { path: "", sha: "a", type: "blob" },
          { path: "x", sha: "", type: "blob" },
          { path: "y", sha: "b", type: "weird", size: -1 },
          { path: "z", sha: "c", type: "tree", size: 3 },
        ],
      },
      5000,
    );

    expect(tree.entries).toEqual([
      {
        path: "y",
        type: "unknown",
        size: null,
        sha: "b",
        url: null,
      },
      {
        path: "z",
        type: "tree",
        size: 3,
        sha: "c",
        url: null,
      },
    ]);
    expect(tree.sha).toBeNull();
  });

  test("rejects malformed tree payloads", () => {
    expect(() => normalizeFileTree(null, 10)).toThrow(GitHubInvalidDataError);
    expect(() => normalizeFileTree({}, 10)).toThrow(GitHubInvalidDataError);
  });
});

describe("computeProjectIndicators", () => {
  test("derives evidence from the tree fixture", () => {
    const tree = normalizeFileTree(treeFixture, 5000);
    const indicators = computeProjectIndicators(tree.entries);

    expect(indicators.readme).toEqual({
      present: true,
      files: ["README.md"],
    });
    expect(indicators.license).toEqual({
      present: true,
      files: ["LICENSE"],
    });
    expect(indicators.packageJson).toBe(true);
    expect(indicators.tsconfig).toBe(true);
    expect(indicators.testDirectories).toEqual(["tests"]);
    expect(indicators.githubActions).toEqual({
      present: true,
      files: [".github/workflows/ci.yml"],
      workflowFiles: [".github/workflows/ci.yml"],
    });
    expect(indicators.configFiles).toEqual([
      ".eslintrc.json",
      "tsconfig.json",
    ]);
  });

  test("only detects README and LICENSE at the repository root", () => {
    const indicators = computeProjectIndicators([
      { path: "docs/README.md", type: "blob", size: 1, sha: "a", url: null },
      { path: "LICENSE", type: "blob", size: 1, sha: "b", url: null },
    ]);

    expect(indicators.readme).toEqual({ present: false, files: [] });
    expect(indicators.license).toEqual({
      present: true,
      files: ["LICENSE"],
    });
  });

  test("recognizes README and license variants", () => {
    const indicators = computeProjectIndicators([
      { path: "ReadMe.rst", type: "blob", size: 1, sha: "a", url: null },
      { path: "licence.md", type: "blob", size: 1, sha: "b", url: null },
      { path: "tsconfig.build.json", type: "blob", size: 1, sha: "c", url: null },
    ]);

    expect(indicators.readme.files).toEqual(["ReadMe.rst"]);
    expect(indicators.license.files).toEqual(["licence.md"]);
    expect(indicators.tsconfig).toBe(true);
  });

  test("ignores test directories inside node_modules", () => {
    const indicators = computeProjectIndicators([
      {
        path: "node_modules/pkg/tests/x.js",
        type: "blob",
        size: 1,
        sha: "a",
        url: null,
      },
      {
        path: "packages/core/src/__tests__/x.test.ts",
        type: "blob",
        size: 1,
        sha: "b",
        url: null,
      },
    ]);

    expect(indicators.testDirectories).toEqual([
      "packages/core/src/__tests__",
    ]);
  });

  test("requires workflows to live in .github/workflows", () => {
    const indicators = computeProjectIndicators([
      { path: "ci.yml", type: "blob", size: 1, sha: "a", url: null },
      {
        path: ".github/workflows/ci.yaml",
        type: "blob",
        size: 1,
        sha: "b",
        url: null,
      },
      {
        path: ".github/workflows/nested/ci.yml",
        type: "blob",
        size: 1,
        sha: "c",
        url: null,
      },
    ]);

    expect(indicators.githubActions.workflowFiles).toEqual([
      ".github/workflows/ci.yaml",
    ]);
  });
});
