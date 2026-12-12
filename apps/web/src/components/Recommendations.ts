/**
 * Recommendations component.
 */

import { getTranslations } from "../i18n/translations";
import { getPriorityColor } from "../utils/helpers";
import type { ScoreRecommendationDTO } from "@repopulse/shared";

export interface RecommendationsProps {
  recommendations: readonly ScoreRecommendationDTO[];
  locale?: "fa" | "en";
}

export function Recommendations({ recommendations, locale = "fa" }: RecommendationsProps): HTMLElement {
  const t = getTranslations(locale);

  const section = document.createElement("section");
  section.className = "recommendations";
  section.setAttribute("aria-labelledby", "recommendations-title");

  if (recommendations.length === 0) {
    section.innerHTML = `
      <h2 id="recommendations-title" class="section-title">${t.recommendations.title}</h2>
      <p class="no-recommendations">${t.recommendations.noRecommendations}</p>
    `;
    return section;
  }

  const items = recommendations.map((rec) => {
    const priorityColor = getPriorityColor(rec.priority);
    const priorityLabel = t.recommendations.priority[rec.priority as keyof typeof t.recommendations.priority] ?? rec.priority;

    return `
      <article class="recommendation-item priority-${rec.priority}" style="--priority-color: ${priorityColor};">
        <header class="recommendation-header">
          <h3 class="recommendation-title">${rec.title}</h3>
          <span class="recommendation-priority" style="background: ${priorityColor};">${priorityLabel}</span>
        </header>
        <p class="recommendation-description">${rec.description}</p>
        <div class="recommendation-meta">
          <span class="recommendation-category"><strong>${t.recommendations.category}:</strong> ${rec.category}</span>
        </div>
        <details class="recommendation-reason">
          <summary>${t.recommendations.reason}</summary>
          <p>${rec.reason}</p>
        </details>
        ${rec.evidence.length > 0 ? `
          <details class="recommendation-evidence">
            <summary>${t.recommendations.evidence} (${rec.evidence.length})</summary>
            <ul>${rec.evidence.map((e) => `<li>${e}</li>`).join("")}</ul>
          </details>
        ` : ""}
      </article>
    `;
  }).join("");

  section.innerHTML = `
    <h2 id="recommendations-title" class="section-title">${t.recommendations.title} (${recommendations.length})</h2>
    <div class="recommendations-list">${items}</div>
  `;

  return section;
}
