import { describe, expect, test } from "bun:test";
import { buildRepositoryRiskAssessment } from "@repopulse/scoring";
import { extractRepositoryMetrics } from "@repopulse/core";
import { buildSnapshot } from "./helpers/github";
import { entries } from "./helpers/scoring";

describe("buildRepositoryRiskAssessment", () => {
  test("produces deterministic output for same inputs", () => {
    const snapshot = buildSnapshot();
    const metrics = extractRepositoryMetrics(snapshot);
    const a = buildRepositoryRiskAssessment(metrics, snapshot.analyzedAt);
    const b = buildRepositoryRiskAssessment(metrics, snapshot.analyzedAt);
    expect(a).toEqual(b);
    expect(a.version).toBe("1.0");
  });

  test("includes the five expected risk categories", () => {
    const snapshot = buildSnapshot();
    const metrics = extractRepositoryMetrics(snapshot);
    const risks = buildRepositoryRiskAssessment(metrics, snapshot.analyzedAt);
    const ids = risks.risks.map((r) => r.id);
    expect(ids).toContain("maintenanceRisk");
    expect(ids).toContain("activityRisk");
    expect(ids).toContain("testingCiRisk");
    expect(ids).toContain("documentationRisk");
    expect(ids).toContain("communityBusFactorSignal");
    // no duplicates
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("activity risk unknown when commit data unavailable", () => {
    const snapshot = buildSnapshot({ commits: [] });
    const metrics = extractRepositoryMetrics(snapshot);
    const risks = buildRepositoryRiskAssessment(metrics, snapshot.analyzedAt);
    const ar = risks.risks.find((r) => r.id === "activityRisk");
    expect(ar).toBeDefined();
    expect(ar!.level).toBe("unknown");
    expect(ar!.dataAvailability).toBe("unavailable");
  });

  test("maintenance risk reflects archived status as high", () => {
    const snapshot = buildSnapshot({ repository: { archived: true } });
    const metrics = extractRepositoryMetrics(snapshot);
    const risks = buildRepositoryRiskAssessment(metrics, snapshot.analyzedAt);
    const mr = risks.risks.find((r) => r.id === "maintenanceRisk");
    expect(mr).toBeDefined();
    expect(mr!.level).toBe("high");
  });

  test("documentation risk is moderate when README missing but not automatically high overall", () => {
    const snapshot = buildSnapshot({
      indicators: {
        readme: { present: false, files: [] },
        license: { present: true, files: ["LICENSE"] },
        packageJson: true,
        tsconfig: true,
        testDirectories: ["tests"],
        githubActions: { present: true, files: [".github/workflows/ci.yml"], workflowFiles: [".github/workflows/ci.yml"] },
        configFiles: [],
      },
      fileTree: { entries: entries(["LICENSE", "src/index.ts"]), truncated: false, count: 2 },
    });
    const metrics = extractRepositoryMetrics(snapshot);
    const risks = buildRepositoryRiskAssessment(metrics, snapshot.analyzedAt);
    const dr = risks.risks.find((r) => r.id === "documentationRisk");
    expect(dr).toBeDefined();
    expect(dr!.level).toBe("moderate");
  });

  test("community bus factor signal is inferred and labels confidence/data availability", () => {
    const snapshot = buildSnapshot({
      contributors: [
        { username: "solo", profileUrl: "https://github.com/solo", contributions: 10, avatarUrl: null, type: "User" },
      ],
    });
    const metrics = extractRepositoryMetrics(snapshot);
    const risks = buildRepositoryRiskAssessment(metrics, snapshot.analyzedAt);
    const cr = risks.risks.find((r) => r.id === "communityBusFactorSignal");
    expect(cr).toBeDefined();
    expect(cr!.inferred).toBe(true);
    expect(["low", "moderate", "high", "unknown"]).toContain(cr!.level);
    expect(typeof cr!.confidence).toBe("number");
    expect(["sufficient", "partial", "unavailable"]).toContain(cr!.dataAvailability);
  });

  test("testing/ci risk unknown when tree unavailable", () => {
    const snapshot = buildSnapshot({
      fileTree: { entries: [], truncated: false, count: 0 },
      collectionWarnings: [{ code: "tree_unavailable", message: "Tree unavailable" }],
    });
    const metrics = extractRepositoryMetrics(snapshot);
    const risks = buildRepositoryRiskAssessment(metrics, snapshot.analyzedAt);
    const tr = risks.risks.find((r) => r.id === "testingCiRisk");
    expect(tr).toBeDefined();
    expect(tr!.level).toBe("unknown");
    expect(tr!.dataAvailability).toBe("unavailable");
  });
});
