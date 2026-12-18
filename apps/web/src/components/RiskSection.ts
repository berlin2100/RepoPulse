/**
 * Repository risk section component.
 *
 * Displays risk assessments exactly as provided by the backend.
 * Never calculates or infers risk levels in the browser.
 *
 * The HTML body is produced by a pure `riskSectionHtml` function so it can be
 * unit-tested without a DOM, matching the dashboard's chart/util convention.
 */

import { getTranslations } from "../i18n/translations";
import { escapeHtml, formatNumber } from "../utils/helpers";
import type { RepositoryRiskAssessmentDTO } from "@repopulse/shared";

export interface RiskSectionProps {
  risks: RepositoryRiskAssessmentDTO | undefined;
  locale?: "fa" | "en";
}

function levelLabel(
  level: string,
  t: ReturnType<typeof getTranslations>,
): string {
  switch (level) {
    case "low":
      return t.risks.levels.low;
    case "moderate":
      return t.risks.levels.moderate;
    case "high":
      return t.risks.levels.high;
    default:
      return t.risks.levels.unknown;
  }
}

function levelColor(level: string): string {
  switch (level) {
    case "low":
      return "var(--accent)";
    case "moderate":
      return "var(--warning)";
    case "high":
      return "var(--danger)";
    default:
      return "var(--text-dim)";
  }
}

function availabilityLabel(
  availability: string,
  t: ReturnType<typeof getTranslations>,
): string {
  switch (availability) {
    case "sufficient":
      return t.risks.availability.sufficient;
    case "partial":
      return t.risks.availability.partial;
    case "unavailable":
      return t.risks.availability.unavailable;
    default:
      return t.risks.levels.unknown;
  }
}

function evidenceColor(status: string): string {
  switch (status) {
    case "present":
      return "var(--accent)";
    case "partial":
      return "var(--warning)";
    case "missing":
      return "var(--caution)";
    case "unavailable":
      return "var(--text-dim)";
    case "informational":
      return "var(--info)";
    default:
      return "var(--text-dim)";
  }
}

/**
 * Pure HTML builder for the risk section body.
 * Returns the full `<section>` markup so callers can mount or test it.
 */
export function riskSectionHtml(
  risks: RepositoryRiskAssessmentDTO | undefined,
  locale: "fa" | "en" = "fa",
): string {
  const t = getTranslations(locale);

  if (!risks) {
    return `
      <h2 id="risk-title" class="section-title">${t.risks.title}</h2>
      <div class="risk-unavailable">
        <p>${t.risks.unavailable}</p>
        <p class="risk-reason">${t.risks.reason}</p>
      </div>
    `;
  }

  const items = risks.risks.map((risk) => {
    const color = levelColor(risk.level);
    const label = levelLabel(risk.level, t);
    const availLabel = availabilityLabel(risk.dataAvailability, t);
    const inferredBadge = risk.inferred
      ? `<span class="risk-badge inferred">${t.risks.inferred}</span>`
      : "";

    const evidenceItems = risk.evidence.map((ev) => `
      <li class="evidence-item ${escapeHtml(ev.status)}">
        <span class="evidence-status" style="background: ${evidenceColor(ev.status)}"></span>
        <span class="evidence-label bidi-isolate" dir="auto">${escapeHtml(ev.label)}</span>
        <span class="evidence-value bidi-isolate" dir="auto">${ev.value !== null && ev.value !== undefined ? escapeHtml(String(ev.value)) : "—"}</span>
      </li>
    `).join("");

    return `
      <article class="risk-item" data-risk-id="${escapeHtml(risk.id)}" style="--risk-color: ${color};">
        <header class="risk-header">
          <h3 class="risk-title bidi-isolate" dir="auto">${escapeHtml(risk.title)}</h3>
          <span class="risk-level bidi-isolate" dir="auto">${label}</span>
        </header>
        <div class="risk-meta">
          <span class="risk-category"><strong>${t.risks.category}:</strong> <bdi class="bidi-isolate" dir="auto">${escapeHtml(risk.category)}</bdi></span>
          <span class="risk-data-availability"><strong>${t.risks.dataAvailability}:</strong> ${availLabel}</span>
          ${inferredBadge}
        </div>
        <details class="risk-rationale">
          <summary>${t.risks.rationale}</summary>
          <ul class="rationale-list">
            ${risk.rationale.map((r) => `<li><span class="bidi-isolate" dir="auto">${escapeHtml(r)}</span></li>`).join("")}
          </ul>
        </details>
        ${risk.evidence.length > 0 ? `
          <details class="risk-evidence">
            <summary>${t.risks.evidence} <span class="bidi-isolate" dir="ltr">(${risk.evidence.length})</span></summary>
            <ul class="evidence-list">${evidenceItems}</ul>
          </details>
        ` : ""}
        <div class="risk-confidence">
          <span class="confidence-label">${t.risks.confidence}</span>
          <span class="confidence-value bidi-isolate" dir="ltr">${formatNumber(risk.confidence)}%</span>
        </div>
      </article>
    `;
  }).join("");

  const warningsHtml = risks.warnings.length > 0
    ? `<div class="risk-warnings"><ul class="warning-list">${risks.warnings.map((w) => `<li><span class="bidi-isolate" dir="auto">${escapeHtml(w)}</span></li>`).join("")}</ul></div>`
    : "";

  return `
    <h2 id="risk-title" class="section-title">${t.risks.title}</h2>
    ${warningsHtml}
    ${risks.risks.length === 0 ? `
      <div class="risk-empty">
        <p>${t.risks.noRisks}</p>
      </div>
    ` : `
      <div class="risk-list">${items}</div>
    `}
    <p class="risk-summary bidi-isolate" dir="auto">${escapeHtml(risks.summary)}</p>
  `;
}

export function RiskSection({ risks, locale = "fa" }: RiskSectionProps): HTMLElement {
  const section = document.createElement("section");
  section.className = "risk-section";
  section.setAttribute("aria-labelledby", "risk-title");
  section.innerHTML = riskSectionHtml(risks, locale);
  return section;
}
