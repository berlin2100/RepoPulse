/**
 * Main dashboard component — composes all sections.
 *
 * The search control is created once and updated in place. Results and the
 * header are the only regions re-rendered as state changes.
 */

import { Header } from "./Header";
import { Search, type SearchElement } from "./Search";
import { ScoreSummary } from "./ScoreSummary";
import { FactorCards } from "./FactorCards";
import { Recommendations } from "./Recommendations";
import { Limitations } from "./Limitations";
import { ComparisonSection } from "./ComparisonSection";
import { HistorySection } from "./HistorySection";
import { getTranslations } from "../i18n/translations";
import { DashboardController, type DashboardState } from "../state/dashboard";
import { HealthMonitor, type ApiHealthStatus } from "../state/health";

export interface DashboardProps {
  locale?: "fa" | "en";
}

export interface DashboardElement extends HTMLElement {
  dispose(): void;
}

export function Dashboard({ locale = "fa" }: DashboardProps): DashboardElement {
  const t = getTranslations(locale);
  let controller: DashboardController;
  let currentState: DashboardState = { status: "initial" };
  let apiStatus: ApiHealthStatus = "checking";

  const main = document.createElement("main") as DashboardElement;
  main.className = "dashboard";
  main.dir = locale === "fa" ? "rtl" : "ltr";
  main.lang = locale;

  const headerHost = document.createElement("div");
  headerHost.className = "header-host";

  const content = document.createElement("div");
  content.className = "dashboard-content";

  const search: SearchElement = Search({
    onSearch: (repository) => {
      void controller.search(repository);
    },
    locale,
  });
  content.appendChild(search);

  const results = document.createElement("div");
  results.className = "dashboard-results";
  content.appendChild(results);

  const comparison = ComparisonSection({ locale });
  content.appendChild(comparison);

  const history = HistorySection({ locale });
  content.appendChild(history);

  const footer = document.createElement("footer");
  footer.className = "dashboard-footer";
  footer.innerHTML = `<p>${t.footer.disclaimer}</p>`;

  main.appendChild(headerHost);
  main.appendChild(content);
  main.appendChild(footer);

  controller = new DashboardController({
    onStateChange: (state) => {
      currentState = state;
      syncSearch();
      renderResults();
    },
  });

  const health = new HealthMonitor({
    onStatusChange: (status) => {
      apiStatus = status;
      renderHeader();
    },
  });

  function renderHeader(): void {
    headerHost.replaceChildren(Header({ apiStatus, locale }));
  }

  function errorMessage(state: Extract<DashboardState, { status: "error" }>): string {
    switch (state.errorCode) {
      case "github_rate_limited":
      case "rate_limit":
        return t.states.error.rateLimit;
      case "network_error":
      case "upstream_unavailable":
        return t.states.error.network;
      case "timeout":
      case "upstream_timeout":
        return t.states.error.timeout;
      case "invalid_response":
      case "empty_response":
      case "upstream_invalid_response":
        return t.states.error.invalidResponse;
      case "internal_error":
      case "github_upstream_error":
      case "github_invalid_response":
        return t.states.error.server;
      case "invalid_repository":
      case "repository_not_found":
        return t.states.error.invalidRepo;
      default:
        if (state.errorCode?.startsWith("http_5") === true) {
          return t.states.error.server;
        }
        if (state.errorCode?.startsWith("http_4") === true) {
          return t.states.error.invalidRepo;
        }
        return t.states.error.unknown;
    }
  }

  function syncSearch(): void {
    if (currentState.status === "loading") {
      search.update({ loading: true, error: null });
      return;
    }
    if (currentState.status === "error") {
      search.update({ loading: false, error: errorMessage(currentState) });
      return;
    }
    search.update({ loading: false, error: null });
  }

  function renderResults(): void {
    results.replaceChildren();

    if (currentState.status === "loading") {
      const loading = document.createElement("div");
      loading.className = "loading-state";
      loading.innerHTML = `<div class="spinner-large"></div><p>${t.states.loading}</p>`;
      results.appendChild(loading);
      return;
    }

    if (currentState.status === "success") {
      results.appendChild(ScoreSummary({ report: currentState.report, locale }));
      results.appendChild(FactorCards({ factors: currentState.report.factors, locale }));
      results.appendChild(
        Recommendations({ recommendations: currentState.report.recommendations, locale }),
      );
      results.appendChild(Limitations({ report: currentState.report, locale }));
      return;
    }

    if (currentState.status === "error") {
      const errorState = document.createElement("div");
      errorState.className = "error-state";
      errorState.innerHTML = `
        <div class="error-icon" aria-hidden="true">⚠</div>
        <h3></h3>
        <button class="retry-button" type="button"></button>
      `;
      const heading = errorState.querySelector("h3");
      if (heading) heading.textContent = errorMessage(currentState);
      const retry = errorState.querySelector<HTMLButtonElement>("button");
      if (retry) {
        retry.textContent = locale === "fa" ? "تلاش مجدد" : "Retry";
        retry.addEventListener("click", () => controller.retry());
      }
      results.appendChild(errorState);
      return;
    }

    const initial = document.createElement("div");
    initial.className = "initial-state";
    initial.innerHTML = `<p>${t.states.initial}</p>`;
    results.appendChild(initial);
  }

  main.dispose = () => {
    health.dispose();
    controller.dispose();
    comparison.dispose();
    history.dispose();
  };

  renderHeader();
  syncSearch();
  renderResults();
  health.start();

  return main;
}
