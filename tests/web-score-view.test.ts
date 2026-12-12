import { describe, expect, test } from "bun:test";
import { scoreRepository } from "@repopulse/scoring";
import { presentScoreReport } from "../apps/web/src/score-view";
import { buildSnapshot } from "./helpers/github";
import { zeroFactorSnapshot } from "./helpers/scoring";

function lowCoverageSnapshot() {
  const snapshot = zeroFactorSnapshot();
  snapshot.repository.defaultBranch = "main";
  snapshot.repository.disabled = false;
  return snapshot;
}

describe("web score presentation model", () => {
  test("maps an available report to display strings", () => {
    const report = scoreRepository(buildSnapshot());
    const view = presentScoreReport(report);

    expect(view.repositoryName).toBe("acme/demo");
    expect(view.available).toBe(true);
    expect(view.scoreText).toContain("/ 100");
    expect(view.headline).toContain("/ 100");
    expect(view.coverageText).toBe("100%");
    expect(view.confidenceText).toBe(`${report.confidence}%`);
    expect(view.factors).toHaveLength(5);
    expect(view.factors[0]?.scoreText).toMatch(/\/ 100$/);
    expect(view.factors[0]?.weightText).toBe("25%");
    expect(view.modelText).toContain("1.0.0");
    expect(view.recommendations.length).toBe(report.recommendations.length);
    expect(view.limitations.length).toBe(report.limitations.length);
  });

  test("maps an insufficient report without inventing a score", () => {
    const report = scoreRepository(zeroFactorSnapshot());
    const view = presentScoreReport(report);

    expect(view.available).toBe(false);
    expect(view.tone).toBe("insufficient");
    expect(view.scoreText).toBe("N/A");
    expect(view.headline).toBe(
      "Insufficient evidence for a reliable score",
    );
    expect(view.labelText).toBe("insufficient evidence");
    expect(view.coverageText).toBe("0%");
    expect(
      view.factors.every((factor) => factor.scoreText === "N/A"),
    ).toBe(true);
  });

  test("does not present a low-coverage numeric score as reliable", () => {
    const report = scoreRepository(lowCoverageSnapshot());
    expect(report.overallScore).not.toBeNull();
    expect(report.scoreLabel).toBe("insufficient");
    expect(report.coverage).toBe(20);

    const view = presentScoreReport(report);
    expect(view.available).toBe(false);
    expect(view.tone).toBe("insufficient");
    expect(view.scoreText).toBe("N/A");
    expect(view.labelText).toBe("insufficient coverage");
    expect(view.headline).toBe(
      "Insufficient coverage for a reliable score",
    );
    expect(view.coverageText).toBe("20%");
  });

  test("returns copies rather than mutating the report", () => {
    const report = scoreRepository(buildSnapshot());
    const view = presentScoreReport(report);
    view.strengths.push("injected");
    view.limitations.push("injected");
    view.recommendations[0]?.evidence.push("injected");

    expect(report.strengths).not.toContain("injected");
    expect(report.limitations).not.toContain("injected");
    expect(
      report.recommendations[0]?.evidence,
    ).not.toContain("injected");
  });
});
