/**
 * Limitations component.
 */

import { getTranslations } from "../i18n/translations";
import { escapeHtml } from "../utils/helpers";
import type { RepositoryIntelligenceReportDTO } from "@repopulse/shared";

export interface LimitationsProps {
  report: RepositoryIntelligenceReportDTO | null;
  locale?: "fa" | "en";
}

export function Limitations({ report, locale = "fa" }: LimitationsProps): HTMLElement {
  const t = getTranslations(locale);

  const section = document.createElement("section");
  section.className = "limitations";
  section.setAttribute("aria-labelledby", "limitations-title");

  if (!report) {
    section.innerHTML = "";
    return section;
  }

  const items = report.limitations.map((limitation) => `
    <li><span class="bidi-isolate" dir="auto">${escapeHtml(limitation)}</span></li>
  `).join("");

  section.innerHTML = `
    <h2 id="limitations-title" class="section-title">${t.limitations.title}</h2>
    <div class="limitations-content">
      <p class="disclaimer">${t.limitations.disclaimer}</p>
      <ul class="limitations-list">${items}</ul>
    </div>
  `;

  return section;
}
