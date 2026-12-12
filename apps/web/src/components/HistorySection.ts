/**
 * Stored score history section.
 *
 * Historical values are displayed exactly as stored. The browser never
 * recalculates them and never plots an insufficient (`null`) score as zero.
 */

import type { RepositoryHistoryResponseDTO } from "@repopulse/shared";
import { ApiClient, createApiClient } from "../api/client";
import { createHistoryLineChart } from "../charts";
import { getTranslations } from "../i18n/translations";
import { escapeHtml, formatDate, formatNumber, validateRepositoryInput } from "../utils/helpers";
import {
  formatScoreDelta,
  historyPoints,
  summarizeHistory,
} from "../utils/comparison";

export interface HistorySectionProps {
  locale?: "fa" | "en";
  apiClient?: ApiClient;
}

export interface HistorySectionElement extends HTMLElement {
  dispose(): void;
}

export function HistorySection(
  { locale = "fa", apiClient }: HistorySectionProps = {},
): HistorySectionElement {
  const t = getTranslations(locale);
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
    <p class="search-error history-error" role="alert" hidden></p>
    <div class="history-status" role="status" aria-live="polite"></div>
    <div class="history-results"></div>
  `;

  const form = section.querySelector<HTMLFormElement>("form");
  const input = section.querySelector<HTMLInputElement>(".history-input");
  const submitButton = section.querySelector<HTMLButtonElement>(".history-submit");
  const error = section.querySelector<HTMLElement>(".history-error");
  const status = section.querySelector<HTMLElement>(".history-status");
  const results = section.querySelector<HTMLElement>(".history-results");

  let loading = false;

  function setError(message: string): void {
    if (error === null) return;
    error.hidden = message === "";
    error.textContent = message;
    if (message !== "") input?.setAttribute("aria-invalid", "true");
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
      : `${formatNumber(record.overallScore)} <small>/ 100</small> — ${escapeHtml(record.scoreLabel)}`;
  }

  function render(response: RepositoryHistoryResponseDTO): void {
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
                  .map((warning) => `<li>${escapeHtml(warning)}</li>`)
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
      locale,
    );

    const rows = response.records
      .map(
        (record) => `
          <tr>
            <td dir="ltr">${escapeHtml(formatDate(record.capturedAt))}</td>
            <td dir="ltr">${recordScore(record)}</td>
            <td dir="ltr">${formatNumber(record.coverage)}%</td>
            <td dir="ltr">${formatNumber(record.confidence)}%</td>
            <td dir="ltr">${escapeHtml(record.scoringModelVersion)}</td>
          </tr>
        `,
      )
      .join("");

    results.innerHTML = `
      ${
        warnings.length > 0
          ? `<div class="history-warnings"><ul class="comparison-warning-list">${warnings
              .map((warning) => `<li>${escapeHtml(warning)}</li>`)
              .join("")}</ul></div>`
          : ""
      }
      <div class="history-summary">
        <div class="history-card">
          <span class="history-card-label">${escapeHtml(t.history.current)}</span>
          <span class="history-card-value" dir="ltr">${recordScore(current)}</span>
          <span class="history-card-meta" dir="ltr">${escapeHtml(formatDate(current.capturedAt))}</span>
        </div>
        <div class="history-card">
          <span class="history-card-label">${escapeHtml(t.history.previous)}</span>
          <span class="history-card-value" dir="ltr">${
            previous === null ? "—" : recordScore(previous)
          }</span>
          <span class="history-card-meta" dir="ltr">${
            previous === null
              ? escapeHtml(t.history.noPrevious)
              : escapeHtml(formatDate(previous.capturedAt))
          }</span>
        </div>
        <div class="history-card">
          <span class="history-card-label">${escapeHtml(t.history.change)}</span>
          <span class="history-card-value ${changeClass}" dir="ltr">${deltaText}</span>
          <span class="history-card-meta" dir="ltr">${escapeHtml(t.history.model)}: ${escapeHtml(current.scoringModelVersion)}</span>
        </div>
      </div>
      <div class="history-chart">
        <h3>${escapeHtml(t.history.chartTitle)}</h3>
        ${chart}
      </div>
      <p class="history-total">${escapeHtml(t.history.total)}: ${response.total} · ${escapeHtml(t.history.records)}: ${response.records.length}</p>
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
    setError("");
    const validation = validateRepositoryInput(input.value);
    if (!validation.valid || !validation.owner || !validation.name) {
      setError(t.history.invalid);
      input.focus();
      return;
    }

    setLoading(true);
    if (status !== null) {
      status.innerHTML = `<div class="spinner"></div><span>${escapeHtml(t.history.loading)}</span>`;
    }
    if (results !== null) results.replaceChildren();

    const response = await client.history(validation.owner, validation.name);

    setLoading(false);
    if (status !== null) status.replaceChildren();

    if (response.error !== null) {
      setError(messageForError(response.error.code, response.error.message));
      return;
    }
    if (response.data === null) {
      setError(t.states.error.invalidResponse);
      return;
    }

    render(response.data);
  }

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    void submit();
  });

  input?.addEventListener("input", () => setError(""));

  section.dispose = () => {
    client.abort();
  };

  return section;
}
