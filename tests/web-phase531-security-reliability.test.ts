import { describe, expect, test } from "bun:test";
import type {
  RepositoryHistoryRecordDTO,
  RepositoryTrendsDTO,
  RepositoryRiskAssessmentDTO,
  CodeQualityObservationsDTO,
  ScoreRecommendationDTO,
} from "@repopulse/shared";
import { computeRepositoryTrends } from "@repopulse/history";
import { riskSectionHtml } from "../apps/web/src/components/RiskSection";
import { codeQualitySectionHtml } from "../apps/web/src/components/CodeQualitySection";
import { trendsSectionHtml } from "../apps/web/src/components/TrendsSection";
import { recommendationsHtml } from "../apps/web/src/components/Recommendations";
import { isRepositoryIntelligenceReportDTO, isRepositoryTrendsDTO } from "../apps/web/src/api/validate";
import { escapeHtml, safeHttpUrl } from "../apps/web/src/utils/helpers";
import {
  DashboardController,
  type DashboardState,
} from "../apps/web/src/state/dashboard";
import type { ApiClient, ApiResponse } from "../apps/web/src/api/client";
import type { RepositoryIntelligenceReportDTO } from "@repopulse/shared";
import { makeReport } from "./helpers/reports";

/* -------------------------------------------------------------------------- */
/* HTML inertness harness                                                      */
/* -------------------------------------------------------------------------- */

interface HtmlScan {
  tags: string[];
  handlers: string[];
  dangerousValues: string[];
}

const DANGEROUS_TAGS = new Set(["script", "iframe", "object", "embed", "base", "meta", "link"]);

/**
 * Parse an HTML fragment with Bun's built-in HTMLRewriter (no DOM required)
 * and collect any structural evidence that untrusted input became executable
 * markup: dangerous element tags, inline `on*` handlers, or dangerous URLs.
 */
async function scanHtml(html: string): Promise<HtmlScan> {
  const tags: string[] = [];
  const handlers: string[] = [];
  const dangerousValues: string[] = [];

  const rewriter = new HTMLRewriter().on("*", {
    element(element) {
      tags.push(element.tagName.toLowerCase());
      for (const [name, value] of element.attributes) {
        const attr = name.toLowerCase();
        if (attr.startsWith("on")) {
          handlers.push(`${element.tagName}[${attr}]`);
        }
        if (
          /^\s*(javascript|vbscript|data):/i.test(value) ||
          /expression\s*\(/i.test(value)
        ) {
          dangerousValues.push(`${element.tagName}[${attr}=${value}]`);
        }
      }
    },
  });

  await rewriter.transform(new Response(html)).text();
  return { tags, handlers, dangerousValues };
}

async function expectInert(html: string): Promise<void> {
  const scan = await scanHtml(html);
  const scripts = scan.tags.filter((tag) => DANGEROUS_TAGS.has(tag));
  expect(scripts).toEqual([]);
  expect(scan.handlers).toEqual([]);
  expect(scan.dangerousValues).toEqual([]);
}

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                    */
/* -------------------------------------------------------------------------- */

const hostile = `<script>window.__xss=1</script>`;
const hostileAttr = `x" onmouseover="window.__xss=2`;
const hostileImg = `<img src=x onerror="window.__xss=3">`;

function record(
  capturedAt: string,
  overallScore: number | null,
  factorScore = 70,
): RepositoryHistoryRecordDTO {
  return {
    recordSchemaVersion: "1.0",
    id: `id-${capturedAt}`,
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
        score: factorScore,
        weight: 0.2,
        available: true,
        confidence: 80,
      },
    ],
    scoringModelVersion: "1.0.0",
    reportSchemaVersion: "1.0",
  };
}

function trends(records: RepositoryHistoryRecordDTO[]): RepositoryTrendsDTO {
  return computeRepositoryTrends(
    "acme/demo",
    "https://github.com/acme/demo",
    records,
    "2026-12-12T00:00:00.000Z",
  );
}

function hostileRiskAssessment(): RepositoryRiskAssessmentDTO {
  return {
    version: "1.0",
    generatedAt: "2026-12-12T00:00:00.000Z",
    summary: hostile,
    warnings: [hostileImg],
    risks: [
      {
        id: hostileAttr,
        category: hostile,
        level: `low" onmouseover="window.__xss=4` as never,
        title: hostile,
        rationale: [hostileImg],
        evidence: [
          {
            id: hostileAttr,
            label: hostileImg,
            source: "test",
            status: `present" onmouseover="window.__xss=5` as never,
            weight: 1,
            value: `"><script>window.__xss=6</script>`,
            explanation: hostile,
          },
        ],
        confidence: 50,
        dataAvailability: "partial",
        inferred: true,
      },
    ],
  };
}

function hostileCodeQuality(): CodeQualityObservationsDTO {
  const observation = {
    id: hostileAttr,
    label: hostileImg,
    status: `present" onmouseover="window.__xss=7` as never,
    value: `"><script>window.__xss=8</script>`,
    explanation: hostile,
  };
  return {
    version: "1.0",
    generatedAt: "2026-12-12T00:00:00.000Z",
    summary: hostile,
    languageSummary: {
      available: true,
      mainLanguage: hostileImg,
      totalBytes: 1234,
      topLanguages: [{ name: hostile, percentage: 50 }],
      note: hostileImg,
    },
    structure: [observation],
    tooling: [observation],
    maintainabilitySignals: [observation],
    limitations: [hostile],
  };
}

function hostileRecommendation(): ScoreRecommendationDTO {
  return {
    id: hostileAttr,
    priority: `high" onmouseover="window.__xss=9` as never,
    category: hostile,
    title: hostileImg,
    description: hostile,
    reason: hostileImg,
    evidence: [hostile],
    severity: `high" onmouseover="window.__xss=10` as never,
    priorityRank: `<script>window.__xss=11</script>` as never,
    evidenceIds: [hostileImg],
  };
}

function hostileTrends(): RepositoryTrendsDTO {
  const base = trends([
    record("2026-12-01T00:00:00.000Z", 60, 50),
    record("2026-12-02T00:00:00.000Z", 75, 70),
  ]);
  return {
    ...base,
    warnings: [hostileImg],
    overall: {
      ...base.overall,
      explanation: hostile,
      previousCapturedAt: `2026-12-01${hostile}`,
      latestCapturedAt: hostileImg,
    },
    factors: base.factors.map((factor) => ({
      ...factor,
      id: hostileAttr,
      name: hostileImg,
      explanation: hostile,
    })),
    risks: { status: "unavailable_from_stored_history", reason: hostile },
    codeQuality: { status: "unavailable_from_stored_history", reason: hostileImg },
  };
}

function report(fullName = "acme/demo"): RepositoryIntelligenceReportDTO {
  return makeReport(fullName, { analyzedAt: "2026-12-02T00:00:00.000Z" });
}

/* -------------------------------------------------------------------------- */
/* Section 2 — HTML injection / XSS                                            */
/* -------------------------------------------------------------------------- */

describe("HTML injection resistance", () => {
  test("risk section stays inert with hostile DTO values", async () => {
    const html = riskSectionHtml(hostileRiskAssessment(), "en");
    await expectInert(html);
    // Text is still rendered, but only as escaped text.
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });

  test("code-quality section stays inert with hostile DTO values", async () => {
    const html = codeQualitySectionHtml(hostileCodeQuality(), "en");
    await expectInert(html);
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });

  test("recommendations stay inert with hostile DTO and optional metadata", async () => {
    const html = recommendationsHtml([hostileRecommendation()], "en");
    await expectInert(html);
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });

  test("trends section stays inert with hostile DTO values and timestamps", async () => {
    const html = trendsSectionHtml(hostileTrends(), "en");
    await expectInert(html);
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });

  test("all four builders stay inert for Persian output too", async () => {
    await expectInert(riskSectionHtml(hostileRiskAssessment(), "fa"));
    await expectInert(codeQualitySectionHtml(hostileCodeQuality(), "fa"));
    await expectInert(recommendationsHtml([hostileRecommendation()], "fa"));
    await expectInert(trendsSectionHtml(hostileTrends(), "fa"));
  });

  test("attribute-context quotes cannot break out of class attributes", async () => {
    const riskHtml = riskSectionHtml(hostileRiskAssessment(), "en");
    const recHtml = recommendationsHtml([hostileRecommendation()], "en");
    // The injection attempt must be encoded, never present as a real attribute.
    expect(riskHtml).not.toContain('onmouseover="');
    expect(recHtml).not.toContain('onmouseover="');
    expect(riskHtml).toContain("&quot;");
  });
});

describe("safeHttpUrl", () => {
  test("accepts absolute http and https URLs", () => {
    expect(safeHttpUrl("https://github.com/acme/demo")).toBe(
      "https://github.com/acme/demo",
    );
    expect(safeHttpUrl("http://example.com/x")).toBe("http://example.com/x");
  });

  test("rejects executable and non-navigable schemes", () => {
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("JavaScript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeHttpUrl("vbscript:msgbox(1)")).toBeNull();
    expect(safeHttpUrl("//evil.example.com/path")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
    expect(safeHttpUrl("")).toBeNull();
  });
});

describe("escapeHtml", () => {
  test("escapes every HTML-significant character", () => {
    expect(escapeHtml(`<>&"'`)).toBe("&lt;&gt;&amp;&quot;&#39;");
  });
});

/* -------------------------------------------------------------------------- */
/* Section 4 — runtime DTO validation                                          */
/* -------------------------------------------------------------------------- */

describe("isRepositoryIntelligenceReportDTO malformed inputs", () => {
  function validReport() {
    return makeReport("acme/demo", { analyzedAt: "2026-12-02T00:00:00.000Z" });
  }

  test("accepts a valid report with risks and codeQuality", () => {
    const r = validReport();
    expect(isRepositoryIntelligenceReportDTO(r)).toBe(true);
  });

  test("accepts a valid report without optional risks and codeQuality", () => {
    const r = validReport();
    const { risks, codeQuality, ...rest } = r;
    expect(isRepositoryIntelligenceReportDTO(rest)).toBe(true);
  });

  test("rejects malformed risks: not an object", () => {
    const r = { ...validReport(), risks: "not-an-object" };
    expect(isRepositoryIntelligenceReportDTO(r)).toBe(false);
  });

  test("rejects malformed risks: missing version", () => {
    const r = {
      ...validReport(),
      risks: { generatedAt: "x", summary: "y", risks: [], warnings: [] },
    };
    expect(isRepositoryIntelligenceReportDTO(r)).toBe(false);
  });

  test("rejects malformed risks: invalid level enum", () => {
    const r = {
      ...validReport(),
      risks: {
        version: "1.0",
        generatedAt: "2026-12-02T00:00:00.000Z",
        summary: "s",
        risks: [{ id: "x", category: "y", level: "invalid", title: "t", rationale: [], evidence: [], confidence: 1, dataAvailability: "sufficient", inferred: false }],
        warnings: [],
      },
    };
    expect(isRepositoryIntelligenceReportDTO(r)).toBe(false);
  });

  test("rejects malformed risks: missing required fields", () => {
    const baseRisks = {
      version: "1.0",
      generatedAt: "2026-12-02T00:00:00.000Z",
      summary: "s",
      risks: [{ id: "x", category: "y", level: "low", title: "t", rationale: [], evidence: [], confidence: 1, dataAvailability: "sufficient", inferred: false }],
      warnings: [],
    };
    for (const key of ["id", "category", "level", "title", "rationale", "evidence", "confidence", "dataAvailability", "inferred"]) {
      const bad = { ...baseRisks, risks: [{ ...baseRisks.risks[0]! }] };
      delete (bad.risks[0] as Record<string, unknown>)[key];
      expect(isRepositoryIntelligenceReportDTO({ ...validReport(), risks: bad.risks })).toBe(false);
    }
  });

  test("rejects malformed codeQuality: not an object", () => {
    const r = { ...validReport(), codeQuality: { summary: 1 } };
    expect(isRepositoryIntelligenceReportDTO(r)).toBe(false);
  });

  test("rejects malformed codeQuality: missing languageSummary", () => {
    const r = {
      ...validReport(),
      codeQuality: { version: "1.0", generatedAt: "x", summary: "y", structure: [], tooling: [], maintainabilitySignals: [], limitations: [] },
    };
    expect(isRepositoryIntelligenceReportDTO(r)).toBe(false);
  });

  test("rejects malformed codeQuality: invalid observation status", () => {
    const r = {
      ...validReport(),
      codeQuality: {
        version: "1.0",
        generatedAt: "2026-12-02T00:00:00.000Z",
        summary: "s",
        languageSummary: { available: true, mainLanguage: "TypeScript", totalBytes: 100, topLanguages: [], note: "n" },
        structure: [{ id: "x", label: "y", status: "invalid", value: null, explanation: "e" }],
        tooling: [],
        maintainabilitySignals: [],
        limitations: [],
      },
    };
    expect(isRepositoryIntelligenceReportDTO(r)).toBe(false);
  });

  test("rejects malformed codeQuality: missing required observation fields", () => {
    const baseCq = {
      version: "1.0",
      generatedAt: "2026-12-02T00:00:00.000Z",
      summary: "s",
      languageSummary: { available: true, mainLanguage: "TypeScript", totalBytes: 100, topLanguages: [], note: "n" },
      structure: [{ id: "x", label: "y", status: "present", value: null, explanation: "e" }],
      tooling: [],
      maintainabilitySignals: [],
      limitations: [],
    };
    for (const key of ["id", "label", "status", "explanation"]) {
      const bad = { ...baseCq, structure: [{ ...baseCq.structure[0]! }] };
      delete (bad.structure[0] as Record<string, unknown>)[key];
      expect(isRepositoryIntelligenceReportDTO({ ...validReport(), codeQuality: bad })).toBe(false);
    }
  });
});

describe("isRepositoryTrendsDTO malformed inputs", () => {
  const valid = trends([
    record("2026-12-01T00:00:00.000Z", 60, 50),
    record("2026-12-02T00:00:00.000Z", 75, 70),
  ]);

  test("accepts a valid payload and a payload with extra properties", () => {
    expect(isRepositoryTrendsDTO(valid)).toBe(true);
    expect(
      isRepositoryTrendsDTO({ ...valid, unexpected: { nested: true } }),
    ).toBe(true);
  });

  test("rejects null, undefined, primitives, and arrays", () => {
    for (const value of [null, undefined, 0, 1, "x", true, [], [{}, {}]]) {
      expect(isRepositoryTrendsDTO(value)).toBe(false);
    }
  });

  test("rejects missing required top-level properties", () => {
    for (const key of [
      "schemaVersion",
      "computedAt",
      "repository",
      "overall",
      "factors",
      "risks",
      "codeQuality",
      "warnings",
    ]) {
      const copy: Record<string, unknown> = { ...valid };
      delete copy[key];
      expect(isRepositoryTrendsDTO(copy)).toBe(false);
    }
  });

  test("rejects invalid trend directions", () => {
    expect(
      isRepositoryTrendsDTO({
        ...valid,
        overall: { ...valid.overall, direction: "sideways" },
      }),
    ).toBe(false);
  });

  test("rejects NaN and Infinity numeric values", () => {
    expect(
      isRepositoryTrendsDTO({
        ...valid,
        overall: { ...valid.overall, absoluteChange: Number.NaN },
      }),
    ).toBe(false);
    expect(
      isRepositoryTrendsDTO({
        ...valid,
        overall: { ...valid.overall, percentChange: Number.POSITIVE_INFINITY },
      }),
    ).toBe(false);
    expect(
      isRepositoryTrendsDTO({
        ...valid,
        overall: {
          ...valid.overall,
          dataSufficiency: {
            ...valid.overall.dataSufficiency,
            recordCount: Number.NEGATIVE_INFINITY,
          },
        },
      }),
    ).toBe(false);
  });

  test("rejects malformed factor entries", () => {
    const factor = valid.factors[0]!;
    const bad = [
      { ...factor, direction: "unknown" },
      { ...factor, previousScore: "nope" },
      { ...factor, latestAvailable: "yes" },
      { ...factor, name: 42 },
      { ...factor, explanation: undefined },
    ];
    for (const entry of bad) {
      expect(isRepositoryTrendsDTO({ ...valid, factors: [entry] })).toBe(false);
    }
    expect(isRepositoryTrendsDTO({ ...valid, factors: "nope" })).toBe(false);
  });

  test("rejects malformed unavailable sections", () => {
    expect(
      isRepositoryTrendsDTO({
        ...valid,
        risks: { status: "available", reason: "x" },
      }),
    ).toBe(false);
    expect(
      isRepositoryTrendsDTO({
        ...valid,
        codeQuality: { status: "unavailable_from_stored_history" },
      }),
    ).toBe(false);
  });

  test("rejects invalid warnings and repository shapes", () => {
    expect(isRepositoryTrendsDTO({ ...valid, warnings: [1, 2] })).toBe(false);
    expect(isRepositoryTrendsDTO({ ...valid, repository: null })).toBe(false);
    expect(isRepositoryTrendsDTO({ ...valid, repository: {} })).toBe(false);
  });

  test("accepts a factor without the optional name field", () => {
    const factor = { ...valid.factors[0]! };
    delete (factor as { name?: string }).name;
    expect(isRepositoryTrendsDTO({ ...valid, factors: [factor] })).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* Section 5 — rendering and accessibility                                     */
/* -------------------------------------------------------------------------- */

describe("rendering and accessibility", () => {
  test("expandable content uses semantic details/summary", () => {
    const risk = riskSectionHtml(hostileRiskAssessment(), "en");
    const codeQuality = codeQualitySectionHtml(hostileCodeQuality(), "en");
    const rec = recommendationsHtml([hostileRecommendation()], "en");
    const trend = trendsSectionHtml(hostileTrends(), "en");
    for (const html of [risk, codeQuality, rec, trend]) {
      expect(html).toContain("<details");
      expect(html).toContain("<summary>");
    }
  });

  test("risk severity is conveyed as text, not color alone", () => {
    const html = riskSectionHtml(report().risks, "en");
    expect(html).toMatch(/Low|Moderate|High|Unknown/);
  });

  test("localized labels switch between Persian and English", () => {
    expect(riskSectionHtml(undefined, "fa")).toContain("مخاطرات مخزن");
    expect(codeQualitySectionHtml(undefined, "fa")).toContain("کیفیت کد");
    expect(trendsSectionHtml(null, "fa")).toContain("روندهای تاریخی");
    expect(riskSectionHtml(undefined, "en")).toContain("Repository Risks");
    expect(codeQualitySectionHtml(undefined, "en")).toContain("Code Quality");
    expect(trendsSectionHtml(null, "en")).toContain("Historical Trends");
  });

  test("long unbroken identifiers are escaped and preserved as text", async () => {
    const longId = "a".repeat(400) + hostileImg;
    const assessment = hostileRiskAssessment();
    assessment.risks[0]!.id = longId;
    const html = riskSectionHtml(assessment, "en");
    await expectInert(html);
    expect(html).toContain("a".repeat(400));
  });
});

/* -------------------------------------------------------------------------- */
/* Section 6 — API failure isolation + async races                             */
/* -------------------------------------------------------------------------- */

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

interface ScoreCall {
  repository: string;
  deferred: Deferred<ApiResponse<RepositoryIntelligenceReportDTO>>;
}

interface TrendsCall {
  owner: string;
  repository: string;
  deferred: Deferred<ApiResponse<RepositoryTrendsDTO>>;
}

class DeferredClient {
  scoreCalls: ScoreCall[] = [];
  trendsCalls: TrendsCall[] = [];
  aborts = 0;

  async score(repository: string): Promise<ApiResponse<RepositoryIntelligenceReportDTO>> {
    const pending = deferred<ApiResponse<RepositoryIntelligenceReportDTO>>();
    this.scoreCalls.push({ repository, deferred: pending });
    return pending.promise;
  }

  async trends(owner: string, repository: string): Promise<ApiResponse<RepositoryTrendsDTO>> {
    const pending = deferred<ApiResponse<RepositoryTrendsDTO>>();
    this.trendsCalls.push({ owner, repository, deferred: pending });
    return pending.promise;
  }

  abort(): void {
    this.aborts += 1;
  }
}

function controllerWith(client: DeferredClient): {
  controller: DashboardController;
  states: DashboardState[];
} {
  const states: DashboardState[] = [];
  const controller = new DashboardController(
    { onStateChange: (state) => states.push(state) },
    client as unknown as ApiClient,
  );
  return { controller, states };
}

function successStates(states: DashboardState[]) {
  return states.filter(
    (state): state is Extract<DashboardState, { status: "success" }> =>
      state.status === "success",
  );
}

describe("async race and repository switching", () => {
  test("a superseded search cannot overwrite a newer repository (reverse resolution)", async () => {
    const client = new DeferredClient();
    const { controller, states } = controllerWith(client);

    const first = controller.search("acme/alpha");
    const second = controller.search("acme/beta");

    // Both requests were started (the second is not silently dropped).
    expect(client.scoreCalls.map((call) => call.repository)).toEqual([
      "acme/alpha",
      "acme/beta",
    ]);
    expect(client.aborts).toBeGreaterThanOrEqual(1);

    const betaReport = report("acme/beta");
    const betaTrends = trends([record("2026-12-02T00:00:00.000Z", 70)]);

    // Resolve the NEWER request first.
    client.scoreCalls[1]!.deferred.resolve({ data: betaReport, error: null });
    client.trendsCalls[1]!.deferred.resolve({ data: betaTrends, error: null });
    await second;

    expect(controller.getState().status).toBe("success");

    // Resolve the OLDER request afterwards; it must be ignored entirely.
    client.scoreCalls[0]!.deferred.resolve({
      data: report("acme/alpha"),
      error: null,
    });
    client.trendsCalls[0]!.deferred.resolve({
      data: trends([record("2026-12-01T00:00:00.000Z", 60)]),
      error: null,
    });
    await first;

    const final = controller.getState();
    expect(final.status).toBe("success");
    if (final.status === "success") {
      expect(final.report.repository.fullName).toBe("acme/beta");
      expect(final.trends?.overall.latestScore).toBe(70);
    }

    const successes = successStates(states);
    expect(successes.every((state) => state.report.repository.fullName === "acme/beta")).toBe(true);
  });

  test("a previous trends response cannot attach to the newer repository", async () => {
    const client = new DeferredClient();
    const { controller } = controllerWith(client);

    const first = controller.search("acme/alpha");
    const second = controller.search("acme/beta");

    client.scoreCalls[1]!.deferred.resolve({ data: report("acme/beta"), error: null });
    client.trendsCalls[1]!.deferred.resolve({
      data: trends([record("2026-12-02T00:00:00.000Z", 72)]),
      error: null,
    });
    await second;

    // Score for alpha resolves, but alpha trends are still pending.
    client.scoreCalls[0]!.deferred.resolve({ data: report("acme/alpha"), error: null });
    client.trendsCalls[0]!.deferred.resolve({
      data: trends([record("2026-12-01T00:00:00.000Z", 55)]),
      error: null,
    });
    await first;

    const final = controller.getState();
    expect(final.status).toBe("success");
    if (final.status === "success") {
      expect(final.report.repository.fullName).toBe("acme/beta");
      expect(final.trends?.overall.latestScore).toBe(72);
    }
  });

  test("same-repository concurrent searches still share one request", async () => {
    const client = new DeferredClient();
    const { controller } = controllerWith(client);

    const first = controller.search("acme/demo");
    const second = controller.search("acme/demo");

    expect(client.scoreCalls).toHaveLength(1);
    expect(client.trendsCalls).toHaveLength(1);
    expect(client.aborts).toBe(0);

    client.scoreCalls[0]!.deferred.resolve({ data: report("acme/demo"), error: null });
    client.trendsCalls[0]!.deferred.resolve({
      data: trends([record("2026-12-02T00:00:00.000Z", 80)]),
      error: null,
    });
    await Promise.all([first, second]);

    expect(controller.getState().status).toBe("success");
  });

  test("reset discards a pending response instead of overwriting initial state", async () => {
    const client = new DeferredClient();
    const { controller } = controllerWith(client);

    const pending = controller.search("acme/alpha");
    controller.reset();
    expect(controller.getState().status).toBe("initial");

    client.scoreCalls[0]!.deferred.resolve({ data: report("acme/alpha"), error: null });
    client.trendsCalls[0]!.deferred.resolve({
      data: trends([record("2026-12-01T00:00:00.000Z", 60)]),
      error: null,
    });
    await pending;

    expect(controller.getState().status).toBe("initial");
  });

  test("an invalid repository while idle does not call the API", async () => {
    const client = new DeferredClient();
    const { controller } = controllerWith(client);

    await controller.search("not a repo");

    expect(client.scoreCalls).toHaveLength(0);
    expect(controller.getState().status).toBe("error");
  });
});

describe("trends failure isolation", () => {
  test("a malformed trends payload is treated as unavailable", async () => {
    const client = new DeferredClient();
    const { controller } = controllerWith(client);

    const pending = controller.search("acme/demo");
    client.scoreCalls[0]!.deferred.resolve({ data: report(), error: null });
    client.trendsCalls[0]!.deferred.resolve({
      data: { not: "a trends dto" } as unknown as RepositoryTrendsDTO,
      error: null,
    });
    await pending;

    const state = controller.getState();
    expect(state.status).toBe("success");
    if (state.status === "success") {
      expect(state.trends).toBeNull();
      expect(state.report.repository.fullName).toBe("acme/demo");
    }
  });

  test("a trends error keeps the score report and leaves trends null", async () => {
    const client = new DeferredClient();
    const { controller } = controllerWith(client);

    const pending = controller.search("acme/demo");
    client.scoreCalls[0]!.deferred.resolve({ data: report(), error: null });
    client.trendsCalls[0]!.deferred.resolve({
      data: null,
      error: { code: "internal_error", message: "boom", status: 500 },
    });
    await pending;

    const state = controller.getState();
    expect(state.status).toBe("success");
    if (state.status === "success") {
      expect(state.trends).toBeNull();
    }
  });

  test("a score error is reported even when trends would have succeeded", async () => {
    const client = new DeferredClient();
    const { controller } = controllerWith(client);

    const pending = controller.search("acme/demo");
    client.scoreCalls[0]!.deferred.resolve({
      data: null,
      error: { code: "network_error", message: "unreachable", status: 503 },
    });
    client.trendsCalls[0]!.deferred.resolve({
      data: trends([record("2026-12-02T00:00:00.000Z", 80)]),
      error: null,
    });
    await pending;

    const state = controller.getState();
    expect(state.status).toBe("error");
    if (state.status === "error") {
      expect(state.errorCode).toBe("network_error");
    }
  });
});
