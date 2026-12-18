import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { ScoreRecommendationDTO, RepositoryTrendsDTO } from "@repopulse/shared";
import { createCoverageConfidenceBars, createFactorBarChart } from "../apps/web/src/charts";
import { FactorCards } from "../apps/web/src/components/FactorCards";
import { ScoreSummary } from "../apps/web/src/components/ScoreSummary";
import { riskSectionHtml } from "../apps/web/src/components/RiskSection";
import { codeQualitySectionHtml } from "../apps/web/src/components/CodeQualitySection";
import { trendsSectionHtml } from "../apps/web/src/components/TrendsSection";
import { recommendationsHtml } from "../apps/web/src/components/Recommendations";
import { makeReport } from "./helpers/reports";

const styles = readFileSync(new URL("../apps/web/styles.css", import.meta.url), "utf8");

function renderWithStubDocument(
  render: () => { innerHTML: string },
): string {
  const globalRecord = globalThis as unknown as Record<string, unknown>;
  const hadDocument = "document" in globalRecord;
  const previous = globalRecord.document;
  globalRecord.document = {
    createElement: () => ({
      className: "",
      innerHTML: "",
      setAttribute(_name: string, _value: string): void {},
    }),
  };
  try {
    return render().innerHTML;
  } finally {
    if (hadDocument) {
      globalRecord.document = previous;
    } else {
      delete globalRecord.document;
    }
  }
}

describe("factor score bars", () => {
  test("render semantic HTML rows instead of clipping SVG text", () => {
    const html = createFactorBarChart(
      [
        {
          id: "developmentActivity",
          name: "Development Activity",
          score: 82,
          weight: 0.25,
          available: true,
          confidence: 90,
        },
        {
          id: "maintenance",
          name: "Maintenance",
          score: 0,
          weight: 0.2,
          available: false,
          confidence: 30,
        },
      ],
      320,
      "fa",
    );

    expect(html).not.toContain("<svg");
    expect(html).not.toContain("<text");
    expect(html).toContain('class="factor-bars"');
    expect(html).toContain('class="factor-bar-row"');
    expect(html).toContain('class="factor-bar-row unavailable"');
    expect(html).toContain('class="factor-bar-label bidi-isolate" dir="auto"');
    expect(html).toContain('class="factor-bar-track"');
    expect(html).toContain('class="factor-bar-value bidi-isolate" dir="ltr"');
    expect(html).toContain("فعالیت توسعه");
    expect(html).toContain("نگهداری");
    expect(html).toContain("--bar-width: 82%");
    expect(html).toContain('aria-valuenow="82"');
    expect(html).toContain(">82<");
    expect(html).toContain(">—<");
    expect(html).not.toContain('role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="نگهداری"');
  });

  test("escape untrusted fallback factor names", () => {
    const html = createFactorBarChart(
      [
        {
          id: "custom",
          name: '<img src=x onerror="alert(1)">',
          score: 50,
          weight: 1,
          available: true,
          confidence: 50,
        },
      ],
      320,
      "en",
    );

    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });
});

describe("coverage and confidence bars", () => {
  test("render labels, tracks, and values as separate HTML areas", () => {
    const html = createCoverageConfidenceBars(80, 55, 300, "fa");

    expect(html).not.toContain("<svg");
    expect(html).toContain('class="coverage-bars"');
    expect(html).toContain('data-metric="coverage"');
    expect(html).toContain('data-metric="confidence"');
    expect(html).toContain('class="coverage-bar-label bidi-isolate" dir="auto"');
    expect(html).toContain('class="coverage-bar-track"');
    expect(html).toContain('class="coverage-bar-value bidi-isolate" dir="ltr"');
    expect(html).toContain("پوشش");
    expect(html).toContain("اطمینان");
    expect(html).toContain("--bar-width: 80%");
    expect(html).toContain("--bar-width: 55%");
    expect(html).toContain(">80%<");
    expect(html).toContain(">55%<");
    expect(html).toContain('aria-valuenow="80"');
    expect(html).toContain('aria-valuenow="55"');
  });

  test("clamp visual bar widths without changing displayed percentages", () => {
    const html = createCoverageConfidenceBars(140, -10, 300, "en");
    expect(html).toContain("--bar-width: 100%");
    expect(html).toContain("--bar-width: 0%");
    expect(html).toContain(">140%<");
    expect(html).toContain(">-10%<");
  });
});

describe("dashboard components keep RTL cards while isolating dynamic text", () => {
  test("FactorCards uses the HTML bar rows and isolates explanations and evidence", () => {
    const report = makeReport("acme/demo");
    const html = renderWithStubDocument(() => FactorCards({ factors: report.factors }));

    expect(html).toContain('class="factor-bars"');
    expect(html).toContain('class="factor-bar-row');
    expect(html).toContain('class="factor-explanation" dir="auto"');
    expect(html).toContain('class="evidence-label bidi-isolate" dir="auto"');
    expect(html).toContain('class="evidence-value bidi-isolate" dir="auto"');
    expect(html).toContain('<span class="bidi-isolate" dir="auto">');
    expect(html).not.toContain("<svg");
  });

  test("ScoreSummary uses HTML coverage bars and isolates the repository description", () => {
    const report = makeReport("acme/demo");
    const html = renderWithStubDocument(() => ScoreSummary({ report }));

    expect(html).toContain('class="repo-description" dir="auto"');
    expect(html).toContain('class="coverage-bars"');
    expect(html).toContain('class="coverage-bar-row"');
  });

  test("intelligence sections isolate English text without flipping whole cards", () => {
    const report = makeReport("acme/demo");

    const riskHtml = riskSectionHtml(report.risks, "fa");
    expect(riskHtml).toContain('class="risk-title bidi-isolate" dir="auto"');
    expect(riskHtml).toContain('class="risk-summary bidi-isolate" dir="auto"');
    expect(riskHtml).toContain('<span class="bidi-isolate" dir="auto">');
    const riskArticle = riskHtml.match(/<article class="risk-item"[^>]*>/)?.[0] ?? "";
    expect(riskArticle).not.toContain("dir=");

    const codeHtml = codeQualitySectionHtml(report.codeQuality, "fa");
    expect(codeHtml).toContain('class="observation-label bidi-isolate" dir="auto"');
    expect(codeHtml).toContain('class="observation-explanation" dir="auto"');
    expect(codeHtml).toContain('class="code-quality-overview" dir="auto"');
    expect(codeHtml).toContain('class="language-note" dir="auto"');

    const rec: ScoreRecommendationDTO = {
      id: "rec-1",
      priority: "high",
      category: "documentation",
      title: "Add a README",
      description: "A README helps users understand the project.",
      reason: "No README detected.",
      evidence: ["readme"],
      severity: "high",
      priorityRank: 1,
      evidenceIds: ["readme"],
    };
    const recHtml = recommendationsHtml([rec], "fa");
    expect(recHtml).toContain('class="recommendation-title bidi-isolate" dir="auto"');
    expect(recHtml).toContain('class="recommendation-description" dir="auto"');
    expect(recHtml).toContain('<p dir="auto">No README detected.</p>');
    expect(recHtml).toContain('class="recommendation-rank bidi-isolate" dir="ltr"');
    const recArticle = recHtml.match(/<article class="recommendation-item[^"]*"[^>]*>/)?.[0] ?? "";
    expect(recArticle).not.toContain("dir=");

    const trends = {
      schemaVersion: "1.0",
      computedAt: "2026-12-12T00:00:00.000Z",
      repository: {
        id: 1,
        name: "demo",
        fullName: "acme/demo",
        htmlUrl: "https://github.com/acme/demo",
      },
      overall: {
        previousScore: 60,
        latestScore: 75,
        previousCapturedAt: "2026-12-01T00:00:00.000Z",
        latestCapturedAt: "2026-12-02T00:00:00.000Z",
        absoluteChange: 15,
        percentChange: 25,
        direction: "improving",
        modelVersionChanged: false,
        explanation: "The score increased between snapshots.",
        dataSufficiency: {
          sufficient: true,
          recordCount: 2,
          minimumRequired: 2,
          notes: ["Two comparable records are stored."],
        },
      },
      factors: [],
      risks: {
        status: "unavailable_from_stored_history",
        reason: "Risk observations are not persisted in history records.",
      },
      codeQuality: {
        status: "unavailable_from_stored_history",
        reason: "Code quality observations are not persisted in history records.",
      },
      warnings: ["History contains a warning."],
    } as unknown as RepositoryTrendsDTO;
    const trendsHtml = trendsSectionHtml(trends, "fa");
    expect(trendsHtml).toContain('<p dir="auto">The score increased between snapshots.</p>');
    expect(trendsHtml).toContain('class="trend-unavailable-reason bidi-isolate" dir="auto"');
    expect(trendsHtml).toContain('<span class="bidi-isolate" dir="auto">History contains a warning.</span>');
  });
});

describe("mobile readability CSS regression guards", () => {
  test("progress rows use separated grid areas with a stacked narrow layout", () => {
    expect(styles).toMatch(
      /\.factor-bar-row,\s*\.coverage-bar-row\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(7rem, 10\.5rem\) minmax\(0, 1fr\) auto;/s,
    );
    expect(styles).toContain('"label label"');
    expect(styles).toContain('"track value"');
    expect(styles).toContain("grid-area: track;");
    expect(styles).toContain("grid-area: value;");
    expect(styles).not.toContain("text-overflow: ellipsis");
  });

  test("bidi isolation and wrapping rules cover dynamic content", () => {
    expect(styles).toMatch(
      /\[dir="auto"\],\s*\.bidi-isolate\s*\{[^}]*unicode-bidi:\s*isolate;/s,
    );
    expect(styles).toContain("overflow-wrap: anywhere;");
    expect(styles).toContain("word-break: break-word;");
    expect(styles).toMatch(/\.factor-bar-label,\s*\.coverage-bar-label\s*\{[^}]*overflow-wrap:\s*anywhere;/s);
    expect(styles).not.toMatch(/\.evidence-value\s*\{[^}]*direction:\s*ltr;/s);
  });

  test("narrow grids and controls no longer require overflowing minimum widths", () => {
    expect(styles).toContain("minmax(min(100%, 280px), 1fr)");
    expect(styles).not.toContain("minmax(280px, 1fr)");
    expect(styles).not.toContain("minmax(300px, 1fr)");
    expect(styles).toMatch(/\.repository-info\s*\{[^}]*min-width:\s*0;/s);
    expect(styles).toMatch(/\.search-input\s*\{[^}]*min-width:\s*0;/s);
    expect(styles).toContain(".comparison-factor-table-wrapper");
    expect(styles).toMatch(
      /\.search-form,\s*\.score-summary,\s*\.factor-cards,[\s\S]*?padding:\s*var\(--space\);/s,
    );
  });

  test("secondary text token meets WCAG AA contrast on all card backgrounds", () => {
    const token = (name: string): string => {
      const match = styles.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
      if (match?.[1] === undefined) throw new Error(`Missing CSS token ${name}`);
      return match[1];
    };
    const luminance = (hex: string): number => {
      const value = hex.slice(1);
      const channels = [0, 2, 4].map((offset) => {
        const channel = parseInt(value.slice(offset, offset + 2), 16) / 255;
        return channel <= 0.03928
          ? channel / 12.92
          : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return (
        0.2126 * (channels[0] ?? 0) +
        0.7152 * (channels[1] ?? 0) +
        0.0722 * (channels[2] ?? 0)
      );
    };
    const contrast = (foreground: string, background: string): number => {
      const a = luminance(foreground);
      const b = luminance(background);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };

    const dim = token("--text-dim");
    for (const backgroundToken of ["--bg", "--surface", "--surface-elevated"]) {
      expect(contrast(dim, token(backgroundToken))).toBeGreaterThanOrEqual(4.5);
    }
  });
});
