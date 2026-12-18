/**
 * Main health score summary component.
 */

import { getTranslations } from "../i18n/translations";
import { createOverallScoreGauge, createCoverageConfidenceBars } from "../charts";
import { escapeHtml, formatDate, safeHttpUrl } from "../utils/helpers";
import type { RepositoryIntelligenceReportDTO } from "@repopulse/shared";

export interface ScoreSummaryProps {
  report: RepositoryIntelligenceReportDTO | null;
  locale?: "fa" | "en";
}

export function ScoreSummary({ report, locale = "fa" }: ScoreSummaryProps): HTMLElement {
  const t = getTranslations(locale);

  const section = document.createElement("section");
  section.className = "score-summary";

  if (!report) {
    section.innerHTML = `
      <div class="score-empty">
        <p>${t.states.initial}</p>
      </div>
    `;
    return section;
  }

  const isInsufficient = !report.available || report.overallScore === null || report.scoreLabel === "insufficient";
  // The server already derives `insufficient` when coverage is below the model
  // minimum; do not duplicate that threshold in the browser.
  const hasLowCoverage = report.scoreLabel === "insufficient" && report.overallScore !== null;

  const repoUrl = safeHttpUrl(report.repository.htmlUrl);
  const repoName = escapeHtml(report.repository.fullName);
  const repoLink = repoUrl === null
    ? `<span class="repo-name" dir="ltr">${repoName}</span>`
    : `<a href="${escapeHtml(repoUrl)}" target="_blank" rel="noopener noreferrer" class="repo-name" dir="ltr">${repoName}</a>`;

  section.innerHTML = `
    <div class="score-header">
      <div class="repository-info">
        <h2>${t.score.repository}</h2>
        ${repoLink}
        ${report.repository.description ? `<p class="repo-description" dir="auto">${escapeHtml(report.repository.description)}</p>` : ""}
        <div class="repo-meta">
          ${report.repository.mainLanguage ? `<span class="meta-item"><strong>${t.score.language}:</strong> <bdi class="bidi-isolate" dir="auto">${escapeHtml(report.repository.mainLanguage)}</bdi></span>` : ""}
          <span class="meta-item"><strong>${t.score.analyzedAt}:</strong> <bdi class="bidi-isolate" dir="auto">${escapeHtml(formatDate(report.analyzedAt, locale))}</bdi></span>
        </div>
      </div>
      <div class="score-gauge-container">
        ${createOverallScoreGauge(report.overallScore, report.scoreLabel, report.coverage, report.confidence, 200, locale)}
      </div>
    </div>
    <div class="score-metrics">
      ${createCoverageConfidenceBars(report.coverage, report.confidence, 300, locale)}
    </div>
    ${isInsufficient ? `
      <div class="score-insufficient ${hasLowCoverage ? "low-coverage" : ""}">
        <p>${hasLowCoverage ? t.score.insufficientCoverage : t.score.insufficientEvidence}</p>
      </div>
    ` : ""}
  `;

  return section;
}
