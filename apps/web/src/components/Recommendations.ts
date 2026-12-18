/**
 * Recommendations component.
 *
 * Renders the backend-provided recommendations in their original order.
 * Optional additive fields (`severity`, `priorityRank`, `evidenceIds`) are
 * displayed when present but never invented in the browser.
 *
 * The HTML body is produced by a pure `recommendationsHtml` function so it can
 * be unit-tested without a DOM, matching the dashboard's chart/util convention.
 */

import { getTranslations } from "../i18n/translations";
import { escapeHtml, getPriorityColorVar } from "../utils/helpers";
import type { ScoreRecommendationDTO } from "@repopulse/shared";

export interface RecommendationsProps {
  recommendations: readonly ScoreRecommendationDTO[];
  locale?: "fa" | "en";
}

function severityLabel(
  severity: string,
  t: ReturnType<typeof getTranslations>,
): string {
  switch (severity) {
    case "info":
      return t.recommendations.severity.info;
    case "low":
      return t.recommendations.severity.low;
    case "medium":
      return t.recommendations.severity.medium;
    case "high":
      return t.recommendations.severity.high;
    default:
      return severity;
  }
}

function severityColor(severity: string): string {
  switch (severity) {
    case "info": return "var(--info)";
    case "low": return "var(--accent)";
    case "medium": return "var(--warning)";
    case "high": return "var(--danger)";
    default: return "var(--text-dim)";
  }
}

/**
 * Pure HTML builder for the recommendations section body.
 * Returns the full `<section>` markup so callers can mount or test it.
 */
export function recommendationsHtml(
  recommendations: readonly ScoreRecommendationDTO[],
  locale: "fa" | "en" = "fa",
): string {
  const t = getTranslations(locale);
  const title = t.recommendations.title;

  if (recommendations.length === 0) {
    return `
      <h2 id="recommendations-title" class="section-title">${title}</h2>
      <p class="no-recommendations">${t.recommendations.noRecommendations}</p>
    `;
  }

  const items = recommendations.map((rec) => {
    const priorityColor = getPriorityColorVar(rec.priority);
    const priorityLabel =
      t.recommendations.priority[rec.priority as keyof typeof t.recommendations.priority] ??
      rec.priority;

    // Optional additive fields: render only when explicitly present.
    const severityBadge =
      rec.severity !== undefined && rec.severity !== null
        ? `<span class="recommendation-severity" style="background: ${severityColor(rec.severity)}; color: var(--on-accent);">${escapeHtml(severityLabel(rec.severity, t))}</span>`
        : "";
    const rankBadge =
      rec.priorityRank !== undefined && rec.priorityRank !== null
        ? `<span class="recommendation-rank bidi-isolate" dir="ltr">#${escapeHtml(String(rec.priorityRank))}</span>`
        : "";
    const evidenceIds =
      rec.evidenceIds !== undefined && rec.evidenceIds.length > 0
        ? `<div class="recommendation-evidence-ids"><strong>${t.recommendations.evidenceIds}:</strong> <span class="bidi-isolate" dir="ltr">${rec.evidenceIds.map((id) => escapeHtml(id)).join(", ")}</span></div>`
        : "";

    return `
      <article class="recommendation-item priority-${escapeHtml(rec.priority)}" style="--priority-color: ${priorityColor};">
        <header class="recommendation-header">
          <h3 class="recommendation-title bidi-isolate" dir="auto">${escapeHtml(rec.title)}</h3>
          <span class="recommendation-badges">
            ${rankBadge}
            ${severityBadge}
            <span class="recommendation-priority bidi-isolate" dir="auto" style="background: ${priorityColor};">${escapeHtml(priorityLabel)}</span>
          </span>
        </header>
        <p class="recommendation-description" dir="auto">${escapeHtml(rec.description)}</p>
        <div class="recommendation-meta">
          <span class="recommendation-category"><strong>${t.recommendations.category}:</strong> <bdi class="bidi-isolate" dir="auto">${escapeHtml(rec.category)}</bdi></span>
        </div>
        <details class="recommendation-reason">
          <summary>${t.recommendations.reason}</summary>
          <p dir="auto">${escapeHtml(rec.reason)}</p>
        </details>
        ${rec.evidence.length > 0 ? `
          <details class="recommendation-evidence">
            <summary>${t.recommendations.evidence} <span class="bidi-isolate" dir="ltr">(${rec.evidence.length})</span></summary>
            <ul>${rec.evidence.map((e) => `<li><span class="bidi-isolate" dir="auto">${escapeHtml(e)}</span></li>`).join("")}</ul>
          </details>
        ` : ""}
        ${evidenceIds}
      </article>
    `;
  }).join("");

  return `
    <h2 id="recommendations-title" class="section-title">${title} (${recommendations.length})</h2>
    <div class="recommendations-list">${items}</div>
  `;
}

export function Recommendations({ recommendations, locale = "fa" }: RecommendationsProps): HTMLElement {
  const section = document.createElement("section");
  section.className = "recommendations";
  section.setAttribute("aria-labelledby", "recommendations-title");
  section.innerHTML = recommendationsHtml(recommendations, locale);
  return section;
}
