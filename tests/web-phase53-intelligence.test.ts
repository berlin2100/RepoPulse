import { describe, expect, test } from "bun:test";
import type {
  RepositoryIntelligenceReportDTO,
  RepositoryHistoryRecordDTO,
  RepositoryTrendsDTO,
  ScoreRecommendationDTO,
} from "@repopulse/shared";
import { computeRepositoryTrends } from "@repopulse/history";
import { riskSectionHtml } from "../apps/web/src/components/RiskSection";
import { codeQualitySectionHtml } from "../apps/web/src/components/CodeQualitySection";
import { trendsSectionHtml } from "../apps/web/src/components/TrendsSection";
import { recommendationsHtml } from "../apps/web/src/components/Recommendations";
import { isRepositoryTrendsDTO } from "../apps/web/src/api/validate";
import { DashboardController, type DashboardState } from "../apps/web/src/state/dashboard";
import type { ApiClient, ApiError, ApiResponse } from "../apps/web/src/api/client";
import { makeReport } from "./helpers/reports";

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                    */
/* -------------------------------------------------------------------------- */

function makeRecord(
  capturedAt: string,
  overallScore: number | null,
  options: { id?: string; model?: string; factorScore?: number } = {},
): RepositoryHistoryRecordDTO {
  return {
    recordSchemaVersion: "1.0",
    id: options.id ?? `id-${capturedAt}`,
    repository: {
      id: 1,
      name: "demo",
      fullName: "acme/demo",
      htmlUrl: "https://github.com/acme/demo",
    },
    capturedAt,
    overallScore,
    scoreLabel: overallScore === null ? "insufficient" : "good",
    coverage: 90,
    confidence: 80,
    factors: [
      {
        id: "maintenance",
        score: options.factorScore ?? 70,
        weight: 0.2,
        available: true,
        confidence: 80,
      },
    ],
    scoringModelVersion: options.model ?? "1.0.0",
    reportSchemaVersion: "1.0",
  };
}

function trendsFor(
  records: RepositoryHistoryRecordDTO[],
): RepositoryTrendsDTO {
  return computeRepositoryTrends(
    "acme/demo",
    "https://github.com/acme/demo",
    records,
    "2026-12-12T00:00:00.000Z",
  );
}

function improvingTrends(): RepositoryTrendsDTO {
  return trendsFor([
    makeRecord("2026-12-01T00:00:00.000Z", 60, { factorScore: 50 }),
    makeRecord("2026-12-02T00:00:00.000Z", 75, { factorScore: 70 }),
  ]);
}

function decliningTrends(): RepositoryTrendsDTO {
  return trendsFor([
    makeRecord("2026-12-01T00:00:00.000Z", 80, { factorScore: 80 }),
    makeRecord("2026-12-02T00:00:00.000Z", 70, { factorScore: 60 }),
  ]);
}

function stableTrends(): RepositoryTrendsDTO {
  return trendsFor([
    makeRecord("2026-12-01T00:00:00.000Z", 80, { factorScore: 70 }),
    makeRecord("2026-12-02T00:00:00.000Z", 80, { factorScore: 70 }),
  ]);
}

function insufficientTrends(): RepositoryTrendsDTO {
  return trendsFor([makeRecord("2026-12-01T00:00:00.000Z", 80)]);
}

function mismatchedModelTrends(): RepositoryTrendsDTO {
  return trendsFor([
    makeRecord("2026-12-01T00:00:00.000Z", 60, { model: "1.0.0" }),
    makeRecord("2026-12-02T00:00:00.000Z", 70, { model: "2.0.0" }),
  ]);
}

function report(): RepositoryIntelligenceReportDTO {
  return makeReport("acme/demo", { analyzedAt: "2026-12-02T00:00:00.000Z" });
}

/* -------------------------------------------------------------------------- */
/* Risk section                                                                */
/* -------------------------------------------------------------------------- */

describe("RiskSection", () => {
  test("renders populated risk data from the report DTO", () => {
    const r = report();
    // The real scoring pipeline attaches a risk assessment.
    expect(r.risks).toBeDefined();
    const html = riskSectionHtml(r.risks, "en");
    expect(html).toContain("Repository Risks");
    expect(html).toContain("risk-item");
    // Every rendered risk preserves the backend level label.
    expect(html).toMatch(/Low|Moderate|High|Unknown/);
  });

  test("renders an explicit unavailable state when no risk data exists", () => {
    const html = riskSectionHtml(undefined, "en");
    expect(html).toContain("Repository Risks");
    expect(html).toContain("Risk assessment is not available from stored history");
    expect(html).toContain("do not store risk observations");
    expect(html).not.toContain("risk-item");
  });

  test("renders an empty-risk message without fabricating risks", () => {
    const r = report();
    const emptyRisks = { ...r.risks!, risks: [] };
    const html = riskSectionHtml(emptyRisks, "en");
    expect(html).toContain("No risks identified");
    expect(html).not.toContain("risk-item");
  });
});

/* -------------------------------------------------------------------------- */
/* Code quality section                                                        */
/* -------------------------------------------------------------------------- */

describe("CodeQualitySection", () => {
  test("renders observations from the report DTO", () => {
    const r = report();
    expect(r.codeQuality).toBeDefined();
    const html = codeQualitySectionHtml(r.codeQuality, "en");
    expect(html).toContain("Code Quality");
    expect(html).toContain("observation-item");
    expect(html).toContain("Structure");
    expect(html).toContain("Tooling");
    expect(html).toContain("Maintainability");
  });

  test("renders an explicit unavailable state when no observations exist", () => {
    const html = codeQualitySectionHtml(undefined, "en");
    expect(html).toContain("Code Quality");
    expect(html).toContain("Code quality observations are not available from stored history");
    expect(html).not.toContain("observation-item");
  });
});

/* -------------------------------------------------------------------------- */
/* Recommendations                                                             */
/* -------------------------------------------------------------------------- */

describe("Recommendations presentation", () => {
  const base: ScoreRecommendationDTO = {
    id: "rec-1",
    priority: "high",
    category: "documentation",
    title: "Add a README",
    description: "A README helps users understand the project.",
    reason: "No README detected.",
    evidence: ["readme"],
  };

  test("renders optional severity, priority rank, and evidence identifiers", () => {
    const rec: ScoreRecommendationDTO = {
      ...base,
      severity: "high",
      priorityRank: 1,
      evidenceIds: ["readme", "docs-index"],
    };
    const html = recommendationsHtml([rec], "en");
    expect(html).toContain("Add a README");
    expect(html).toContain("#1");
    expect(html).toContain("High");
    expect(html).toContain("Evidence IDs");
    expect(html).toContain("readme, docs-index");
  });

  test("renders safely when optional fields are absent", () => {
    const html = recommendationsHtml([base], "en");
    expect(html).toContain("Add a README");
    expect(html).not.toContain("Evidence IDs");
    expect(html).not.toContain("recommendation-severity");
    expect(html).not.toContain("recommendation-rank");
  });

  test("preserves backend order", () => {
    const recs: ScoreRecommendationDTO[] = [
      { ...base, id: "first", title: "First rec" },
      { ...base, id: "second", title: "Second rec" },
    ];
    const html = recommendationsHtml(recs, "en");
    expect(html.indexOf("First rec")).toBeLessThan(html.indexOf("Second rec"));
  });

  test("renders an empty-state message", () => {
    const html = recommendationsHtml([], "en");
    expect(html).toContain("No recommendations");
  });
});

/* -------------------------------------------------------------------------- */
/* Trends section                                                              */
/* -------------------------------------------------------------------------- */

describe("TrendsSection", () => {
  test("renders an improving trend", () => {
    const html = trendsSectionHtml(improvingTrends(), "en");
    expect(html).toContain("Historical Trends");
    expect(html).toContain("Improving");
    expect(html).toContain("trend-up");
  });

  test("renders a declining trend", () => {
    const html = trendsSectionHtml(decliningTrends(), "en");
    expect(html).toContain("Declining");
    expect(html).toContain("trend-down");
  });

  test("renders a stable trend", () => {
    const html = trendsSectionHtml(stableTrends(), "en");
    expect(html).toContain("Stable");
    expect(html).toContain("trend-flat");
  });

  test("renders insufficient data without treating it as stable or zero", () => {
    const html = trendsSectionHtml(insufficientTrends(), "en");
    expect(html).toContain("Insufficient Data");
    expect(html).toContain("trend-insufficient");
    expect(html).not.toContain("trend-up");
    expect(html).not.toContain("trend-flat");
  });

  test("surfaces model-version incompatibility warning", () => {
    const html = trendsSectionHtml(mismatchedModelTrends(), "en");
    expect(html).toContain("Scoring model versions differ");
  });

  test("explains risk and code-quality historical unavailability", () => {
    const trends = improvingTrends();
    expect(trends.risks.status).toBe("unavailable_from_stored_history");
    expect(trends.codeQuality.status).toBe("unavailable_from_stored_history");
    const html = trendsSectionHtml(trends, "en");
    expect(html).toContain("Risk Trends");
    expect(html).toContain("Code Quality Trends");
    expect(html).toContain("not persisted");
    expect(html).toContain("not persisted");
  });

  test("renders an unavailable state when trends are null", () => {
    const html = trendsSectionHtml(null, "en");
    expect(html).toContain("Historical Trends");
    expect(html).toContain("Trend data unavailable");
  });

  test("renders Persian (RTL locale) labels when locale is fa", () => {
    const html = trendsSectionHtml(improvingTrends(), "fa");
    expect(html).toContain("روندهای تاریخی");
    expect(html).toContain("بهبودی");
  });
});

/* -------------------------------------------------------------------------- */
/* Trends DTO validation                                                       */
/* -------------------------------------------------------------------------- */

describe("isRepositoryTrendsDTO", () => {
  test("accepts a valid trends payload", () => {
    expect(isRepositoryTrendsDTO(improvingTrends())).toBe(true);
  });

  test("rejects malformed payloads", () => {
    expect(isRepositoryTrendsDTO(null)).toBe(false);
    expect(isRepositoryTrendsDTO({})).toBe(false);
    expect(
      isRepositoryTrendsDTO({ ...improvingTrends(), overall: {} }),
    ).toBe(false);
    expect(
      isRepositoryTrendsDTO({ ...improvingTrends(), factors: "nope" }),
    ).toBe(false);
    expect(
      isRepositoryTrendsDTO({
        ...improvingTrends(),
        risks: { status: "available", reason: "" },
      }),
    ).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* DashboardController integration                                            */
/* -------------------------------------------------------------------------- */

function fakeClient(options: {
  score: () => Promise<ApiResponse<RepositoryIntelligenceReportDTO>>;
  trends?: () => Promise<ApiResponse<RepositoryTrendsDTO>>;
}): ApiClient {
  return {
    async score() {
      return options.score();
    },
    async trends() {
      if (options.trends) return options.trends();
      throw new Error("trends not configured");
    },
    abort() {},
  } as unknown as ApiClient;
}

function collectStates(): { states: DashboardState[]; onChange: (s: DashboardState) => void } {
  const states: DashboardState[] = [];
  return { states, onChange: (s) => states.push(s) };
}

describe("DashboardController trends integration", () => {
  test("attaches trends to a successful report", async () => {
    const trends = improvingTrends();
    const client = fakeClient({
      score: async () => ({ data: report(), error: null }),
      trends: async () => ({ data: trends, error: null }),
    });
    const { states, onChange } = collectStates();
    const controller = new DashboardController({ onStateChange: onChange }, client);

    await controller.search("acme/demo");
    const last = states[states.length - 1];
    expect(last?.status).toBe("success");
    if (last?.status === "success") {
      expect(last.trends).not.toBeNull();
      expect(last.trends?.overall.direction).toBe("improving");
    }
  });

  test("keeps the main report when the trends request fails", async () => {
    const client = fakeClient({
      score: async () => ({ data: report(), error: null }),
      trends: async () => ({
        data: null,
        error: { code: "internal_error", message: "boom", status: 500 } as ApiError,
      }),
    });
    const { states, onChange } = collectStates();
    const controller = new DashboardController({ onStateChange: onChange }, client);

    await controller.search("acme/demo");
    const last = states[states.length - 1];
    expect(last?.status).toBe("success");
    if (last?.status === "success") {
      expect(last.trends).toBeNull();
      expect(last.report.repository.fullName).toBe("acme/demo");
    }
  });

  test("keeps the main report when the trends call throws", async () => {
    const client = fakeClient({
      score: async () => ({ data: report(), error: null }),
      trends: async () => {
        throw new Error("network down");
      },
    });
    const { states, onChange } = collectStates();
    const controller = new DashboardController({ onStateChange: onChange }, client);

    await controller.search("acme/demo");
    const last = states[states.length - 1];
    expect(last?.status).toBe("success");
    if (last?.status === "success") expect(last.trends).toBeNull();
  });

  test("keeps the main report when the client has no trends capability", async () => {
    const client = {
      async score() {
        return { data: report(), error: null };
      },
      abort() {},
    } as unknown as ApiClient;
    const { states, onChange } = collectStates();
    const controller = new DashboardController({ onStateChange: onChange }, client);

    await controller.search("acme/demo");
    const last = states[states.length - 1];
    expect(last?.status).toBe("success");
    if (last?.status === "success") expect(last.trends).toBeNull();
  });

  test("switching repositories does not leak stale report/trends", async () => {
    const repoA = makeReport("acme/alpha", { analyzedAt: "2026-12-01T00:00:00.000Z" });
    const repoB = makeReport("acme/beta", { analyzedAt: "2026-12-02T00:00:00.000Z" });
    let call = 0;
    const client = fakeClient({
      score: async () => {
        call += 1;
        return { data: call === 1 ? repoA : repoB, error: null };
      },
      trends: async () => ({ data: improvingTrends(), error: null }),
    });
    const { states, onChange } = collectStates();
    const controller = new DashboardController({ onStateChange: onChange }, client);

    await controller.search("acme/alpha");
    await controller.search("acme/beta");
    const last = states[states.length - 1];
    expect(last?.status).toBe("success");
    if (last?.status === "success") {
      expect(last.report.repository.fullName).toBe("acme/beta");
    }
  });

  test("invalid repository does not call the API or attach stale trends", async () => {
    let scoreCalls = 0;
    const client = fakeClient({
      score: async () => {
        scoreCalls += 1;
        return { data: report(), error: null };
      },
      trends: async () => ({ data: improvingTrends(), error: null }),
    });
    const { onChange } = collectStates();
    const controller = new DashboardController({ onStateChange: onChange }, client);

    await controller.search("not a repo");
    expect(scoreCalls).toBe(0);
    expect(controller.getState().status).toBe("error");
  });
});

/* -------------------------------------------------------------------------- */
/* RTL / LTR presentation                                                      */
/* -------------------------------------------------------------------------- */

describe("Localized presentation", () => {
  test("risk and code-quality sections localize for fa", () => {
    const risksHtml = riskSectionHtml(undefined, "fa");
    const cqHtml = codeQualitySectionHtml(undefined, "fa");
    expect(risksHtml).toContain("مخاطرات مخزن");
    expect(cqHtml).toContain("کیفیت کد");
  });

  test("English output is used for the en locale", () => {
    expect(riskSectionHtml(undefined, "en")).toContain("Repository Risks");
    expect(codeQualitySectionHtml(undefined, "en")).toContain("Code Quality");
  });
});
