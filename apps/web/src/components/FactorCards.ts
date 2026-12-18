/**
 * Five factor cards component.
 */

import { getTranslations } from "../i18n/translations";
import { createFactorBarChart, type FactorChartData } from "../charts";
import { escapeHtml, formatNumber, getFactorTone, getToneColorVar } from "../utils/helpers";
import type { FactorScoreDTO } from "@repopulse/shared";

export interface FactorCardsProps {
  factors: readonly FactorScoreDTO[];
  locale?: "fa" | "en";
}

export function FactorCards({ factors, locale = "fa" }: FactorCardsProps): HTMLElement {
  const t = getTranslations(locale);

  const section = document.createElement("section");
  section.className = "factor-cards";
  section.setAttribute("aria-labelledby", "factors-title");

  const factorLabels: Record<string, string> = {
    developmentActivity: t.factors.developmentActivity,
    maintenance: t.factors.maintenance,
    documentation: t.factors.documentation,
    testingAndCi: t.factors.testingAndCi,
    developerCommunity: t.factors.developerCommunity,
  };

  // Convert readonly FactorScoreDTO[] to FactorChartData[]
  const chartData: FactorChartData[] = factors.map((factor) => ({
    id: factor.id,
    name: factor.name,
    score: factor.score,
    weight: factor.weight,
    available: factor.available,
    confidence: factor.confidence,
  }));

  const cards = factors.map((factor) => {
    const label = factorLabels[factor.id] ?? factor.name;
    const isAvailable = factor.available;
    const tone = getFactorTone(factor.score, factor.available);
    const color = getToneColorVar(tone);

    return `
      <article class="factor-card ${!isAvailable ? "unavailable" : ""}" data-factor="${escapeHtml(factor.id)}">
        <header class="factor-header">
          <h3 class="factor-name bidi-isolate" dir="auto">${escapeHtml(label)}</h3>
          <span class="factor-weight bidi-isolate" dir="auto">${t.factors.weight} <span class="bidi-isolate" dir="ltr">${formatNumber(factor.weight * 100)}%</span></span>
        </header>
        <div class="factor-score" style="--factor-color: ${color};">
          <span class="score-value bidi-isolate" ${isAvailable ? 'dir="ltr"' : 'dir="auto"'}>${isAvailable ? `${formatNumber(factor.score)} / 100` : escapeHtml(t.factors.na)}</span>
          <span class="score-availability ${isAvailable ? "available" : "unavailable"} bidi-isolate" dir="auto">
            ${isAvailable ? t.factors.available : t.factors.unavailable}
          </span>
        </div>
        <div class="factor-confidence">
          <span class="confidence-label bidi-isolate" dir="auto">${t.factors.confidence}</span>
          <span class="confidence-value bidi-isolate" dir="ltr">${formatNumber(factor.confidence)}%</span>
        </div>
        <details class="factor-details">
          <summary>${t.factors.explanation}</summary>
          <p class="factor-explanation" dir="auto">${escapeHtml(factor.explanation)}</p>
        </details>
        ${factor.evidence.length > 0 ? `
          <details class="factor-evidence">
            <summary>${t.factors.evidence} <span class="bidi-isolate" dir="ltr">(${factor.evidence.length})</span></summary>
            <ul class="evidence-list">
              ${factor.evidence.map((ev) => `
                <li class="evidence-item ${escapeHtml(ev.status)}">
                  <span class="evidence-status" style="background: ${getEvidenceColor(ev.status)}"></span>
                  <span class="evidence-label bidi-isolate" dir="auto">${escapeHtml(ev.label)}</span>
                  <span class="evidence-value bidi-isolate" dir="auto">${ev.value !== null && ev.value !== undefined ? escapeHtml(String(ev.value)) : "—"}</span>
                </li>
              `).join("")}
            </ul>
          </details>
        ` : ""}
        <div class="factor-strengths-weaknesses">
          ${factor.strengths.length > 0 ? `
            <div class="strengths">
              <h4>${t.factors.strengths}</h4>
              <ul>${factor.strengths.map((s) => `<li><span class="bidi-isolate" dir="auto">${escapeHtml(s)}</span></li>`).join("")}</ul>
            </div>
          ` : `<div class="strengths empty"><p dir="auto">${t.factors.noStrengths}</p></div>`}
          ${factor.weaknesses.length > 0 ? `
            <div class="weaknesses">
              <h4>${t.factors.weaknesses}</h4>
              <ul>${factor.weaknesses.map((w) => `<li><span class="bidi-isolate" dir="auto">${escapeHtml(w)}</span></li>`).join("")}</ul>
            </div>
          ` : `<div class="weaknesses empty"><p dir="auto">${t.factors.noWeaknesses}</p></div>`}
        </div>
      </article>
    `;
  }).join("");

  section.innerHTML = `
    <h2 id="factors-title" class="section-title">${t.factors.title}</h2>
    <div class="factor-chart">${createFactorBarChart(chartData, 400, locale)}</div>
    <div class="factor-grid">${cards}</div>
  `;

  return section;
}

function getEvidenceColor(status: string): string {
  switch (status) {
    case "present": return "var(--accent)";
    case "partial": return "var(--warning)";
    case "missing": return "var(--caution)";
    case "unavailable": return "var(--text-dim)";
    case "informational": return "var(--info)";
    default: return "var(--text-dim)";
  }
}
