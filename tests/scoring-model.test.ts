import { describe, expect, test } from "bun:test";
import {
  INTELLIGENCE_SCHEMA_VERSION,
  SCORING_MODEL_VERSION,
  type RepositoryIntelligenceReportDTO,
} from "@repopulse/shared";
import {
  deriveScoreLabel,
  FACTOR_WEIGHTS,
  MIN_SCORE_COVERAGE,
  scoreRepository,
  scoringOptionsFromEnv,
} from "@repopulse/scoring";
import { buildSnapshot } from "./helpers/github";
import {
  denseCommits,
  entries,
  makeCommit,
  perfectSnapshot,
  PERFECT_INDICATORS,
  PERFECT_TREE,
  zeroFactorSnapshot,
} from "./helpers/scoring";

function roundTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function factor(
  report: RepositoryIntelligenceReportDTO,
  id: string,
) {
  const found = report.factors.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`missing factor ${id}`);
  return found;
}

function expectedOverall(report: RepositoryIntelligenceReportDTO): number {
  const available = report.factors.filter((entry) => entry.available);
  const supported = available.reduce(
    (sum, entry) => sum + entry.weight,
    0,
  );
  const weighted = available.reduce(
    (sum, entry) => sum + entry.score * entry.weight,
    0,
  );
  return roundTwo(weighted / supported);
}

function expectedConfidence(report: RepositoryIntelligenceReportDTO): number {
  const available = report.factors.filter((entry) => entry.available);
  const supported = available.reduce(
    (sum, entry) => sum + entry.weight,
    0,
  );
  const weighted = available.reduce(
    (sum, entry) => sum + entry.confidence * entry.weight,
    0,
  );
  return roundTwo((weighted / supported) * (report.coverage / 100));
}

describe("scoring model weights", () => {
  test("uses the documented fixed weights", () => {
    expect(FACTOR_WEIGHTS).toEqual({
      developmentActivity: 0.25,
      maintenance: 0.2,
      documentation: 0.2,
      testingAndCi: 0.2,
      developerCommunity: 0.15,
    });
    const total = Object.values(FACTOR_WEIGHTS).reduce(
      (sum, weight) => sum + weight,
      0,
    );
    expect(roundTwo(total)).toBe(1);
  });

  test("maps scores to labels at documented thresholds", () => {
    expect(deriveScoreLabel(85, 100)).toBe("excellent");
    expect(deriveScoreLabel(84.99, 100)).toBe("good");
    expect(deriveScoreLabel(70, 100)).toBe("good");
    expect(deriveScoreLabel(69.99, 100)).toBe("fair");
    expect(deriveScoreLabel(55, 100)).toBe("fair");
    expect(deriveScoreLabel(54.99, 100)).toBe("needs-improvement");
    expect(deriveScoreLabel(40, 100)).toBe("needs-improvement");
    expect(deriveScoreLabel(39.99, 100)).toBe("at-risk");
    expect(deriveScoreLabel(null, 100)).toBe("insufficient");
    expect(deriveScoreLabel(90, MIN_SCORE_COVERAGE - 0.01)).toBe(
      "insufficient",
    );
  });
});

describe("scoring configuration", () => {
  test("reads observation windows from the environment with defaults", () => {
    expect(scoringOptionsFromEnv({})).toEqual({
      recentWindowDays: 30,
      midWindowDays: 90,
      longWindowDays: 365,
      consistencyWindowDays: 84,
      staleAfterDays: 180,
    });
    expect(
      scoringOptionsFromEnv({
        SCORING_RECENT_WINDOW_DAYS: "14",
        SCORING_MID_WINDOW_DAYS: "60",
        SCORING_LONG_WINDOW_DAYS: "730",
        SCORING_CONSISTENCY_WINDOW_DAYS: "28",
        SCORING_STALE_AFTER_DAYS: "90",
      }),
    ).toEqual({
      recentWindowDays: 14,
      midWindowDays: 60,
      longWindowDays: 730,
      consistencyWindowDays: 28,
      staleAfterDays: 90,
    });
  });

  test("ignores invalid window values", () => {
    expect(
      scoringOptionsFromEnv({
        SCORING_RECENT_WINDOW_DAYS: "0",
        SCORING_MID_WINDOW_DAYS: "nope",
        SCORING_CONSISTENCY_WINDOW_DAYS: "3",
      }),
    ).toEqual({
      recentWindowDays: 30,
      midWindowDays: 90,
      longWindowDays: 365,
      consistencyWindowDays: 84,
      staleAfterDays: 180,
    });
  });
});

describe("overall scoring", () => {
  test("scores a strong repository near the top of the range", () => {
    const report = scoreRepository(perfectSnapshot());

    expect(report.schemaVersion).toBe(INTELLIGENCE_SCHEMA_VERSION);
    expect(report.scoringModelVersion).toBe(SCORING_MODEL_VERSION);
    expect(report.available).toBe(true);
    expect(report.overallScore).not.toBeNull();
    expect(report.overallScore ?? 0).toBeGreaterThan(95);
    expect(report.overallScore ?? 0).toBeLessThanOrEqual(100);
    expect(report.scoreLabel).toBe("excellent");
    expect(report.coverage).toBe(100);
    expect(report.factors).toHaveLength(5);
    expect(report.factors.every((entry) => entry.available)).toBe(true);
    expect(report.factors.map((entry) => entry.id)).toEqual([
      "developmentActivity",
      "maintenance",
      "documentation",
      "testingAndCi",
      "developerCommunity",
    ]);
  });

  test("returns an insufficient report when no factor has evidence", () => {
    const report = scoreRepository(zeroFactorSnapshot());

    expect(report.available).toBe(false);
    expect(report.overallScore).toBeNull();
    expect(report.scoreLabel).toBe("insufficient");
    expect(report.coverage).toBe(0);
    expect(report.confidence).toBe(0);
    expect(report.factors.every((entry) => !entry.available)).toBe(true);
    expect(report.metadata.supportedWeight).toBe(0);
    expect(report.metadata.totalWeight).toBe(1);
    expect(report.recommendations[0]?.id).toBe(
      "model.insufficient-evidence",
    );
    expect(report.recommendations[0]?.priority).toBe("critical");
  });

  test("keeps every score within 0-100", () => {
    for (const snapshot of [
      perfectSnapshot(),
      zeroFactorSnapshot(),
      buildSnapshot(),
    ]) {
      const report = scoreRepository(snapshot);
      for (const entry of report.factors) {
        expect(entry.score).toBeGreaterThanOrEqual(0);
        expect(entry.score).toBeLessThanOrEqual(100);
        expect(entry.confidence).toBeGreaterThanOrEqual(0);
        expect(entry.confidence).toBeLessThanOrEqual(100);
      }
      if (report.overallScore !== null) {
        expect(report.overallScore).toBeGreaterThanOrEqual(0);
        expect(report.overallScore).toBeLessThanOrEqual(100);
      }
    }
  });

  test("re-normalizes the denominator when a factor is unavailable", () => {
    const report = scoreRepository(buildSnapshot({ commits: [] }));
    const activity = factor(report, "developmentActivity");

    expect(activity.available).toBe(false);
    expect(report.coverage).toBe(75);
    expect(report.available).toBe(true);
    expect(report.overallScore).toBeCloseTo(
      expectedOverall(report),
      5,
    );
  });

  test("computes coverage and confidence with documented formulas", () => {
    const full = scoreRepository(buildSnapshot());
    expect(full.coverage).toBe(100);
    expect(full.confidence).toBeCloseTo(expectedConfidence(full), 5);

    const partial = scoreRepository(buildSnapshot({ commits: [] }));
    expect(partial.coverage).toBe(75);
    expect(partial.confidence).toBeCloseTo(
      expectedConfidence(partial),
      5,
    );
  });

  test("labels a low-coverage numeric score as insufficient", () => {
    const snapshot = zeroFactorSnapshot();
    snapshot.repository.defaultBranch = "main";
    snapshot.repository.disabled = false;

    const report = scoreRepository(snapshot);
    expect(report.available).toBe(true);
    expect(report.overallScore).not.toBeNull();
    expect(report.coverage).toBe(20);
    expect(report.scoreLabel).toBe("insufficient");
  });

  test("is deterministic across repeated runs", () => {
    const snapshot = buildSnapshot();
    const first = JSON.stringify(scoreRepository(snapshot));
    const second = JSON.stringify(scoreRepository(snapshot));
    expect(first).toBe(second);
  });
});

describe("development activity", () => {
  test("recent commits score higher than old commits", () => {
    const recent = scoreRepository(
      buildSnapshot({ commits: denseCommits() }),
    );
    const old = scoreRepository(
      buildSnapshot({
        commits: [makeCommit(400, 0), makeCommit(500, 1)],
      }),
    );
    expect(factor(recent, "developmentActivity").score).toBeGreaterThan(
      factor(old, "developmentActivity").score,
    );
  });

  test("dense commits score higher than sparse commits", () => {
    const dense = scoreRepository(
      buildSnapshot({ commits: denseCommits() }),
    );
    const sparse = scoreRepository(
      buildSnapshot({ commits: [makeCommit(1, 0), makeCommit(80, 1)] }),
    );
    const denseFactor = factor(dense, "developmentActivity");
    const sparseFactor = factor(sparse, "developmentActivity");
    expect(denseFactor.score).toBeGreaterThan(sparseFactor.score);
    expect(sparseFactor.available).toBe(true);
  });

  test("marks activity unavailable without usable commits", () => {
    const report = scoreRepository(buildSnapshot({ commits: [] }));
    expect(factor(report, "developmentActivity").available).toBe(false);
    expect(
      report.recommendations.some(
        (entry) => entry.id === "activity.data-unavailable",
      ),
    ).toBe(true);
  });

  test("does not call old commits a short burst inside the consistency window", () => {
    const report = scoreRepository(
      buildSnapshot({
        commits: [makeCommit(400, 0), makeCommit(500, 1), makeCommit(600, 2)],
      }),
    );
    expect(
      report.recommendations.some(
        (entry) => entry.id === "activity.sparse-consistency",
      ),
    ).toBe(false);
    expect(
      factor(report, "developmentActivity").weaknesses.some((value) =>
        value.includes("single week"),
      ),
    ).toBe(false);
  });
});

describe("maintenance", () => {
  test("does not treat an archived repository as stale", () => {
    const archived = perfectSnapshot();
    archived.repository.archived = true;
    archived.repository.pushedAt = "2020-01-01T00:00:00.000Z";
    archived.repository.updatedAt = "2020-01-01T00:00:00.000Z";

    const stale = perfectSnapshot();
    stale.repository.archived = false;
    stale.repository.pushedAt = "2020-01-01T00:00:00.000Z";
    stale.repository.updatedAt = "2020-01-01T00:00:00.000Z";

    const archivedReport = scoreRepository(archived);
    const staleReport = scoreRepository(stale);
    const archivedMaintenance = factor(archivedReport, "maintenance");
    const staleMaintenance = factor(staleReport, "maintenance");

    expect(archivedMaintenance.available).toBe(true);
    expect(archivedMaintenance.score).toBeGreaterThan(
      staleMaintenance.score,
    );
    expect(
      archivedMaintenance.weaknesses.some((value) =>
        value.toLowerCase().includes("no push was observed"),
      ),
    ).toBe(false);
    expect(
      archivedReport.recommendations.some(
        (entry) => entry.id === "maintenance.archived",
      ),
    ).toBe(true);
    expect(
      staleReport.recommendations.some(
        (entry) => entry.id === "maintenance.stale",
      ),
    ).toBe(true);
  });
});

describe("documentation and testing evidence", () => {
  test("missing README lowers documentation and is recommended", () => {
    const withReadme = scoreRepository(perfectSnapshot());
    const without = perfectSnapshot();
    without.fileTree.entries = entries(
      PERFECT_TREE.filter((path) => path !== "README.md"),
    );
    without.indicators = {
      ...PERFECT_INDICATORS,
      readme: { present: false, files: [] },
    };

    const withoutReport = scoreRepository(without);
    expect(
      factor(withoutReport, "documentation").score,
    ).toBeLessThan(factor(withReadme, "documentation").score);
    expect(
      withoutReport.recommendations.some(
        (entry) => entry.id === "documentation.readme-missing",
      ),
    ).toBe(true);
  });

  test("missing license lowers documentation and is recommended", () => {
    const without = perfectSnapshot();
    without.fileTree.entries = entries(
      PERFECT_TREE.filter((path) => path !== "LICENSE"),
    );
    without.indicators = {
      ...PERFECT_INDICATORS,
      license: { present: false, files: [] },
    };

    const report = scoreRepository(without);
    expect(factor(report, "documentation").score).toBeLessThan(100);
    expect(
      report.recommendations.some(
        (entry) => entry.id === "documentation.license-missing",
      ),
    ).toBe(true);
  });

  test("detects test and CI evidence from the tree", () => {
    const report = scoreRepository(perfectSnapshot());
    const testing = factor(report, "testingAndCi");
    expect(testing.available).toBe(true);
    expect(testing.score).toBe(100);
  });

  test("does not claim missing files when the tree is unavailable", () => {
    const snapshot = buildSnapshot({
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
        githubActions: { present: false, files: [], workflowFiles: [] },
        configFiles: [],
      },
      collectionWarnings: [
        { code: "tree_unavailable", message: "tree failed" },
      ],
    });

    const report = scoreRepository(snapshot);
    expect(factor(report, "documentation").available).toBe(false);
    expect(factor(report, "testingAndCi").available).toBe(false);
    expect(
      report.recommendations.some(
        (entry) => entry.id === "data.tree-unavailable",
      ),
    ).toBe(true);
    expect(
      report.recommendations.some((entry) =>
        entry.id.startsWith("documentation."),
      ),
    ).toBe(false);
    expect(
      report.recommendations.some((entry) =>
        entry.id.startsWith("testing."),
      ),
    ).toBe(false);
  });
});

describe("developer community", () => {
  test("caps popularity below community quality signals", () => {
    const low = perfectSnapshot();
    low.repository.stargazersCount = 0;
    low.repository.forksCount = 0;
    const high = perfectSnapshot();
    high.repository.stargazersCount = 1_000_000;
    high.repository.forksCount = 1_000_000;

    const lowReport = scoreRepository(low);
    const highReport = scoreRepository(high);
    const lowCommunity = factor(lowReport, "developerCommunity");
    const highCommunity = factor(highReport, "developerCommunity");

    expect(highCommunity.score).toBeGreaterThan(lowCommunity.score);
    expect(highCommunity.score - lowCommunity.score).toBeLessThanOrEqual(
      20.01,
    );
    expect(
      (highReport.overallScore ?? 0) - (lowReport.overallScore ?? 0),
    ).toBeLessThanOrEqual(3.01);
  });

  test("contributor truncation lowers confidence and is reported", () => {
    const full = scoreRepository(buildSnapshot());
    const truncated = scoreRepository(
      buildSnapshot({
        collectionWarnings: [
          { code: "contributors_truncated", message: "more contributors" },
        ],
      }),
    );

    expect(factor(truncated, "developerCommunity").confidence).toBeLessThan(
      factor(full, "developerCommunity").confidence,
    );
    expect(
      truncated.recommendations.some(
        (entry) => entry.id === "community.truncated",
      ),
    ).toBe(true);
  });
});

describe("recommendations and metadata", () => {
  test("produces well-formed, evidence-backed recommendations", () => {
    const report = scoreRepository(buildSnapshot());
    const priorities = new Set([
      "critical",
      "high",
      "medium",
      "low",
      "informational",
    ]);

    expect(report.recommendations.length).toBeGreaterThan(0);
    for (const recommendation of report.recommendations) {
      expect(priorities.has(recommendation.priority)).toBe(true);
      expect(recommendation.title.length).toBeGreaterThan(0);
      expect(recommendation.description.length).toBeGreaterThan(0);
      expect(recommendation.reason.length).toBeGreaterThan(0);
      expect(recommendation.evidence.length).toBeGreaterThan(0);
    }
  });

  test("attaches versioned metadata and limitations", () => {
    const report = scoreRepository(buildSnapshot());
    expect(report.metadata.modelName).toBe(
      "RepoPulse Repository Health Model",
    );
    expect(report.metadata.scoringModelVersion).toBe(
      SCORING_MODEL_VERSION,
    );
    expect(report.metadata.generatedAt).toBe(report.analyzedAt);
    expect(report.metadata.observationWindowDays).toBe(365);
    expect(report.metadata.dataCoverageNotes.length).toBeGreaterThan(0);
    expect(report.limitations.length).toBeGreaterThan(0);
    expect(
      report.limitations.some((value) => value.includes("internal analytical model")),
    ).toBe(true);
  });
});
