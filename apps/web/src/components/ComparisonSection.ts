/**
 * Multi-repository comparison section.
 *
 * The browser validates input shape, then renders only server-produced scores.
 * It never recalculates scores, coverage, confidence, or rankings.
 */

import type {
  RepositoryComparisonDTO,
  RepositoryComparisonItemDTO,
} from "@repopulse/shared";
import { ApiClient, createApiClient } from "../api/client";
import { getTranslations } from "../i18n/translations";
import { escapeHtml, formatDate, formatNumber } from "../utils/helpers";
import { validateComparisonInputs } from "../utils/comparison";

export interface ComparisonSectionProps {
  locale?: "fa" | "en";
  apiClient?: ApiClient;
}

export interface ComparisonSectionElement extends HTMLElement {
  dispose(): void;
}

const MIN_INPUTS = 2;
const MAX_INPUTS = 5;

function factorLabel(
  id: string,
  fallback: string,
  t: ReturnType<typeof getTranslations>,
): string {
  switch (id) {
    case "developmentActivity":
      return t.factors.developmentActivity;
    case "maintenance":
      return t.factors.maintenance;
    case "documentation":
      return t.factors.documentation;
    case "testingAndCi":
      return t.factors.testingAndCi;
    case "developerCommunity":
      return t.factors.developerCommunity;
    default:
      return fallback;
  }
}

function itemHtml(
  item: RepositoryComparisonItemDTO,
  t: ReturnType<typeof getTranslations>,
): string {
  if (item.status === "error" || item.repository === null) {
    const code = item.error?.code ?? "error";
    const message = item.error?.message ?? "";
    return `
      <article class="comparison-item comparison-item-error">
        <div class="comparison-item-head">
          <span class="repo-name" dir="ltr">${escapeHtml(item.requested)}</span>
          <span class="comparison-badge comparison-badge-error">${escapeHtml(t.comparison.failed)}</span>
        </div>
        <p class="comparison-error-code" dir="ltr">${escapeHtml(code)}</p>
        <p class="comparison-error-message">${escapeHtml(message)}</p>
      </article>
    `;
  }

  const scoreText =
    item.overallScore === null
      ? escapeHtml(t.comparison.insufficient)
      : `${formatNumber(item.overallScore)} <small>/ 100</small>`;
  const labelText = item.scoreLabel === null ? "—" : escapeHtml(item.scoreLabel);
  const rank =
    item.rank === null
      ? ""
      : `<span class="comparison-badge">${escapeHtml(t.comparison.rank)} ${item.rank}</span>`;

  const factors = item.factors
    .map((factor) => {
      const value = factor.available
        ? formatNumber(factor.score)
        : escapeHtml(t.comparison.unavailableFactor);
      return `
        <tr>
          <th scope="row">${escapeHtml(factorLabel(factor.id, factor.name, t))}</th>
          <td dir="ltr">${value}</td>
          <td dir="ltr">${formatNumber(factor.weight * 100)}%</td>
          <td dir="ltr">${formatNumber(factor.confidence)}%</td>
        </tr>
      `;
    })
    .join("");

  const warnings =
    item.warnings.length > 0
      ? `<ul class="comparison-warning-list">${item.warnings
          .map((warning) => `<li>${escapeHtml(warning)}</li>`)
          .join("")}</ul>`
      : "";

  return `
    <article class="comparison-item">
      <div class="comparison-item-head">
        <a class="repo-name" href="${escapeHtml(item.repository.htmlUrl)}" target="_blank" rel="noopener noreferrer" dir="ltr">${escapeHtml(item.repository.fullName)}</a>
        <div class="comparison-item-badges">
          ${rank}
          <span class="comparison-badge">${labelText}</span>
        </div>
      </div>
      <div class="comparison-score" dir="ltr">${scoreText}</div>
      <dl class="comparison-metrics">
        <div><dt>${escapeHtml(t.comparison.coverage)}</dt><dd dir="ltr">${formatNumber(item.coverage ?? 0)}%</dd></div>
        <div><dt>${escapeHtml(t.comparison.confidence)}</dt><dd dir="ltr">${formatNumber(item.confidence ?? 0)}%</dd></div>
        <div><dt>${escapeHtml(t.comparison.model)}</dt><dd dir="ltr">${escapeHtml(item.scoringModelVersion ?? "—")}</dd></div>
      </dl>
      <p class="comparison-analyzed">${escapeHtml(t.score.analyzedAt)}: ${escapeHtml(formatDate(item.analyzedAt ?? ""))}</p>
      <h4 class="comparison-factors-title">${escapeHtml(t.comparison.factors)}</h4>
      <table class="comparison-factor-table">
        <thead>
          <tr>
            <th scope="col">${escapeHtml(t.comparison.factors)}</th>
            <th scope="col">${escapeHtml(t.factors.score)}</th>
            <th scope="col">${escapeHtml(t.factors.weight)}</th>
            <th scope="col">${escapeHtml(t.factors.confidence)}</th>
          </tr>
        </thead>
        <tbody>${factors}</tbody>
      </table>
      ${warnings}
    </article>
  `;
}

export function ComparisonSection(
  { locale = "fa", apiClient }: ComparisonSectionProps = {},
): ComparisonSectionElement {
  const t = getTranslations(locale);
  const client = apiClient ?? createApiClient();

  const section = document.createElement("section") as ComparisonSectionElement;
  section.className = "comparison-section";
  section.setAttribute("aria-labelledby", "comparison-title");

  section.innerHTML = `
    <div class="section-heading">
      <h2 id="comparison-title" class="section-title">${escapeHtml(t.comparison.title)}</h2>
      <p class="section-subtitle">${escapeHtml(t.comparison.subtitle)}</p>
    </div>
    <form class="comparison-form" novalidate>
      <div class="comparison-inputs"></div>
      <div class="comparison-actions">
        <button type="button" class="secondary-button comparison-add">${escapeHtml(t.comparison.add)}</button>
        <button type="submit" class="search-button comparison-submit">${escapeHtml(t.comparison.submit)}</button>
      </div>
      <p class="comparison-form-error" role="alert" hidden></p>
    </form>
    <div class="comparison-status" role="status" aria-live="polite"></div>
    <div class="comparison-results"></div>
  `;

  const form = section.querySelector<HTMLFormElement>("form");
  const inputsHost = section.querySelector<HTMLElement>(".comparison-inputs");
  const addButton = section.querySelector<HTMLButtonElement>(".comparison-add");
  const submitButton = section.querySelector<HTMLButtonElement>(".comparison-submit");
  const formError = section.querySelector<HTMLElement>(".comparison-form-error");
  const status = section.querySelector<HTMLElement>(".comparison-status");
  const results = section.querySelector<HTMLElement>(".comparison-results");

  let loading = false;

  function inputRows(): HTMLInputElement[] {
    if (inputsHost === null) return [];
    return [...inputsHost.querySelectorAll<HTMLInputElement>("input")];
  }

  function syncButtons(): void {
    const rows = inputRows();
    if (addButton !== null) {
      addButton.disabled = loading || rows.length >= MAX_INPUTS;
    }
    if (submitButton !== null) {
      submitButton.disabled = loading || rows.length < MIN_INPUTS;
    }
    const removeButtons = inputsHost?.querySelectorAll<HTMLButtonElement>(
      ".comparison-remove",
    );
    removeButtons?.forEach((button) => {
      button.disabled = loading || rows.length <= MIN_INPUTS;
    });
  }

  function addRow(value = ""): HTMLInputElement | null {
    if (inputsHost === null || inputRows().length >= MAX_INPUTS) return null;
    const row = document.createElement("div");
    row.className = "comparison-input-row";
    row.innerHTML = `
      <input
        class="search-input comparison-input"
        type="text"
        dir="ltr"
        autocomplete="off"
        spellcheck="false"
        placeholder="${escapeHtml(t.comparison.placeholder)}"
        aria-label="${escapeHtml(t.comparison.repository)}"
      />
      <button type="button" class="secondary-button comparison-remove">${escapeHtml(t.comparison.remove)}</button>
    `;
    const input = row.querySelector<HTMLInputElement>("input");
    if (input !== null) input.value = value;
    const remove = row.querySelector<HTMLButtonElement>("button");
    remove?.addEventListener("click", () => {
      if (loading || inputRows().length <= MIN_INPUTS) return;
      row.remove();
      clearError();
      syncButtons();
      inputRows()[0]?.focus();
    });
    inputsHost.appendChild(row);
    clearError();
    syncButtons();
    return input;
  }

  function clearError(): void {
    if (formError !== null) {
      formError.hidden = true;
      formError.textContent = "";
    }
    inputRows().forEach((input) => input.removeAttribute("aria-invalid"));
  }

  function showError(message: string, index: number | null): void {
    if (formError !== null) {
      formError.hidden = false;
      formError.textContent = message;
    }
    if (index !== null) {
      const input = inputRows()[index];
      input?.setAttribute("aria-invalid", "true");
      input?.focus();
    }
  }

  function setLoading(value: boolean): void {
    loading = value;
    syncButtons();
    inputRows().forEach((input) => {
      input.disabled = value;
    });
  }

  function render(comparison: RepositoryComparisonDTO): void {
    if (results === null) return;
    const failures = comparison.items.filter(
      (item) => item.status === "error",
    ).length;
    const successes = comparison.items.length - failures;

    const notices: string[] = [];
    if (failures > 0 && successes > 0) notices.push(t.comparison.partial);
    if (failures > 0 && successes === 0) notices.push(t.comparison.allFailed);
    if (!comparison.comparable) notices.push(t.comparison.noRanking);
    if (
      comparison.incompatibilityReason !== null &&
      !comparison.warnings.includes(comparison.incompatibilityReason)
    ) {
      notices.push(comparison.incompatibilityReason);
    }

    const ranking =
      comparison.comparable && comparison.ranking.length > 0
        ? `
          <div class="comparison-ranking">
            <h3>${escapeHtml(t.comparison.ranking)}</h3>
            <ol class="comparison-ranking-list">
              ${comparison.ranking
                .map(
                  (entry) => `
                    <li>
                      <span class="comparison-rank">${entry.rank}</span>
                      <span class="repo-name" dir="ltr">${escapeHtml(entry.fullName)}</span>
                      <span class="comparison-rank-score" dir="ltr">${formatNumber(entry.overallScore)} / 100</span>
                    </li>
                  `,
                )
                .join("")}
            </ol>
          </div>
        `
        : `<p class="comparison-note">${escapeHtml(t.comparison.noRanking)}</p>`;

    const warningList =
      comparison.warnings.length > 0
        ? `
          <div class="comparison-warnings">
            <h3>${escapeHtml(t.comparison.warnings)}</h3>
            <ul>${comparison.warnings
              .map((warning) => `<li>${escapeHtml(warning)}</li>`)
              .join("")}</ul>
          </div>
        `
        : "";

    results.innerHTML = `
      ${notices.length > 0 ? `<div class="comparison-notices">${notices
        .map((notice) => `<p>${escapeHtml(notice)}</p>`)
        .join("")}</div>` : ""}
      ${ranking}
      ${warningList}
      <div class="comparison-items">
        ${comparison.items.map((item) => itemHtml(item, t)).join("")}
      </div>
    `;
  }

  function messageForError(code: string, fallback: string): string {
    switch (code) {
      case "invalid_repository":
      case "repository_not_found":
        return t.states.error.invalidRepo;
      case "github_rate_limited":
      case "rate_limit":
        return t.states.error.rateLimit;
      case "network_error":
      case "github_unreachable":
      case "upstream_unavailable":
        return t.states.error.network;
      case "timeout":
      case "github_timeout":
      case "upstream_timeout":
        return t.states.error.timeout;
      default:
        return fallback || t.states.error.unknown;
    }
  }

  async function submit(): Promise<void> {
    if (loading) return;
    clearError();
    const values = inputRows().map((input) => input.value);
    const validation = validateComparisonInputs(values);
    if (!validation.valid) {
      showError(
        validation.error ?? t.comparison.validationError,
        validation.errorIndex,
      );
      return;
    }

    setLoading(true);
    if (status !== null) {
      status.innerHTML = `<div class="spinner"></div><span>${escapeHtml(t.comparison.loading)}</span>`;
    }
    if (results !== null) results.replaceChildren();

    const response = await client.compare(validation.repositories);

    setLoading(false);
    if (status !== null) status.replaceChildren();

    if (response.error !== null) {
      showError(
        messageForError(response.error.code, response.error.message),
        null,
      );
      return;
    }
    if (response.data === null) {
      showError(t.states.error.invalidResponse, null);
      return;
    }

    render(response.data);
  }

  addButton?.addEventListener("click", () => {
    if (loading) return;
    const input = addRow();
    input?.focus();
  });

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    void submit();
  });

  inputsHost?.addEventListener("input", () => {
    clearError();
  });

  addRow();
  addRow();

  section.dispose = () => {
    client.abort();
  };

  return section;
}
