/**
 * Lightweight SVG chart components for the dashboard.
 * No external dependencies — pure SVG with CSS styling.
 *
 * Colors are emitted as theme-aware CSS custom properties / classes so the
 * charts respond to the selected light or dark theme.
 */

import { formatScoreLabel, formatTranslation, getTranslations } from "../i18n/translations";
import {
  escapeHtml,
  formatNumber,
  formatShortDate,
  getFactorTone,
  getScoreTone,
  getToneColorVar,
} from "../utils/helpers";

export interface FactorChartData {
  id: string;
  name: string;
  score: number;
  weight: number;
  available: boolean;
  confidence: number;
}

export interface HistoryChartPoint {
  capturedAt: string;
  score: number | null;
  label: string;
  index?: number;
}

/**
 * Plot stored overall scores over time.
 *
 * Records with a `null` score (insufficient evidence) are never plotted as
 * zero; they are skipped. A single numeric record renders as a dot.
 */
export function createHistoryLineChart(
  points: readonly HistoryChartPoint[],
  containerWidth: number,
  locale: "fa" | "en" = "fa",
): string {
  const t = getTranslations(locale);
  const width = Math.max(320, containerWidth - 20);
  const height = 220;
  const padding = { top: 20, right: 18, bottom: 40, left: 44 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;

  const numeric = points.filter(
    (point): point is HistoryChartPoint & { score: number } =>
      point.score !== null && Number.isFinite(point.score),
  );

  if (numeric.length === 0) {
    return `<div class="history-chart-empty">${escapeHtml(t.charts.historyEmpty)}</div>`;
  }

  const times = numeric.map((point) => Date.parse(point.capturedAt));
  const useTime = times.every((time) => Number.isFinite(time));
  const minTime = useTime ? Math.min(...times) : 0;
  const maxTime = useTime ? Math.max(...times) : numeric.length - 1;
  const span = maxTime - minTime;

  const xFor = (point: HistoryChartPoint, position: number): number => {
    if (numeric.length === 1) return padding.left + plotWidth / 2;
    if (useTime && span > 0) {
      const time = Date.parse(point.capturedAt);
      return padding.left + ((time - minTime) / span) * plotWidth;
    }
    return padding.left + (position / (numeric.length - 1)) * plotWidth;
  };

  const yFor = (score: number): number =>
    padding.top + (1 - Math.max(0, Math.min(100, score)) / 100) * plotHeight;

  const coordinates = numeric.map((point, position) => ({
    x: xFor(point, position),
    y: yFor(point.score),
    point,
  }));

  const grid = [0, 25, 50, 75, 100]
    .map((value) => {
      const y = yFor(value);
      return `
        <line class="chart-grid-line" x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" />
        <text class="chart-axis-label" x="${padding.left - 8}" y="${y + 4}" text-anchor="end">${value}</text>
      `;
    })
    .join("");

  const polyline =
    coordinates.length > 1
      ? `<polyline class="chart-line" points="${coordinates
          .map(({ x, y }) => `${x},${y}`)
          .join(" ")}" />`
      : "";

  const dots = coordinates
    .map(({ x, y, point }) => {
      const tone = getScoreTone(point.label);
      return `<circle class="history-dot tone-${tone}" cx="${x}" cy="${y}" r="4"><title>${formatNumber(point.score)} / 100 — ${escapeHtml(point.capturedAt)}</title></circle>`;
    })
    .join("");

  const dateLabel = (iso: string): string => formatShortDate(iso, locale);

  const first = numeric[0];
  const last = numeric[numeric.length - 1];
  const firstX = coordinates[0]?.x ?? padding.left;
  const lastX = coordinates[coordinates.length - 1]?.x ?? width - padding.right;

  return `
    <svg
      viewBox="0 0 ${width} ${height}"
      preserveAspectRatio="xMidYMin meet"
      style="width: 100%; height: auto; max-width: ${width}px;"
      role="img"
      aria-label="${escapeHtml(t.charts.scoreHistory)}"
    >
      ${grid}
      ${polyline}
      ${dots}
      ${
        first !== undefined
          ? `<text class="chart-axis-label" x="${firstX}" y="${height - 12}" text-anchor="start">${escapeHtml(dateLabel(first.capturedAt))}</text>`
          : ""
      }
      ${
        last !== undefined && last !== first
          ? `<text class="chart-axis-label" x="${lastX}" y="${height - 12}" text-anchor="end">${escapeHtml(dateLabel(last.capturedAt))}</text>`
          : ""
      }
    </svg>
  `;
}

export function createFactorBarChart(
  factors: FactorChartData[],
  _containerWidth: number,
  locale: "fa" | "en" = "fa",
): string {
  const t = getTranslations(locale);
  const factorLabels: Record<string, string> = {
    developmentActivity: t.factors.developmentActivity,
    maintenance: t.factors.maintenance,
    documentation: t.factors.documentation,
    testingAndCi: t.factors.testingAndCi,
    developerCommunity: t.factors.developerCommunity,
  };

  const rows = factors.map((factor) => {
    const displayScore = factor.available
      ? Number.isFinite(factor.score)
        ? Math.max(0, Math.min(100, factor.score))
        : 0
      : 0;
    const tone = getFactorTone(factor.score, factor.available);
    const color = getToneColorVar(tone);
    const label = factorLabels[factor.id] ?? factor.name;
    const valueText = factor.available ? formatNumber(factor.score) : "—";
    const unavailableText = t.charts.unavailable;
    const safeLabel = escapeHtml(label);
    const ariaLabel = factor.available
      ? formatTranslation(t.charts.factorScoreAria, {
          label: safeLabel,
          score: formatNumber(factor.score),
        })
      : formatTranslation(t.charts.factorUnavailableAria, {
          label: safeLabel,
          value: unavailableText,
        });
    const trackRole = factor.available
      ? `role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${displayScore}"`
      : `role="img"`;

    return `
      <div
        class="factor-bar-row${factor.available ? "" : " unavailable"}"
        role="listitem"
        data-factor="${escapeHtml(factor.id)}"
        style="--bar-width: ${displayScore}%; --bar-color: ${color};"
      >
        <span class="factor-bar-label bidi-isolate" dir="auto">${escapeHtml(label)}</span>
        <div class="factor-bar-track" ${trackRole} aria-label="${ariaLabel}">
          <div class="factor-bar-fill"></div>
        </div>
        <span class="factor-bar-value bidi-isolate" dir="ltr">${escapeHtml(valueText)}</span>
      </div>
    `;
  }).join("");

  return `
    <div
      class="factor-bars"
      role="list"
      aria-label="${escapeHtml(t.charts.factorComparison)}"
    >
      ${rows}
    </div>
  `;
}

export function createOverallScoreGauge(
  score: number | null,
  label: string,
  coverage: number,
  confidence: number,
  containerWidth: number,
  locale: "fa" | "en" = "fa",
): string {
  const t = getTranslations(locale);
  const size = Math.min(200, containerWidth);
  const radius = size / 2 - 20;
  const strokeWidth = 16;
  const circumference = 2 * Math.PI * radius;

  const isInsufficient = score === null || label === "insufficient";
  const displayScore = isInsufficient ? 0 : score;
  const tone = score === null ? "insufficient" : getScoreTone(label);
  const offset = circumference - (displayScore / 100) * circumference;

  const labelText = isInsufficient
    ? (score !== null ? t.charts.gaugeLowCoverage : t.charts.gaugeInsufficient)
    : formatScoreLabel(label, t);

  const coverageText = formatTranslation(t.charts.coverageText, {
    value: formatNumber(coverage),
  });
  const confidenceText = formatTranslation(t.charts.confidenceText, {
    value: formatNumber(confidence),
  });
  const ariaLabel = formatTranslation(t.charts.overallScoreAria, {
    score: isInsufficient ? t.charts.unavailable : formatNumber(displayScore),
  });

  return `
    <svg
      viewBox="0 0 ${size} ${size + 60}"
      preserveAspectRatio="xMidYMin meet"
      style="width: 100%; height: auto; max-width: ${size}px;"
      role="img"
      aria-label="${escapeHtml(ariaLabel)}"
    >
      <!-- Background circle -->
      <circle
        class="gauge-track"
        cx="${size / 2}"
        cy="${size / 2}"
        r="${radius}"
        stroke-width="${strokeWidth}"
      />
      <!-- Progress circle -->
      <circle
        class="gauge-progress tone-${tone}"
        cx="${size / 2}"
        cy="${size / 2}"
        r="${radius}"
        stroke-width="${strokeWidth}"
        stroke-dasharray="${circumference}"
        stroke-dashoffset="${offset}"
        transform="rotate(-90, ${size / 2}, ${size / 2})"
        opacity="${isInsufficient ? 0.4 : 1}"
      />
      <!-- Center content -->
      <g transform="translate(${size / 2}, ${size / 2})" text-anchor="middle">
        <text
          class="gauge-score tone-${isInsufficient ? "insufficient" : tone}"
          y="-8"
        >${isInsufficient ? "—" : formatNumber(displayScore)}</text>
        <text class="gauge-label" y="18">${escapeHtml(labelText)}</text>
      </g>
      <!-- Metrics below -->
      <g transform="translate(${size / 2}, ${size + 20})" text-anchor="middle">
        <text class="gauge-metric" y="0">${escapeHtml(coverageText)}</text>
        <text class="gauge-metric" y="16">${escapeHtml(confidenceText)}</text>
      </g>
    </svg>
  `;
}

export function createCoverageConfidenceBars(
  coverage: number,
  confidence: number,
  _containerWidth: number,
  locale: "fa" | "en" = "fa",
): string {
  const t = getTranslations(locale);
  const coverageLabel = t.charts.coverageLabel;
  const confidenceLabel = t.charts.confidenceLabel;

  const coverageColor =
    coverage >= 70 ? "var(--accent)" : coverage >= 40 ? "var(--warning)" : "var(--danger)";
  const confidenceColor =
    confidence >= 70 ? "var(--accent)" : confidence >= 40 ? "var(--warning)" : "var(--caution)";

  const clampPercent = (value: number): number =>
    Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;

  const rows = [
    {
      key: "coverage",
      label: coverageLabel,
      value: coverage,
      width: clampPercent(coverage),
      color: coverageColor,
    },
    {
      key: "confidence",
      label: confidenceLabel,
      value: confidence,
      width: clampPercent(confidence),
      color: confidenceColor,
    },
  ].map((row) => `
    <div
      class="coverage-bar-row"
      role="listitem"
      data-metric="${row.key}"
      style="--bar-width: ${row.width}%; --bar-color: ${row.color};"
    >
      <span class="coverage-bar-label bidi-isolate" dir="auto">${escapeHtml(row.label)}</span>
      <div
        class="coverage-bar-track"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow="${row.width}"
        aria-label="${escapeHtml(row.label)}"
      >
        <div class="coverage-bar-fill"></div>
      </div>
      <span class="coverage-bar-value bidi-isolate" dir="ltr">${formatNumber(row.value)}%</span>
    </div>
  `).join("");

  const ariaLabel = formatTranslation(t.charts.coverageConfidenceAria, {
    coverage: formatNumber(coverage),
    confidence: formatNumber(confidence),
  });

  return `
    <div
      class="coverage-bars"
      role="list"
      aria-label="${escapeHtml(ariaLabel)}"
    >
      ${rows}
    </div>
  `;
}
