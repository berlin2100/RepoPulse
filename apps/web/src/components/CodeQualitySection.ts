/**
 * Code quality observations section component.
 *
 * Displays code quality observations exactly as provided by the backend.
 * Never interprets missing observations as proof of good code quality.
 *
 * The HTML body is produced by a pure `codeQualitySectionHtml` function so it
 * can be unit-tested without a DOM, matching the dashboard's chart/util convention.
 */

import { getTranslations } from "../i18n/translations";
import { escapeHtml, formatNumber } from "../utils/helpers";
import type { CodeQualityObservationsDTO, CodeQualityObservationDTO } from "@repopulse/shared";

export interface CodeQualitySectionProps {
  codeQuality: CodeQualityObservationsDTO | undefined;
  locale?: "fa" | "en";
}

function observationStatusLabel(
  status: string,
  t: ReturnType<typeof getTranslations>,
): string {
  switch (status) {
    case "present":
      return t.codeQuality.statuses.present;
    case "missing":
      return t.codeQuality.statuses.missing;
    case "partial":
      return t.codeQuality.statuses.partial;
    case "unavailable":
      return t.codeQuality.statuses.unavailable;
    case "informational":
      return t.codeQuality.statuses.informational;
    case "not_applicable":
      return t.codeQuality.statuses.notApplicable;
    default:
      return t.codeQuality.unknown;
  }
}

function observationStatusColor(status: string): string {
  switch (status) {
    case "present":
      return "var(--accent)";
    case "missing":
      return "var(--danger)";
    case "partial":
      return "var(--warning)";
    case "unavailable":
      return "var(--text-dim)";
    case "informational":
      return "var(--info)";
    case "not_applicable":
      return "var(--status-neutral)";
    default:
      return "var(--text-dim)";
  }
}

function renderObservationCategory(
  t: ReturnType<typeof getTranslations>,
  title: string,
  observations: readonly CodeQualityObservationDTO[],
): string {
  if (observations.length === 0) {
    return `
      <div class="code-quality-category empty">
        <h4>${escapeHtml(title)}</h4>
        <p class="no-observations">${t.codeQuality.noObservations}</p>
      </div>
    `;
  }

  const items = observations.map((obs) => {
    const color = observationStatusColor(obs.status);
    const statusLabel = observationStatusLabel(obs.status, t);
    return `
      <article class="observation-item" style="--obs-color: ${color};">
        <header class="observation-header">
          <span class="observation-label bidi-isolate" dir="auto">${escapeHtml(obs.label)}</span>
          <span class="observation-status bidi-isolate" dir="auto" style="background: ${color};">${statusLabel}</span>
        </header>
        <p class="observation-explanation" dir="auto">${escapeHtml(obs.explanation)}</p>
        ${obs.value !== null && obs.value !== undefined ? `
          <div class="observation-value">
            <strong>${t.codeQuality.value}:</strong>
            <code class="bidi-isolate" dir="ltr">${escapeHtml(String(obs.value))}</code>
          </div>
        ` : ""}
      </article>
    `;
  }).join("");

  return `
    <div class="code-quality-category">
      <h4>${escapeHtml(title)}</h4>
      <div class="observations-list">${items}</div>
    </div>
  `;
}

/**
 * Pure HTML builder for the code quality section body.
 * Returns the full `<section>` markup so callers can mount or test it.
 */
export function codeQualitySectionHtml(
  codeQuality: CodeQualityObservationsDTO | undefined,
  locale: "fa" | "en" = "fa",
): string {
  const t = getTranslations(locale);

  if (!codeQuality) {
    return `
      <h2 id="code-quality-title" class="section-title">${t.codeQuality.title}</h2>
      <div class="code-quality-unavailable">
        <p>${t.codeQuality.unavailable}</p>
        <p class="code-quality-reason">${t.codeQuality.reason}</p>
      </div>
    `;
  }

  const languageSummary = codeQuality.languageSummary;
  const langSummaryHtml = languageSummary.available
    ? `
      <div class="language-summary">
        <h4>${t.codeQuality.languageSummary}</h4>
        <p><strong>${t.codeQuality.mainLanguage}:</strong> <bdi class="bidi-isolate" dir="auto">${escapeHtml(languageSummary.mainLanguage ?? t.codeQuality.unknown)}</bdi></p>
        <p><strong>${t.codeQuality.totalBytes}:</strong> <span class="bidi-isolate" dir="ltr">${formatNumber(languageSummary.totalBytes)}</span> ${t.codeQuality.bytes}</p>
        ${languageSummary.topLanguages.length > 0 ? `
          <div class="top-languages">
            <strong>${t.codeQuality.topLanguages}:</strong>
            <ul>${languageSummary.topLanguages.map((lang) => `<li><bdi class="bidi-isolate" dir="auto">${escapeHtml(lang.name)}</bdi>: <span class="bidi-isolate" dir="ltr">${formatNumber(lang.percentage)}%</span></li>`).join("")}</ul>
          </div>
        ` : ""}
        ${languageSummary.note ? `<p class="language-note" dir="auto">${escapeHtml(languageSummary.note)}</p>` : ""}
      </div>
    `
    : `<p class="language-unavailable">${t.codeQuality.languageUnavailable}</p>`;

  const structureHtml = renderObservationCategory(
    t,
    t.codeQuality.structure,
    codeQuality.structure,
  );
  const toolingHtml = renderObservationCategory(
    t,
    t.codeQuality.tooling,
    codeQuality.tooling,
  );
  const maintainabilityHtml = renderObservationCategory(
    t,
    t.codeQuality.maintainability,
    codeQuality.maintainabilitySignals,
  );

  const limitationsHtml = codeQuality.limitations.length > 0
    ? `
      <details class="code-quality-limitations">
        <summary>${t.codeQuality.limitations}</summary>
        <ul>${codeQuality.limitations.map((lim) => `<li><span class="bidi-isolate" dir="auto">${escapeHtml(lim)}</span></li>`).join("")}</ul>
      </details>
    `
    : "";

  return `
    <h2 id="code-quality-title" class="section-title">${t.codeQuality.title}</h2>
    <div class="code-quality-summary">
      <p class="code-quality-overview" dir="auto">${escapeHtml(codeQuality.summary)}</p>
      ${langSummaryHtml}
    </div>
    <div class="code-quality-categories">
      ${structureHtml}
      ${toolingHtml}
      ${maintainabilityHtml}
    </div>
    ${limitationsHtml}
  `;
}

export function CodeQualitySection({ codeQuality, locale = "fa" }: CodeQualitySectionProps): HTMLElement {
  const section = document.createElement("section");
  section.className = "code-quality-section";
  section.setAttribute("aria-labelledby", "code-quality-title");
  section.innerHTML = codeQualitySectionHtml(codeQuality, locale);
  return section;
}
