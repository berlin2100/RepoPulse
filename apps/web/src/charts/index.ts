/**
 * Lightweight SVG chart components for the dashboard.
 * No external dependencies — pure SVG with CSS styling.
 */

import { formatNumber, getFactorTone, getScoreTone, getToneColor } from "../utils/helpers";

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
    return `<div class="history-chart-empty">${
      locale === "fa"
        ? "هیچ امتیاز عددی برای ترسیم وجود ندارد"
        : "No numeric score available to plot"
    }</div>`;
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
        <line x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" stroke="#22314d" stroke-width="1" />
        <text x="${padding.left - 8}" y="${y + 4}" text-anchor="end" style="font-size: 10px; fill: #9fb0cc;">${value}</text>
      `;
    })
    .join("");

  const polyline =
    coordinates.length > 1
      ? `<polyline points="${coordinates
          .map(({ x, y }) => `${x},${y}`)
          .join(" ")}" fill="none" stroke="#4dd4ac" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />`
      : "";

  const dots = coordinates
    .map(({ x, y, point }) => {
      const color = getToneColor(getScoreTone(point.label));
      return `<circle cx="${x}" cy="${y}" r="4" fill="${color}" stroke="#0b1220" stroke-width="1.5"><title>${formatNumber(point.score)} / 100 — ${point.capturedAt}</title></circle>`;
    })
    .join("");

  const dateLabel = (iso: string): string => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleDateString(locale === "fa" ? "fa-IR" : "en-GB", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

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
      aria-label="${
        locale === "fa"
          ? "نمودار تاریخچه امتیاز"
          : "Score history chart"
      }"
    >
      ${grid}
      ${polyline}
      ${dots}
      ${
        first !== undefined
          ? `<text x="${firstX}" y="${height - 12}" text-anchor="start" style="font-size: 10px; fill: #9fb0cc;">${dateLabel(first.capturedAt)}</text>`
          : ""
      }
      ${
        last !== undefined && last !== first
          ? `<text x="${lastX}" y="${height - 12}" text-anchor="end" style="font-size: 10px; fill: #9fb0cc;">${dateLabel(last.capturedAt)}</text>`
          : ""
      }
    </svg>
  `;
}

export function createFactorBarChart(
  factors: FactorChartData[],
  containerWidth: number,
  locale: "fa" | "en" = "fa",
): string {
  const maxWidth = Math.max(280, containerWidth - 40);
  const barHeight = 28;
  const gap = 14;
  const labelWidth = 140;
  const chartWidth = maxWidth - labelWidth;

  const factorLabels: Record<string, string> = {
    developmentActivity: locale === "fa" ? "فعالیت توسعه" : "Development Activity",
    maintenance: locale === "fa" ? "نگهداری" : "Maintenance",
    documentation: locale === "fa" ? "مستندات" : "Documentation",
    testingAndCi: locale === "fa" ? "تست و CI" : "Testing & CI",
    developerCommunity: locale === "fa" ? "جامعه توسعه‌دهندگان" : "Developer Community",
  };

  const bars = factors.map((factor, index) => {
    const y = index * (barHeight + gap);
    const displayScore = factor.available ? factor.score : 0;
    const barWidth = (displayScore / 100) * chartWidth;
    const tone = getFactorTone(factor.score, factor.available);
    const color = getToneColor(tone);
    const label = factorLabels[factor.id] ?? factor.name;

    return `
      <g class="factor-bar-group" transform="translate(0, ${y})">
        <text
          x="${labelWidth - 12}"
          y="${barHeight / 2 + 4}"
          text-anchor="end"
          class="factor-label"
          style="font-size: 12px; fill: #e7eefc;"
          dir="rtl"
        >${label}</text>
        <rect
          x="${labelWidth}"
          y="2"
          width="${chartWidth}"
          height="${barHeight - 4}"
          rx="4"
          fill="#1a2840"
          stroke="#22314d"
          stroke-width="1"
        />
        ${displayScore > 0 ? `
          <rect
            x="${labelWidth}"
            y="2"
            width="${barWidth}"
            height="${barHeight - 4}"
            rx="4"
            fill="${color}"
            opacity="${factor.available ? 1 : 0.4}"
          />
        ` : ""}
        <text
          x="${labelWidth + chartWidth + 8}"
          y="${barHeight / 2 + 4}"
          text-anchor="start"
          class="factor-value"
          style="font-size: 11px; fill: ${factor.available ? color : '#9fb0cc'}; font-weight: 600;"
        >${factor.available ? formatNumber(factor.score) : "—"}</text>
      </g>
    `;
  }).join("");

  const height = factors.length * (barHeight + gap) - gap + 20;

  return `
    <svg
      viewBox="0 0 ${maxWidth} ${height}"
      preserveAspectRatio="xMidYMin meet"
      style="width: 100%; height: auto; max-width: ${maxWidth}px;"
      role="img"
      aria-label="${locale === "fa" ? "مقایسه امتیازهای عوامل" : "Factor score comparison"}"
    >
      ${bars}
    </svg>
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
  const size = Math.min(200, containerWidth);
  const radius = size / 2 - 20;
  const strokeWidth = 16;
  const circumference = 2 * Math.PI * radius;

  const isInsufficient = score === null || label === "insufficient";
  const displayScore = isInsufficient ? 0 : score;
  const tone = score === null ? "insufficient" : getScoreTone(label);
  const color = getToneColor(tone);
  const offset = circumference - (displayScore / 100) * circumference;

  const labelText = locale === "fa"
    ? (isInsufficient ? (score !== null ? "پوشش پایین" : "شواهد ناکافی") : label.replace(/-/g, " "))
    : (isInsufficient ? (score !== null ? "Low Coverage" : "Insufficient Evidence") : label.replace(/-/g, " "));

  const coverageText = locale === "fa" ? `پوشش: ${formatNumber(coverage)}%` : `Coverage: ${formatNumber(coverage)}%`;
  const confidenceText = locale === "fa" ? `اطمینان: ${formatNumber(confidence)}%` : `Confidence: ${formatNumber(confidence)}%`;

  return `
    <svg
      viewBox="0 0 ${size} ${size + 60}"
      preserveAspectRatio="xMidYMin meet"
      style="width: 100%; height: auto; max-width: ${size}px;"
      role="img"
      aria-label="${locale === "fa" ? `امتیاز کلی: ${isInsufficient ? "نامشخص" : formatNumber(displayScore)}/100` : `Overall score: ${isInsufficient ? "N/A" : formatNumber(displayScore)}/100`}"
    >
      <!-- Background circle -->
      <circle
        cx="${size / 2}"
        cy="${size / 2}"
        r="${radius}"
        fill="none"
        stroke="#1a2840"
        stroke-width="${strokeWidth}"
      />
      <!-- Progress circle -->
      <circle
        cx="${size / 2}"
        cy="${size / 2}"
        r="${radius}"
        fill="none"
        stroke="${color}"
        stroke-width="${strokeWidth}"
        stroke-dasharray="${circumference}"
        stroke-dashoffset="${offset}"
        stroke-linecap="round"
        transform="rotate(-90, ${size / 2}, ${size / 2})"
        style="transition: stroke-dashoffset 0.8s ease-out;"
        opacity="${isInsufficient ? 0.4 : 1}"
      />
      <!-- Center content -->
      <g transform="translate(${size / 2}, ${size / 2})" text-anchor="middle">
        <text
          y="-8"
          style="font-size: 32px; font-weight: 700; fill: ${isInsufficient ? '#9fb0cc' : color};"
        >${isInsufficient ? "—" : formatNumber(displayScore)}</text>
        <text
          y="18"
          style="font-size: 11px; fill: #9fb0cc; text-transform: uppercase; letter-spacing: 0.5px;"
        >${labelText}</text>
      </g>
      <!-- Metrics below -->
      <g transform="translate(${size / 2}, ${size + 20})" text-anchor="middle">
        <text y="0" style="font-size: 11px; fill: #9fb0cc;">${coverageText}</text>
        <text y="16" style="font-size: 11px; fill: #9fb0cc;">${confidenceText}</text>
      </g>
    </svg>
  `;
}

export function createCoverageConfidenceBars(
  coverage: number,
  confidence: number,
  containerWidth: number,
  locale: "fa" | "en" = "fa",
): string {
  const width = Math.max(240, containerWidth - 20);
  const barHeight = 20;
  const gap = 16;
  const labelWidth = 80;
  const chartWidth = width - labelWidth;

  const coverageLabel = locale === "fa" ? "پوشش" : "Coverage";
  const confidenceLabel = locale === "fa" ? "اطمینان" : "Confidence";

  const coverageColor = coverage >= 70 ? "#4dd4ac" : coverage >= 40 ? "#ffcc00" : "#ff4444";
  const confidenceColor = confidence >= 70 ? "#4dd4ac" : confidence >= 40 ? "#ffcc00" : "#ff8800";

  const coverageBarWidth = (coverage / 100) * chartWidth;
  const confidenceBarWidth = (confidence / 100) * chartWidth;

  return `
    <svg
      viewBox="0 0 ${width} ${barHeight * 2 + gap + 10}"
      preserveAspectRatio="xMidYMin meet"
      style="width: 100%; height: auto; max-width: ${width}px;"
      role="img"
      aria-label="${locale === "fa" ? `پوشش ${formatNumber(coverage)}%، اطمینان ${formatNumber(confidence)}%` : `Coverage ${formatNumber(coverage)}%, Confidence ${formatNumber(confidence)}%`}"
    >
      <!-- Coverage -->
      <text
        x="${labelWidth - 12}"
        y="${barHeight / 2 + 4}"
        text-anchor="end"
        style="font-size: 12px; fill: #e7eefc;"
        dir="rtl"
      >${coverageLabel}</text>
      <rect
        x="${labelWidth}"
        y="2"
        width="${chartWidth}"
        height="${barHeight - 4}"
        rx="4"
        fill="#1a2840"
        stroke="#22314d"
        stroke-width="1"
      />
      <rect
        x="${labelWidth}"
        y="2"
        width="${coverageBarWidth}"
        height="${barHeight - 4}"
        rx="4"
        fill="${coverageColor}"
      />
      <text
        x="${labelWidth + chartWidth + 8}"
        y="${barHeight / 2 + 4}"
        text-anchor="start"
        style="font-size: 11px; fill: ${coverageColor}; font-weight: 600;"
      >${formatNumber(coverage)}%</text>

      <!-- Confidence -->
      <text
        x="${labelWidth - 12}"
        y="${barHeight + gap + barHeight / 2 + 4}"
        text-anchor="end"
        style="font-size: 12px; fill: #e7eefc;"
        dir="rtl"
      >${confidenceLabel}</text>
      <rect
        x="${labelWidth}"
        y="${barHeight + gap + 2}"
        width="${chartWidth}"
        height="${barHeight - 4}"
        rx="4"
        fill="#1a2840"
        stroke="#22314d"
        stroke-width="1"
      />
      <rect
        x="${labelWidth}"
        y="${barHeight + gap + 2}"
        width="${confidenceBarWidth}"
        height="${barHeight - 4}"
        rx="4"
        fill="${confidenceColor}"
      />
      <text
        x="${labelWidth + chartWidth + 8}"
        y="${barHeight + gap + barHeight / 2 + 4}"
        text-anchor="start"
        style="font-size: 11px; fill: ${confidenceColor}; font-weight: 600;"
      >${formatNumber(confidence)}%</text>
    </svg>
  `;
}
