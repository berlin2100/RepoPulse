/**
 * Historical trends section component.
 *
 * Displays trends exactly as provided by the backend API.
 * Never fabricates, interpolates, or recalculates historical data.
 *
 * The HTML body is produced by a pure `trendsSectionHtml` function so it can
 * be unit-tested without a DOM, matching the dashboard's chart/util convention.
 */

import { getTranslations } from "../i18n/translations";
import { createHistoryLineChart, type HistoryChartPoint } from "../charts";
import { escapeHtml, formatNumber } from "../utils/helpers";
import type {
  RepositoryTrendsDTO,
  FactorTrendEntryDTO,
  OverallScoreTrendDTO,
} from "@repopulse/shared";

export interface TrendsSectionProps {
  trends: RepositoryTrendsDTO | null;
  locale?: "fa" | "en";
}

function trendLabel(
  direction: string,
  t: ReturnType<typeof getTranslations>,
): string {
  switch (direction) {
    case "improving":
      return t.trends.directions.improving;
    case "declining":
      return t.trends.directions.declining;
    case "stable":
      return t.trends.directions.stable;
    case "insufficient_data":
      return t.trends.directions.insufficientData;
    default:
      return t.trends.directions.unknown;
  }
}

function trendClass(direction: string): string {
  switch (direction) {
    case "improving":
      return "trend-up";
    case "declining":
      return "trend-down";
    case "stable":
      return "trend-flat";
    case "insufficient_data":
      return "trend-insufficient";
    default:
      return "trend-unknown";
  }
}

function trendColorVar(direction: string): string {
  switch (direction) {
    case "improving": return "var(--accent)";
    case "declining": return "var(--danger)";
    case "stable": return "var(--warning)";
    default: return "var(--text-dim)";
  }
}

function formatScore(
  score: number | null,
  t: ReturnType<typeof getTranslations>,
): string {
  if (score === null) return t.trends.notAvailable;
  return `${formatNumber(score)} / 100`;
}

function formatPercentChange(
  change: number | null,
  t: ReturnType<typeof getTranslations>,
): string {
  if (change === null) return t.trends.notComputed;
  const sign = change > 0 ? "+" : "";
  return `${sign}${formatNumber(change)}%`;
}

function renderOverallTrend(
  t: ReturnType<typeof getTranslations>,
  overall: OverallScoreTrendDTO,
): string {
  const direction = overall.direction;
  const label = trendLabel(direction, t);
  const cls = trendClass(direction);
  const hasNumericScores = overall.previousScore !== null && overall.latestScore !== null;

  const modelWarnings = overall.modelVersionChanged
    ? `<div class="trend-model-warning"><strong>${t.trends.modelMismatch}</strong></div>`
    : "";

  return `
    <div class="trend-overall ${cls}">
      <div class="trend-direction-badge" style="--trend-color: ${trendColorVar(direction)}">${escapeHtml(label)}</div>
      <div class="trend-scores">
        <div class="trend-score">
          <span class="trend-score-label">${t.trends.previousScore}</span>
          <span class="trend-score-value" dir="ltr">${formatScore(overall.previousScore, t)}</span>
          ${overall.previousCapturedAt ? `<span class="trend-score-meta" dir="ltr">${escapeHtml(overall.previousCapturedAt)}</span>` : ""}
        </div>
        <div class="trend-score">
          <span class="trend-score-label">${t.trends.latestScore}</span>
          <span class="trend-score-value" dir="ltr">${formatScore(overall.latestScore, t)}</span>
          ${overall.latestCapturedAt ? `<span class="trend-score-meta" dir="ltr">${escapeHtml(overall.latestCapturedAt)}</span>` : ""}
        </div>
      </div>
      ${hasNumericScores ? `
        <div class="trend-delta">
          <span class="trend-delta-label">${t.trends.absoluteChange}</span>
          <span class="trend-delta-value ${direction === "improving" ? "positive" : direction === "declining" ? "negative" : "neutral"}" dir="ltr">${overall.absoluteChange !== null ? (overall.absoluteChange > 0 ? "+" : "") + formatNumber(overall.absoluteChange) : "—"}</span>
          <span class="trend-delta-label">${t.trends.percentChange}</span>
          <span class="trend-delta-value ${direction === "improving" ? "positive" : direction === "declining" ? "negative" : "neutral"}" dir="ltr">${formatPercentChange(overall.percentChange, t)}</span>
        </div>
      ` : `
        <div class="trend-insufficient-note">${t.trends.insufficient}</div>
      `}
      <details class="trend-explanation">
        <summary>${t.trends.explanation}</summary>
        <p dir="auto">${escapeHtml(overall.explanation)}</p>
      </details>
      ${modelWarnings}
      <div class="trend-data-sufficiency">
        <span class="sufficiency-label">${t.trends.dataSufficiency}:</span>
        <span class="sufficiency-value ${overall.dataSufficiency.sufficient ? "sufficient" : "insufficient"}">${overall.dataSufficiency.sufficient ? t.trends.sufficient : t.trends.insufficientShort}</span>
        <span class="sufficiency-detail">(<span class="bidi-isolate" dir="ltr">${overall.dataSufficiency.recordCount}</span> ${t.trends.records}, ${t.trends.minimumRequired}: <span class="bidi-isolate" dir="ltr">${overall.dataSufficiency.minimumRequired}</span>)</span>
        ${overall.dataSufficiency.notes.length > 0 ? `<ul class="sufficiency-notes">${overall.dataSufficiency.notes.map((n) => `<li><span class="bidi-isolate" dir="auto">${escapeHtml(n)}</span></li>`).join("")}</ul>` : ""}
      </div>
    </div>
  `;
}

function renderFactorTrends(
  t: ReturnType<typeof getTranslations>,
  factors: readonly FactorTrendEntryDTO[],
): string {
  if (factors.length === 0) {
    return `<p class="trend-no-factors">${t.trends.noFactors}</p>`;
  }

  const factorLabels: Record<string, string> = {
    developmentActivity: t.factors.developmentActivity,
    maintenance: t.factors.maintenance,
    documentation: t.factors.documentation,
    testingAndCi: t.factors.testingAndCi,
    developerCommunity: t.factors.developerCommunity,
  };

  const items = factors.map((factor) => {
    const label = factorLabels[factor.id] ?? factor.name ?? factor.id;
    const direction = factor.direction;
    const labelText = trendLabel(direction, t);
    const cls = trendClass(direction);
    const hasNumeric = factor.previousScore !== null && factor.latestScore !== null;

    return `
      <article class="trend-factor ${cls}" data-factor="${escapeHtml(factor.id)}">
        <header class="trend-factor-header">
          <h4 class="trend-factor-name bidi-isolate" dir="auto">${escapeHtml(label)}</h4>
          <span class="trend-factor-badge bidi-isolate" dir="auto">${escapeHtml(labelText)}</span>
        </header>
        <div class="trend-factor-scores">
          <div class="trend-factor-score">
            <span class="trend-score-label">${t.trends.previousScore}</span>
            <span class="trend-score-value bidi-isolate" dir="ltr">${factor.previousAvailable ? formatScore(factor.previousScore, t) : t.trends.notAvailable}</span>
          </div>
          <div class="trend-factor-score">
            <span class="trend-score-label">${t.trends.latestScore}</span>
            <span class="trend-score-value bidi-isolate" dir="ltr">${factor.latestAvailable ? formatScore(factor.latestScore, t) : t.trends.notAvailable}</span>
          </div>
        </div>
        ${hasNumeric && factor.absoluteChange !== null ? `
          <div class="trend-factor-delta">
            <span class="trend-delta-label">${t.trends.absoluteChange}</span>
            <span class="trend-delta-value ${factor.absoluteChange > 0 ? "positive" : factor.absoluteChange < 0 ? "negative" : "neutral"} bidi-isolate" dir="ltr">${factor.absoluteChange > 0 ? "+" : ""}${formatNumber(factor.absoluteChange)}</span>
          </div>
        ` : ""}
        <details class="trend-factor-explanation">
          <summary>${t.trends.explanation}</summary>
          <p dir="auto">${escapeHtml(factor.explanation)}</p>
        </details>
      </article>
    `;
  }).join("");

  return `<div class="trend-factors-grid">${items}</div>`;
}

function createTrendChartPoints(trends: RepositoryTrendsDTO): HistoryChartPoint[] {
  const points: HistoryChartPoint[] = [];
  if (trends.overall.previousScore !== null && trends.overall.previousCapturedAt) {
    points.push({
      capturedAt: trends.overall.previousCapturedAt,
      score: trends.overall.previousScore,
      label: "previous",
      index: 0,
    });
  }
  if (trends.overall.latestScore !== null && trends.overall.latestCapturedAt) {
    points.push({
      capturedAt: trends.overall.latestCapturedAt,
      score: trends.overall.latestScore,
      label: "latest",
      index: 1,
    });
  }
  return points;
}

/**
 * Pure HTML builder for the trends section body.
 * Returns the full `<section>` markup so callers can mount or test it.
 */
export function trendsSectionHtml(
  trends: RepositoryTrendsDTO | null,
  locale: "fa" | "en" = "fa",
): string {
  const t = getTranslations(locale);

  if (!trends) {
    return `
      <h2 id="trends-title" class="section-title">${t.trends.title}</h2>
      <div class="trends-unavailable">
        <p>${t.trends.unavailable}</p>
      </div>
    `;
  }

  const warningsHtml = trends.warnings.length > 0
    ? `<div class="trends-warnings"><ul class="warning-list">${trends.warnings.map((w) => `<li><span class="bidi-isolate" dir="auto">${escapeHtml(w)}</span></li>`).join("")}</ul></div>`
    : "";

  const chartPoints = createTrendChartPoints(trends);
  const chart = chartPoints.length > 0
    ? `<div class="trends-chart">${createHistoryLineChart(chartPoints, 720, locale)}</div>`
    : `<div class="trends-chart-empty">${t.trends.chartEmpty}</div>`;

  const risksHtml = `
    <div class="trend-unavailable-section">
      <h4>${t.trends.risksTitle}</h4>
      <p class="trend-unavailable-reason bidi-isolate" dir="auto">${escapeHtml(trends.risks.reason)}</p>
    </div>
  `;

  const codeQualityHtml = `
    <div class="trend-unavailable-section">
      <h4>${t.trends.codeQualityTitle}</h4>
      <p class="trend-unavailable-reason bidi-isolate" dir="auto">${escapeHtml(trends.codeQuality.reason)}</p>
    </div>
  `;

  return `
    <h2 id="trends-title" class="section-title">${t.trends.title}</h2>
    ${warningsHtml}
    ${renderOverallTrend(t, trends.overall)}
    <div class="trend-factors-section">
      <h3>${t.trends.factorTrends}</h3>
      ${renderFactorTrends(t, trends.factors)}
    </div>
    ${chart}
    <div class="trend-unavailable-sections">
      ${risksHtml}
      ${codeQualityHtml}
    </div>
  `;
}

export function TrendsSection({ trends, locale = "fa" }: TrendsSectionProps): HTMLElement {
  const section = document.createElement("section");
  section.className = "trends-section";
  section.setAttribute("aria-labelledby", "trends-title");
  section.innerHTML = trendsSectionHtml(trends, locale);
  return section;
}
