/**
 * Stored score history section.
 *
 * Historical values are displayed exactly as stored. The browser never
 * recalculates them and never plots an insufficient (`null`) score as zero.
 */

import type { RepositoryHistoryResponseDTO } from "@repopulse/shared";
import { ApiClient, createApiClient } from "../api/client";
import { createHistoryLineChart } from "../charts";
import { formatScoreLabel, getTranslations } from "../i18n/translations";
import type { Locale } from "../preferences";
import { escapeHtml, formatDate, formatNumber, validateRepositoryInput } from "../utils/helpers";
import {
  formatScoreDelta,
  historyPoints,
  summarizeHistory,
} from "../utils/comparison";

export interface HistorySectionProps {
  locale?: Locale;
  apiClient?: ApiClient;
}

export interface HistorySectionElement extends HTMLElement {
  dispose(): void;
  setLocale(locale: Locale): void;
}

type HistoryErrorState =
  | { kind: "invalid" }
  | { kind: "server"; code: string; fallback: string }
  | { kind: "invalidResponse" }
  | null;

export function HistorySection(
  { locale = "fa", apiClient }: HistorySectionProps = {},
): HistorySectionElement {
  let currentLocale: Locale = locale;
  let t = getTranslations(currentLocale);
  const client = apiClient ?? createApiClient();

  const section = document.createElement("section") as HistorySectionElement;
  section.className = "history-section";
  section.setAttribute("aria-labelledby", "history-title");

  section.innerHTML = `
    <div class="section-heading">
      <h2 id="history-title" class="section-title">${escapeHtml(t.history.title)}</h2>
      <p class="section-subtitle">${escapeHtml(t.history.subtitle)}</p>
    </div>
    <form class="search-form history-form" novalidate>
      <div class="search-input-wrapper">
        <input
          class="search-input history-input"
          type="text"
          dir="ltr"
          autocomplete="off"
          spellcheck="false"
          placeholder="${escapeHtml(t.history.placeholder)}"
          aria-label="${escapeHtml(t.history.placeholder)}"
        />
      </div>
      <button type="submit" class="search-button history-submit">${escapeHtml(t.history.load)}</button>
    </form>
    <p class="search-error history-error" role="alert" dir="auto" hidden></p>
    <div class="history-status" role="status" aria-live="polite"></div>
    <div class="history-results"></div>
  `;

  const headingTitle = section.querySelector<HTMLElement>("#history-title");
  const headingSubtitle = section.querySelector<HTMLElement>(".section-subtitle");
  const form = section.querySelector<HTMLFormElement>("form");
  const input = section.querySelector<HTMLInputElement>(".history-input");
  const submitButton = section.querySelector<HTMLButtonElement>(".history-submit");
  const error = section.querySelector<HTMLElement>(".history-error");
  const status = section.querySelector<HTMLElement>(".history-status");
  const results = section.querySelector<HTMLElement>(".history-results");

  let loading = false;
  let errorState: HistoryErrorState = null;
  let lastResponse: RepositoryHistoryResponseDTO | null = null;

  function resolveErrorMessage(state: Exclude<HistoryErrorState, null>): string {
    switch (state.kind) {
      case "invalid":
        return t.history.invalid;
      case "server":
        return messageForError(state.code, state.fallback);
      case "invalidResponse":
        return t.states.error.invalidResponse;
    }
  }

  function setErrorState(
    state: HistoryErrorState,
    focus: boolean,
  ): void {
    errorState = state;
    if (state === null) {
      if (error !== null) {
        error.hidden = true;
        error.textContent = "";
      }
      input?.removeAttribute("aria-invalid");
      return;
    }
    if (error !== null) {
      error.hidden = false;
      error.textContent = resolveErrorMessage(state);
    }
    if (input !== null) {
      input.setAttribute("aria-invalid", "true");
      if (focus) input.focus();
    }
  }

  function setLoading(value: boolean): void {
    loading = value;
    if (input !== null) input.disabled = value;
    if (submitButton !== null) submitButton.disabled = value;
  }

  function messageForError(code: string, fallback: string): string {
    switch (code) {
      case "invalid_repository":
      case "repository_not_found":
        return t.history.invalid;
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
        return fallback || t.history.error;
    }
  }

  function recordScore(record: { overallScore: number | null; scoreLabel: string }): string {
    return record.overallScore === null
      ? escapeHtml(t.history.insufficient)
      : `<span class="bidi-isolate" dir="ltr">${formatNumber(record.overallScore)} <small>/ 100</small></span> — <bdi class="bidi-isolate" dir="auto">${escapeHtml(formatScoreLabel(record.scoreLabel, t))}</bdi>`;
  }

  function render(response: RepositoryHistoryResponseDTO): void {
    lastResponse = response;
    if (results === null) return;

    const summary = summarizeHistory(response.records);
    const warnings: string[] = [...response.warnings];
    if (summary.modelMismatch) warnings.push(t.history.modelMismatch);

    if (summary.current === null) {
      results.innerHTML = `
        <div class="history-empty">
          <p>${escapeHtml(t.history.empty)}</p>
          ${
            warnings.length > 0
              ? `<ul class="comparison-warning-list">${warnings
                  .map((warning) => `<li><span class="bidi-isolate" dir="auto">${escapeHtml(warning)}</span></li>`)
                  .join("")}</ul>`
              : ""
          }
        </div>
      `;
      return;
    }

    const current = summary.current;
    const previous = summary.previous;
    const deltaText =
      summary.delta === null ? "—" : formatScoreDelta(summary.delta);
    const changeClass =
      summary.change === "increase"
        ? "history-change-up"
        : summary.change === "decrease"
          ? "history-change-down"
          : "history-change-flat";

    const chart = createHistoryLineChart(
      historyPoints(response.records),
      720,
      currentLocale,
    );

    const rows = response.records
      .map(
        (record) => `
          <tr>
            <td dir="auto">${escapeHtml(formatDate(record.capturedAt, currentLocale))}</td>
            <td dir="auto">${recordScore(record)}</td>
            <td class="bidi-isolate" dir="ltr">${formatNumber(record.coverage)}%</td>
            <td class="bidi-isolate" dir="ltr">${formatNumber(record.confidence)}%</td>
            <td class="bidi-isolate" dir="ltr">${escapeHtml(record.scoringModelVersion)}</td>
          </tr>
        `,
      )
      .join("");

    results.innerHTML = `
      ${
        warnings.length > 0
          ? `<div class="history-warnings"><ul class="comparison-warning-list">${warnings
              .map((warning) => `<li><span class="bidi-isolate" dir="auto">${escapeHtml(warning)}</span></li>`)
              .join("")}</ul></div>`
          : ""
      }
      <div class="history-summary">
        <div class="history-card">
          <span class="history-card-label">${escapeHtml(t.history.current)}</span>
          <span class="history-card-value bidi-isolate" dir="auto">${recordScore(current)}</span>
          <span class="history-card-meta bidi-isolate" dir="auto">${escapeHtml(formatDate(current.capturedAt, currentLocale))}</span>
        </div>
        <div class="history-card">
          <span class="history-card-label">${escapeHtml(t.history.previous)}</span>
          <span class="history-card-value bidi-isolate" dir="auto">${
            previous === null ? "—" : recordScore(previous)
          }</span>
          <span class="history-card-meta bidi-isolate" dir="auto">${
            previous === null
              ? escapeHtml(t.history.noPrevious)
              : escapeHtml(formatDate(previous.capturedAt, currentLocale))
          }</span>
        </div>
        <div class="history-card">
          <span class="history-card-label">${escapeHtml(t.history.change)}</span>
          <span class="history-card-value ${changeClass} bidi-isolate" dir="ltr">${deltaText}</span>
          <span class="history-card-meta bidi-isolate" dir="auto">${escapeHtml(t.history.model)}: <bdi class="bidi-isolate" dir="ltr">${escapeHtml(current.scoringModelVersion)}</bdi></span>
        </div>
      </div>
      <div class="history-chart">
        <h3>${escapeHtml(t.history.chartTitle)}</h3>
        ${chart}
      </div>
      <p class="history-total">${escapeHtml(t.history.total)}: <span class="bidi-isolate" dir="ltr">${response.total}</span> · ${escapeHtml(t.history.records)}: <span class="bidi-isolate" dir="ltr">${response.records.length}</span></p>
      <div class="history-table-wrapper">
        <table class="history-table">
          <thead>
            <tr>
              <th scope="col">${escapeHtml(t.history.capturedAt)}</th>
              <th scope="col">${escapeHtml(t.comparison.score)}</th>
              <th scope="col">${escapeHtml(t.comparison.coverage)}</th>
              <th scope="col">${escapeHtml(t.comparison.confidence)}</th>
              <th scope="col">${escapeHtml(t.history.model)}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  async function submit(): Promise<void> {
    if (loading || input === null) return;
    setErrorState(null, false);
    const validation = validateRepositoryInput(input.value);
    if (!validation.valid || !validation.owner || !validation.name) {
      setErrorState({ kind: "invalid" }, true);
      return;
    }

    setLoading(true);
    lastResponse = null;
    if (status !== null) {
      status.innerHTML = `<div class="spinner"></div><span>${escapeHtml(t.history.loading)}</span>`;
    }
    if (results !== null) results.replaceChildren();

    const response = await client.history(validation.owner, validation.name);

    setLoading(false);
    if (status !== null) status.replaceChildren();

    if (response.error !== null) {
      setErrorState(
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
      setErrorState({ kind: "invalidResponse" }, false);
      return;
    }

    render(response.data);
  }

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    void submit();
  });

  input?.addEventListener("input", () => setErrorState(null, false));

  section.setLocale = (nextLocale: Locale) => {
    if (nextLocale === currentLocale) return;
    currentLocale = nextLocale;
    t = getTranslations(currentLocale);

    if (headingTitle !== null) headingTitle.textContent = t.history.title;
    if (headingSubtitle !== null) headingSubtitle.textContent = t.history.subtitle;
    if (submitButton !== null) submitButton.textContent = t.history.load;
    if (input !== null) {
      input.placeholder = t.history.placeholder;
      input.setAttribute("aria-label", t.history.placeholder);
    }

    if (status !== null && loading) {
      status.innerHTML = `<div class="spinner"></div><span>${escapeHtml(t.history.loading)}</span>`;
    }
    if (errorState !== null) setErrorState(errorState, false);
    if (lastResponse !== null) render(lastResponse);
  };

  section.dispose = () => {
    client.abort();
  };

  return section;
}
