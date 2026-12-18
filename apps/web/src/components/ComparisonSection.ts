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
import { formatScoreLabel, getTranslations } from "../i18n/translations";
import type { Locale } from "../preferences";
import { escapeHtml, formatDate, formatNumber, safeHttpUrl } from "../utils/helpers";
import { validateComparisonInputs } from "../utils/comparison";

export interface ComparisonSectionProps {
  locale?: Locale;
  apiClient?: ApiClient;
}

export interface ComparisonSectionElement extends HTMLElement {
  dispose(): void;
  setLocale(locale: Locale): void;
}

type ComparisonErrorState =
  | { kind: "validation"; index: number | null }
  | { kind: "server"; code: string; fallback: string }
  | { kind: "invalidResponse" }
  | null;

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
  locale: Locale,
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
        <p class="comparison-error-code bidi-isolate" dir="ltr">${escapeHtml(code)}</p>
        <p class="comparison-error-message" dir="auto">${escapeHtml(message)}</p>
      </article>
    `;
  }

  const scoreText =
    item.overallScore === null
      ? escapeHtml(t.comparison.insufficient)
      : `${formatNumber(item.overallScore)} <small>/ 100</small>`;
  const labelText = item.scoreLabel === null ? "—" : escapeHtml(formatScoreLabel(item.scoreLabel, t));
  const rank =
    item.rank === null
      ? ""
      : `<span class="comparison-badge bidi-isolate" dir="auto">${escapeHtml(t.comparison.rank)} <span class="bidi-isolate" dir="ltr">${item.rank}</span></span>`;

  const factors = item.factors
    .map((factor) => {
      const value = factor.available
        ? `<td class="bidi-isolate" dir="ltr">${formatNumber(factor.score)}</td>`
        : `<td class="bidi-isolate" dir="auto">${escapeHtml(t.comparison.unavailableFactor)}</td>`;
      return `
        <tr>
          <th scope="row" dir="auto">${escapeHtml(factorLabel(factor.id, factor.name, t))}</th>
          ${value}
          <td class="bidi-isolate" dir="ltr">${formatNumber(factor.weight * 100)}%</td>
          <td class="bidi-isolate" dir="ltr">${formatNumber(factor.confidence)}%</td>
        </tr>
      `;
    })
    .join("");

  const warnings =
    item.warnings.length > 0
      ? `<ul class="comparison-warning-list">${item.warnings
          .map((warning) => `<li><span class="bidi-isolate" dir="auto">${escapeHtml(warning)}</span></li>`)
          .join("")}</ul>`
      : "";

  const repoUrl = safeHttpUrl(item.repository.htmlUrl);
  const repoName = escapeHtml(item.repository.fullName);
  const repoLink = repoUrl === null
    ? `<span class="repo-name" dir="ltr">${repoName}</span>`
    : `<a class="repo-name" href="${escapeHtml(repoUrl)}" target="_blank" rel="noopener noreferrer" dir="ltr">${repoName}</a>`;

  return `
    <article class="comparison-item">
      <div class="comparison-item-head">
        ${repoLink}
        <div class="comparison-item-badges">
          ${rank}
          <span class="comparison-badge bidi-isolate" dir="auto">${labelText}</span>
        </div>
      </div>
      <div class="comparison-score bidi-isolate" dir="ltr">${scoreText}</div>
      <dl class="comparison-metrics">
        <div><dt>${escapeHtml(t.comparison.coverage)}</dt><dd class="bidi-isolate" dir="ltr">${formatNumber(item.coverage ?? 0)}%</dd></div>
        <div><dt>${escapeHtml(t.comparison.confidence)}</dt><dd class="bidi-isolate" dir="ltr">${formatNumber(item.confidence ?? 0)}%</dd></div>
        <div><dt>${escapeHtml(t.comparison.model)}</dt><dd class="bidi-isolate" dir="ltr">${escapeHtml(item.scoringModelVersion ?? "—")}</dd></div>
      </dl>
      <p class="comparison-analyzed">${escapeHtml(t.score.analyzedAt)}: <bdi class="bidi-isolate" dir="auto">${escapeHtml(formatDate(item.analyzedAt ?? "", locale))}</bdi></p>
      <h4 class="comparison-factors-title">${escapeHtml(t.comparison.factors)}</h4>
      <div class="comparison-factor-table-wrapper">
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
      </div>
      ${warnings}
    </article>
  `;
}

export function ComparisonSection(
  { locale = "fa", apiClient }: ComparisonSectionProps = {},
): ComparisonSectionElement {
  let currentLocale: Locale = locale;
  let t = getTranslations(currentLocale);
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
      <p class="comparison-form-error" role="alert" dir="auto" hidden></p>
    </form>
    <div class="comparison-status" role="status" aria-live="polite"></div>
    <div class="comparison-results"></div>
  `;

  const headingTitle = section.querySelector<HTMLElement>("#comparison-title");
  const headingSubtitle = section.querySelector<HTMLElement>(".section-subtitle");
  const form = section.querySelector<HTMLFormElement>("form");
  const inputsHost = section.querySelector<HTMLElement>(".comparison-inputs");
  const addButton = section.querySelector<HTMLButtonElement>(".comparison-add");
  const submitButton = section.querySelector<HTMLButtonElement>(".comparison-submit");
  const formError = section.querySelector<HTMLElement>(".comparison-form-error");
  const status = section.querySelector<HTMLElement>(".comparison-status");
  const results = section.querySelector<HTMLElement>(".comparison-results");

  let loading = false;
  let errorState: ComparisonErrorState = null;
  let lastComparison: RepositoryComparisonDTO | null = null;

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
    errorState = null;
    if (formError !== null) {
      formError.hidden = true;
      formError.textContent = "";
    }
    inputRows().forEach((input) => input.removeAttribute("aria-invalid"));
  }

  function resolveErrorMessage(state: Exclude<ComparisonErrorState, null>): string {
    switch (state.kind) {
      case "validation": {
        const values = inputRows().map((input) => input.value);
        const validation = validateComparisonInputs(values, currentLocale);
        return validation.error ?? t.comparison.validationError;
      }
      case "server":
        return messageForError(state.code, state.fallback);
      case "invalidResponse":
        return t.states.error.invalidResponse;
    }
  }

  function showErrorState(
    state: Exclude<ComparisonErrorState, null>,
    focus: boolean,
  ): void {
    errorState = state;
    if (formError !== null) {
      formError.hidden = false;
      formError.textContent = resolveErrorMessage(state);
    }
    inputRows().forEach((input) => input.removeAttribute("aria-invalid"));
    const index = state.kind === "validation" ? state.index : null;
    if (index !== null) {
      const input = inputRows()[index];
      input?.setAttribute("aria-invalid", "true");
      if (focus) input?.focus();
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
    lastComparison = comparison;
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
                      <span class="comparison-rank-score bidi-isolate" dir="ltr">${formatNumber(entry.overallScore)} / 100</span>
                    </li>
                  `,
                )
                .join("")}
            </ol>
          </div>
        `
        : `<p class="comparison-note" dir="auto">${escapeHtml(t.comparison.noRanking)}</p>`;

    const warningList =
      comparison.warnings.length > 0
        ? `
          <div class="comparison-warnings">
            <h3>${escapeHtml(t.comparison.warnings)}</h3>
            <ul>${comparison.warnings
              .map((warning) => `<li><span class="bidi-isolate" dir="auto">${escapeHtml(warning)}</span></li>`)
              .join("")}</ul>
          </div>
        `
        : "";

    results.innerHTML = `
      ${notices.length > 0 ? `<div class="comparison-notices">${notices
        .map((notice) => `<p dir="auto">${escapeHtml(notice)}</p>`)
        .join("")}</div>` : ""}
      ${ranking}
      ${warningList}
      <div class="comparison-items">
        ${comparison.items.map((item) => itemHtml(item, t, currentLocale)).join("")}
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
    const validation = validateComparisonInputs(values, currentLocale);
    if (!validation.valid) {
      showErrorState(
        { kind: "validation", index: validation.errorIndex },
        true,
      );
      return;
    }

    setLoading(true);
    lastComparison = null;
    if (status !== null) {
      status.innerHTML = `<div class="spinner"></div><span>${escapeHtml(t.comparison.loading)}</span>`;
    }
    if (results !== null) results.replaceChildren();

    const response = await client.compare(validation.repositories);

    setLoading(false);
    if (status !== null) status.replaceChildren();

    if (response.error !== null) {
      showErrorState(
        {
          kind: "server",
          code: response.error.code,
          fallback: response.error.message,
        },
        false,
      );
      return;
    }
    if (response.data === null) {
      showErrorState({ kind: "invalidResponse" }, false);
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

  section.setLocale = (nextLocale: Locale) => {
    if (nextLocale === currentLocale) return;
    currentLocale = nextLocale;
    t = getTranslations(currentLocale);

    if (headingTitle !== null) headingTitle.textContent = t.comparison.title;
    if (headingSubtitle !== null) headingSubtitle.textContent = t.comparison.subtitle;
    if (addButton !== null) addButton.textContent = t.comparison.add;
    if (submitButton !== null) submitButton.textContent = t.comparison.submit;

    inputRows().forEach((input) => {
      input.placeholder = t.comparison.placeholder;
      input.setAttribute("aria-label", t.comparison.repository);
    });
    inputsHost?.querySelectorAll<HTMLButtonElement>(".comparison-remove").forEach((button) => {
      button.textContent = t.comparison.remove;
    });

    if (status !== null && loading) {
      status.innerHTML = `<div class="spinner"></div><span>${escapeHtml(t.comparison.loading)}</span>`;
    }
    if (errorState !== null) showErrorState(errorState, false);
    if (lastComparison !== null) render(lastComparison);
  };

  addRow();
  addRow();

  section.dispose = () => {
    client.abort();
  };

  return section;
}
