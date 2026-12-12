import { describe, expect, test } from "bun:test";
import {
  COMPARISON_MAX_REPOSITORIES,
  COMPARISON_SCHEMA_VERSION,
  type RepositoryIntelligenceReportDTO,
} from "@repopulse/shared";
import {
  ComparisonRequestError,
  buildComparison,
  compareRepositories,
  validateComparisonRepositories,
} from "@repopulse/comparison";
import { makeReport } from "./helpers/reports";

function reportMap(
  reports: Record<string, RepositoryIntelligenceReportDTO>,
): (fullName: string) => RepositoryIntelligenceReportDTO {
  return (fullName) => {
    const report = reports[fullName.toLowerCase()];
    if (report === undefined) throw new Error(`No fixture for ${fullName}`);
    return report;
  };
}

describe("comparison validation", () => {
  test("rejects a non-array body", () => {
    const result = validateComparisonRepositories({});
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("invalid_request");
  });

  test("enforces the 2–5 repository count", () => {
    expect(validateComparisonRepositories(["a/b"]).error?.code).toBe("invalid_count");
    expect(
      validateComparisonRepositories(
        Array.from({ length: COMPARISON_MAX_REPOSITORIES + 1 }, (_, index) => `o/r${index}`),
      ).error?.code,
    ).toBe("invalid_count");
  });

  test("rejects non-string entries", () => {
    const result = validateComparisonRepositories(["a/b", 42]);
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("invalid_repository");
    expect(result.error?.details).toMatchObject({ index: 1, identifier: null });
  });

  test("rejects malformed identifiers", () => {
    const result = validateComparisonRepositories(["a/b", "not a repo"]);
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("invalid_repository");
    expect(result.error?.details).toMatchObject({ index: 1 });
  });

  test("rejects duplicates case-insensitively", () => {
    const result = validateComparisonRepositories(["Acme/Demo", "acme/demo"]);
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("duplicate_repository");
    expect(result.error?.details).toMatchObject({ index: 1 });
  });

  test("accepts URLs and normalizes identifiers", () => {
    const result = validateComparisonRepositories([
      "https://github.com/acme/demo",
      "https://github.com/other/project/",
    ]);
    expect(result.ok).toBe(true);
    expect(result.refs.map((ref) => ref.fullName)).toEqual([
      "acme/demo",
      "other/project",
    ]);
  });
});

describe("compareRepositories", () => {
  test("preserves request order and ranks numeric scores descending", async () => {
    const reports: Record<string, RepositoryIntelligenceReportDTO> = {
      "acme/low": makeReport("acme/low", { overallScore: 55, coverage: 90 }),
      "acme/high": makeReport("acme/high", { overallScore: 92, coverage: 90 }),
      "acme/mid": makeReport("acme/mid", { overallScore: 74, coverage: 90 }),
    };

    const comparison = await compareRepositories(
      ["acme/low", "acme/high", "acme/mid"],
      {
        score: async (ref) => reportMap(reports)(ref.fullName),
        now: () => new Date("2026-12-10T00:00:00.000Z"),
      },
    );

    expect(comparison.schemaVersion).toBe(COMPARISON_SCHEMA_VERSION);
    expect(comparison.comparisonAt).toBe("2026-12-10T00:00:00.000Z");
    expect(comparison.items.map((item) => item.requested)).toEqual([
      "acme/low",
      "acme/high",
      "acme/mid",
    ]);
    expect(comparison.items.map((item) => item.repository?.fullName)).toEqual([
      "acme/low",
      "acme/high",
      "acme/mid",
    ]);
    expect(comparison.items.map((item) => item.rank)).toEqual([3, 1, 2]);
    expect(comparison.ranking).toEqual([
      { fullName: "acme/high", overallScore: 92, rank: 1 },
      { fullName: "acme/mid", overallScore: 74, rank: 2 },
      { fullName: "acme/low", overallScore: 55, rank: 3 },
    ]);
    expect(comparison.comparable).toBe(true);
    expect(comparison.incompatibilityReason).toBeNull();
    expect(comparison.items[0]?.factors).toHaveLength(5);
    expect(comparison.items[0]?.evidenceAvailable).toBe(true);
  });

  test("uses competition ranking for ties", async () => {
    const reports: Record<string, RepositoryIntelligenceReportDTO> = {
      "a/first": makeReport("a/first", { overallScore: 90, coverage: 90 }),
      "a/tied": makeReport("a/tied", { overallScore: 90, coverage: 90 }),
      "a/third": makeReport("a/third", { overallScore: 80, coverage: 90 }),
    };

    const comparison = await compareRepositories(["a/first", "a/tied", "a/third"], {
      score: async (ref) => reportMap(reports)(ref.fullName),
    });

    expect(comparison.items.map((item) => item.rank)).toEqual([1, 1, 3]);
    expect(comparison.ranking.map((entry) => entry.rank)).toEqual([1, 1, 3]);
  });

  test("keeps successful items when one repository fails", async () => {
    const reports: Record<string, RepositoryIntelligenceReportDTO> = {
      "acme/good": makeReport("acme/good", { overallScore: 80, coverage: 90 }),
      "acme/best": makeReport("acme/best", { overallScore: 90, coverage: 90 }),
    };
    const mapped: unknown[] = [];

    const comparison = await compareRepositories(
      ["acme/good", "acme/missing", "acme/best"],
      {
        score: async (ref) => {
          if (ref.fullName === "acme/missing") {
            throw new Error("upstream detail that must be mapped");
          }
          return reportMap(reports)(ref.fullName);
        },
        mapError: (error) => {
          mapped.push(error);
          return { code: "repository_not_found", message: "Not found." };
        },
      },
    );

    expect(mapped).toHaveLength(1);
    const failed = comparison.items[1];
    expect(failed?.status).toBe("error");
    expect(failed?.requested).toBe("acme/missing");
    expect(failed?.repository).toBeNull();
    expect(failed?.error).toEqual({
      code: "repository_not_found",
      message: "Not found.",
    });
    expect(comparison.items[0]?.rank).toBe(2);
    expect(comparison.items[2]?.rank).toBe(1);
    expect(comparison.ranking.map((entry) => entry.fullName)).toEqual([
      "acme/best",
      "acme/good",
    ]);
    expect(comparison.warnings.some((warning) => warning.includes("1 of 3"))).toBe(true);
  });

  test("does not rank insufficient or null scores", async () => {
    const reports: Record<string, RepositoryIntelligenceReportDTO> = {
      "a/good": makeReport("a/good", { overallScore: 88, coverage: 95 }),
      "a/low": makeReport("a/low", {
        overallScore: 40,
        scoreLabel: "insufficient",
        coverage: 20,
      }),
      "a/none": makeReport("a/none", {
        overallScore: null,
        scoreLabel: "insufficient",
        available: false,
        coverage: 0,
      }),
    };

    const comparison = await compareRepositories(["a/good", "a/low", "a/none"], {
      score: async (ref) => reportMap(reports)(ref.fullName),
    });

    expect(comparison.comparable).toBe(false);
    expect(comparison.ranking).toEqual([]);
    expect(comparison.items.map((item) => item.rank)).toEqual([null, null, null]);
    expect(comparison.items[2]?.overallScore).toBeNull();
    expect(
      comparison.warnings.some((warning) => warning.includes("not ranked")),
    ).toBe(true);
  });

  test("refuses comparability across mixed model versions", async () => {
    const reports: Record<string, RepositoryIntelligenceReportDTO> = {
      "a/old": makeReport("a/old", {
        overallScore: 80,
        coverage: 90,
        scoringModelVersion: "1.0.0",
      }),
      "a/new": makeReport("a/new", {
        overallScore: 90,
        coverage: 90,
        scoringModelVersion: "2.0.0",
      }),
    };

    const comparison = await compareRepositories(["a/old", "a/new"], {
      score: async (ref) => reportMap(reports)(ref.fullName),
    });

    expect(comparison.comparable).toBe(false);
    expect(comparison.ranking).toEqual([]);
    expect(comparison.scoringModelVersions).toEqual(["1.0.0", "2.0.0"]);
    expect(comparison.incompatibilityReason).toContain("different scoring model");
  });

  test("warns about a large coverage gap", async () => {
    const reports: Record<string, RepositoryIntelligenceReportDTO> = {
      "a/wide": makeReport("a/wide", { overallScore: 70, coverage: 100 }),
      "a/narrow": makeReport("a/narrow", { overallScore: 70, coverage: 35 }),
    };

    const comparison = await compareRepositories(["a/wide", "a/narrow"], {
      score: async (ref) => reportMap(reports)(ref.fullName),
    });

    expect(comparison.warnings.some((warning) => warning.includes("differs by 65"))).toBe(
      true,
    );
  });

  test("throws a typed error for invalid input", async () => {
    await expect(
      compareRepositories(["only/one"], { score: async () => makeReport("only/one") }),
    ).rejects.toBeInstanceOf(ComparisonRequestError);
  });

  test("calls onReport only for successful reports and ignores persistence failures", async () => {
    const reports: Record<string, RepositoryIntelligenceReportDTO> = {
      "a/one": makeReport("a/one", { overallScore: 70, coverage: 90 }),
      "a/two": makeReport("a/two", { overallScore: 80, coverage: 90 }),
    };
    const persisted: string[] = [];

    const comparison = await compareRepositories(["a/one", "a/fail", "a/two"], {
      score: async (ref) => {
        if (ref.fullName === "a/fail") throw new Error("boom");
        return reportMap(reports)(ref.fullName);
      },
      onReport: async (report) => {
        persisted.push(report.repository.fullName);
        if (report.repository.fullName === "a/two") throw new Error("disk full");
      },
    });

    expect(persisted).toEqual(["a/one", "a/two"]);
    expect(comparison.items[2]?.status).toBe("success");
  });

  test("bounds scoring concurrency", async () => {
    let inFlight = 0;
    let peak = 0;
    const comparison = await compareRepositories(
      ["a/one", "a/two", "a/three", "a/four"],
      {
        concurrency: 2,
        score: async (ref) => {
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          await Bun.sleep(5);
          inFlight -= 1;
          return makeReport(ref.fullName, { overallScore: 60, coverage: 90 });
        },
      },
    );

    expect(peak).toBeLessThanOrEqual(2);
    expect(comparison.items).toHaveLength(4);
  });
});

describe("buildComparison — pure builder", () => {
  test("renders error items without inventing a score or rank", () => {
    const comparison = buildComparison(
      [
        {
          requested: "acme/demo",
          report: makeReport("acme/demo", { overallScore: 80, coverage: 90 }),
          error: null,
        },
        {
          requested: "acme/broken",
          report: null,
          error: { code: "github_timeout", message: "Timed out." },
        },
      ],
      "2026-12-10T00:00:00.000Z",
    );

    expect(comparison.items[1]).toMatchObject({
      requested: "acme/broken",
      status: "error",
      overallScore: null,
      scoreLabel: null,
      coverage: null,
      confidence: null,
      factors: [],
      rank: null,
    });
    expect(comparison.ranking).toEqual([]);
    expect(comparison.comparable).toBe(false);
  });
});
