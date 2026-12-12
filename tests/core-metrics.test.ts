import { describe, expect, test } from "bun:test";
import {
  detectCoverageConfigFiles,
  detectDocumentationEvidence,
  detectGithubWorkflows,
  detectLintConfigFiles,
  detectOtherCiFiles,
  detectTestConfigFiles,
  detectTestFiles,
  detectTypecheckConfigFiles,
  extractRepositoryMetrics,
  resolveMetricOptions,
} from "@repopulse/core";
import { buildSnapshot } from "./helpers/github";
import {
  ANALYZED_AT,
  daysBefore,
  entries,
  makeCommit,
} from "./helpers/scoring";

describe("metric options", () => {
  test("uses documented defaults", () => {
    expect(resolveMetricOptions()).toEqual({
      recentWindowDays: 30,
      midWindowDays: 90,
      longWindowDays: 365,
      consistencyWindowDays: 84,
      staleAfterDays: 180,
    });
  });

  test("accepts overrides and rejects invalid values", () => {
    const resolved = resolveMetricOptions({
      recentWindowDays: 7,
      midWindowDays: 0,
      longWindowDays: -1,
      consistencyWindowDays: 2.5,
      staleAfterDays: 200,
    });
    expect(resolved.recentWindowDays).toBe(7);
    expect(resolved.midWindowDays).toBe(90);
    expect(resolved.longWindowDays).toBe(365);
    expect(resolved.consistencyWindowDays).toBe(84);
    expect(resolved.staleAfterDays).toBe(200);
  });
});

describe("commit metrics", () => {
  test("counts recent, mid, long, and consistency windows", () => {
    const snapshot = buildSnapshot({
      commits: [1, 10, 40, 100, 400].map((days, index) =>
        makeCommit(days, index),
      ),
    });
    const metrics = extractRepositoryMetrics(snapshot);

    expect(metrics.nowMs).toBe(Date.parse(ANALYZED_AT));
    expect(metrics.commit.datedCommitCount).toBe(5);
    expect(metrics.commit.recentCommitCount).toBe(2);
    expect(metrics.commit.midCommitCount).toBe(3);
    expect(metrics.commit.longCommitCount).toBe(4);
    expect(metrics.commit.activeWeeks).toBe(3);
    expect(metrics.commit.newestCommitAgeDays).toBe(1);
    expect(metrics.commit.oldestCommitAgeDays).toBe(400);
    expect(metrics.commit.historySpanDays).toBe(399);
  });

  test("honours a truncated commit warning", () => {
    const snapshot = buildSnapshot({
      collectionWarnings: [
        { code: "commits_truncated", message: "more commits exist" },
      ],
    });
    const metrics = extractRepositoryMetrics(snapshot);
    expect(metrics.commit.truncated).toBe(true);
  });

  test("supports an injected now value", () => {
    const snapshot = buildSnapshot({
      commits: [makeCommit(10)],
    });
    const metrics = extractRepositoryMetrics(snapshot, {
      now: Date.parse(ANALYZED_AT) + 20 * 86_400_000,
    });
    expect(metrics.commit.newestCommitAgeDays).toBe(30);
  });

  test("handles commits without usable dates", () => {
    const snapshot = buildSnapshot({
      commits: [{ ...makeCommit(1), date: null }],
    });
    const metrics = extractRepositoryMetrics(snapshot);
    expect(metrics.commit.hasCommitData).toBe(false);
    expect(metrics.commit.collectedCommitCount).toBe(1);
    expect(metrics.commit.datedCommitCount).toBe(0);
  });
});

describe("maintenance metrics", () => {
  test("marks stale repositories unless archived", () => {
    const stale = extractRepositoryMetrics(
      buildSnapshot({ repository: { pushedAt: daysBefore(400) } }),
    );
    expect(stale.maintenance.pushedAgeDays).toBe(400);
    expect(stale.maintenance.stale).toBe(true);

    const archived = extractRepositoryMetrics(
      buildSnapshot({
        repository: { pushedAt: daysBefore(400), archived: true },
      }),
    );
    expect(archived.maintenance.archived).toBe(true);
    expect(archived.maintenance.stale).toBe(false);
  });
});

describe("tree evidence detectors", () => {
  test("detects documentation files and directories", () => {
    const detected = detectDocumentationEvidence(
      entries([
        "CONTRIBUTING.md",
        "CHANGELOG.md",
        "SECURITY.md",
        "CODE_OF_CONDUCT.md",
        "docs/guide.md",
        "documentation/api.md",
      ]),
    );
    expect(detected.contributionGuides).toEqual(["CONTRIBUTING.md"]);
    expect(detected.changelogs).toEqual(["CHANGELOG.md"]);
    expect(detected.securityPolicies).toEqual(["SECURITY.md"]);
    expect(detected.codeOfConducts).toEqual(["CODE_OF_CONDUCT.md"]);
    expect(detected.documentationDirectories).toEqual([
      "docs",
      "documentation",
    ]);
  });

  test("detects language-aware test file names", () => {
    const files = detectTestFiles(
      entries([
        "src/a.test.ts",
        "src/b.spec.js",
        "internal/c_test.go",
        "pkg/test_d.py",
        "spec/e_spec.rb",
        "src/FooTest.java",
        "src/FooTests.cs",
        "src/test.php",
        "src/index.ts",
      ]),
    );
    expect(files).toEqual([
      "internal/c_test.go",
      "pkg/test_d.py",
      "spec/e_spec.rb",
      "src/a.test.ts",
      "src/b.spec.js",
      "src/FooTest.java",
      "src/FooTests.cs",
      "src/test.php",
    ]);
  });

  test("detects test, CI, coverage, lint, and typecheck configuration", () => {
    const tree = entries([
      "jest.config.js",
      ".github/workflows/ci.yml",
      ".gitlab-ci.yml",
      ".nycrc",
      ".eslintrc.json",
      "tsconfig.build.json",
      "pyproject.toml",
    ]);
    expect(detectTestConfigFiles(tree)).toEqual(["jest.config.js"]);
    expect(detectGithubWorkflows(tree)).toEqual([
      ".github/workflows/ci.yml",
    ]);
    expect(detectOtherCiFiles(tree)).toEqual([".gitlab-ci.yml"]);
    expect(detectCoverageConfigFiles(tree)).toEqual([".nycrc"]);
    expect(detectLintConfigFiles(tree)).toEqual([".eslintrc.json"]);
    expect(detectTypecheckConfigFiles(tree)).toEqual([
      "tsconfig.build.json",
    ]);
  });

  test("detects a missing tree from a collection warning", () => {
    const snapshot = buildSnapshot({
      fileTree: {
        entries: [],
        count: 0,
        truncated: false,
        truncatedReason: null,
      },
      collectionWarnings: [
        { code: "tree_unavailable", message: "tree failed" },
      ],
    });
    const metrics = extractRepositoryMetrics(snapshot);
    expect(metrics.documentation.treeAvailable).toBe(false);
    expect(metrics.testing.treeAvailable).toBe(false);
  });

  test("combines tree evidence with snapshot indicators", () => {
    const metrics = extractRepositoryMetrics(
      buildSnapshot({
        fileTree: {
          entries: entries(["src/index.ts"]),
          count: 1,
        },
      }),
    );
    expect(metrics.testing.testDirectories).toEqual(["tests"]);
    expect(metrics.testing.githubWorkflows).toEqual([
      ".github/workflows/ci.yml",
    ]);
    expect(metrics.documentation.readmePresent).toBe(true);
    expect(metrics.documentation.licensePresent).toBe(true);
  });
});

describe("community metrics", () => {
  test("deduplicates contributors and computes concentration", () => {
    const snapshot = buildSnapshot({
      contributors: [
        {
          username: "Ada",
          profileUrl: null,
          contributions: 80,
          avatarUrl: null,
          type: "User",
        },
        {
          username: "ada",
          profileUrl: null,
          contributions: 40,
          avatarUrl: null,
          type: "User",
        },
        {
          username: "grace",
          profileUrl: null,
          contributions: 20,
          avatarUrl: null,
          type: "User",
        },
      ],
    });
    const metrics = extractRepositoryMetrics(snapshot);
    expect(metrics.community.contributorCount).toBe(2);
    expect(metrics.community.totalContributions).toBe(100);
    expect(metrics.community.topContributorShare).toBe(0.8);
    expect(metrics.community.activeContributors).toBe(2);
  });

  test("marks contributor truncation", () => {
    const metrics = extractRepositoryMetrics(
      buildSnapshot({
        collectionWarnings: [
          { code: "contributors_truncated", message: "more" },
        ],
      }),
    );
    expect(metrics.community.truncated).toBe(true);
  });
});
