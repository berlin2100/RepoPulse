import { describe, expect, test } from "bun:test";
import { scoreRepository } from "@repopulse/scoring";
import type { RepositoryIntelligenceReportDTO } from "@repopulse/shared";
import { buildSnapshot } from "./helpers/github";
import goldenReport from "./fixtures/scoring/golden-report.json";

describe("golden report", () => {
  test("matches the checked-in report for the default fixture snapshot", () => {
    const report = scoreRepository(buildSnapshot());
    expect(report).toEqual(
      goldenReport as unknown as RepositoryIntelligenceReportDTO,
    );
  });
});
