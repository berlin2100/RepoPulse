/**
 * Main dashboard component — composes all sections.
 *
 * The search control and header are created once and updated in place.
 * Changing language or theme re-renders localized text from the current
 * dashboard state without clearing repository results or form inputs.
 */

import { Header, type HeaderElement } from "./Header";
import { Search, type SearchElement } from "./Search";
import { ScoreSummary } from "./ScoreSummary";
import { FactorCards } from "./FactorCards";
import { Recommendations } from "./Recommendations";
import { Limitations } from "./Limitations";
import { ComparisonSection } from "./ComparisonSection";
import { HistorySection } from "./HistorySection";
import { DependencySection, type DependencySectionElement } from "./DependencySection";
import { RiskSection } from "./RiskSection";
import { CodeQualitySection } from "./CodeQualitySection";
import { TrendsSection } from "./TrendsSection";
import { getTranslations, type Translations } from "../i18n/translations";
import type { Locale, Preferences, Theme } from "../preferences";
import { DashboardController, type DashboardState } from "../state/dashboard";
import { HealthMonitor, type ApiHealthStatus } from "../state/health";
import { escapeHtml } from "../utils/helpers";

export interface DashboardProps {
  locale?: Locale;
  theme?: Theme;
  onPreferencesChange?: (preferences: Preferences) => void;
}

export interface DashboardElement extends HTMLElement {
  dispose(): void;
}

export function Dashboard({
  locale = "fa",
  theme = "dark",
  onPreferencesChange,
}: DashboardProps = {}): DashboardElement {
  let currentLocale: Locale = locale;
  let currentTheme: Theme = theme;
  let t: Translations = getTranslations(currentLocale);
  let controller: DashboardController;
  let currentState: DashboardState = { status: "initial" };
  let apiStatus: ApiHealthStatus = "checking";

  const main = document.createElement("main") as DashboardElement;
  main.className = "dashboard";
  main.dir = currentLocale === "fa" ? "rtl" : "ltr";
  main.lang = currentLocale;
  main.dataset.theme = currentTheme;

  const headerHost = document.createElement("div");
  headerHost.className = "header-host";

  const content = document.createElement("div");
  content.className = "dashboard-content";

  const search: SearchElement = Search({
    onSearch: (repository) => {
      void controller.search(repository);
    },
    locale: currentLocale,
  });
  content.appendChild(search);

  const results = document.createElement("div");
  results.className = "dashboard-results";
  content.appendChild(results);

  const comparison = ComparisonSection({ locale: currentLocale });
  content.appendChild(comparison);

  const history = HistorySection({ locale: currentLocale });
  content.appendChild(history);

  const dependencies: DependencySectionElement = DependencySection({
    locale: currentLocale,
  });
  content.appendChild(dependencies);

  const footer = document.createElement("footer");
  footer.className = "dashboard-footer";
  footer.innerHTML = `<p>${escapeHtml(t.footer.disclaimer)}</p>`;

  const header: HeaderElement = Header({
    apiStatus,
    locale: currentLocale,
    theme: currentTheme,
    onLocaleChange: (nextLocale) => {
      updatePreferences({ locale: nextLocale, theme: currentTheme });
    },
    onThemeChange: (nextTheme) => {
      updatePreferences({ locale: currentLocale, theme: nextTheme });
    },
  });
  headerHost.appendChild(header);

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

  function updatePreferences(next: Preferences): void {
    if (next.locale === currentLocale && next.theme === currentTheme) return;
    const localeChanged = next.locale !== currentLocale;
    currentLocale = next.locale;
    currentTheme = next.theme;
    t = getTranslations(currentLocale);

    main.dir = currentLocale === "fa" ? "rtl" : "ltr";
    main.lang = currentLocale;
    main.dataset.theme = currentTheme;

    header.update({
      apiStatus,
      locale: currentLocale,
      theme: currentTheme,
    });

    if (localeChanged) {
      search.update({ locale: currentLocale });
      comparison.setLocale(currentLocale);
      history.setLocale(currentLocale);
      dependencies.setLocale(currentLocale);
      footer.innerHTML = `<p>${escapeHtml(t.footer.disclaimer)}</p>`;
      syncSearch();
      renderResults();
    }

    onPreferencesChange?.({ locale: currentLocale, theme: currentTheme });
  }

  function renderHeader(): void {
    header.update({ apiStatus, locale: currentLocale, theme: currentTheme });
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
      loading.innerHTML = `<div class="spinner-large"></div><p>${escapeHtml(t.states.loading)}</p>`;
      results.appendChild(loading);
      return;
    }

    if (currentState.status === "success") {
      results.appendChild(ScoreSummary({ report: currentState.report, locale: currentLocale }));
      results.appendChild(FactorCards({ factors: currentState.report.factors, locale: currentLocale }));
      results.appendChild(RiskSection({ risks: currentState.report.risks, locale: currentLocale }));
      results.appendChild(CodeQualitySection({ codeQuality: currentState.report.codeQuality, locale: currentLocale }));
      results.appendChild(
        Recommendations({ recommendations: currentState.report.recommendations, locale: currentLocale }),
      );
      results.appendChild(Limitations({ report: currentState.report, locale: currentLocale }));
      if (currentState.trends) {
        results.appendChild(TrendsSection({ trends: currentState.trends, locale: currentLocale }));
      }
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
        retry.textContent = t.states.retry;
        retry.addEventListener("click", () => controller.retry());
      }
      results.appendChild(errorState);
      return;
    }

    const initial = document.createElement("div");
    initial.className = "initial-state";
    initial.innerHTML = `<p>${escapeHtml(t.states.initial)}</p>`;
    results.appendChild(initial);
  }

  main.dispose = () => {
    health.dispose();
    controller.dispose();
    comparison.dispose();
    history.dispose();
    dependencies.dispose();
  };

  renderHeader();
  syncSearch();
  renderResults();
  health.start();

  return main;
}
