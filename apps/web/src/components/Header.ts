/**
 * Dashboard header component.
 *
 * The header is created once and updated in place so changing language or
 * theme keeps keyboard focus on the preference control and never re-mounts
 * the search form or results.
 */

import { PROJECT_VERSION } from "@repopulse/shared";
import { getTranslations } from "../i18n/translations";
import type { Locale, Theme } from "../preferences";
import { escapeHtml } from "../utils/helpers";

export interface HeaderProps {
  apiStatus: "connected" | "disconnected" | "checking";
  locale?: Locale;
  theme?: Theme;
  onLocaleChange?: (locale: Locale) => void;
  onThemeChange?: (theme: Theme) => void;
}

export interface HeaderUpdate {
  apiStatus?: "connected" | "disconnected" | "checking";
  locale?: Locale;
  theme?: Theme;
}

export interface HeaderElement extends HTMLElement {
  update(state: HeaderUpdate): void;
}

export interface HeaderHtmlProps {
  apiStatus: "connected" | "disconnected" | "checking";
  locale?: Locale;
  theme?: Theme;
}

/**
 * Pure HTML builder for the header body (inner markup of `<header>`).
 * Kept exported so keyboard/label localization can be unit-tested without a DOM.
 */
export function headerHtml({
  apiStatus,
  locale = "fa",
  theme = "dark",
}: HeaderHtmlProps): string {
  const t = getTranslations(locale);

  return `
    <div class="header-brand">
      <svg class="logo" viewBox="0 0 64 64" width="40" height="40" aria-hidden="true">
        <rect class="logo-bg" width="64" height="64" rx="12" />
        <path class="logo-stroke" d="M10 36h12l6-16 10 32 7-24 5 8h18" />
      </svg>
      <div class="brand-text">
        <h1>${escapeHtml(t.app.title)}</h1>
        <p class="subtitle">${escapeHtml(t.app.subtitle)}</p>
      </div>
    </div>
    <div class="header-controls">
      <label class="preference-control" for="language-select">
        <span class="preference-label">${escapeHtml(t.header.language)}</span>
        <select
          id="language-select"
          class="preference-select"
          data-preference="locale"
          aria-label="${escapeHtml(t.header.language)}"
        >
          <option value="fa"${locale === "fa" ? " selected" : ""}>${escapeHtml(t.header.languageNames.fa)}</option>
          <option value="en"${locale === "en" ? " selected" : ""}>${escapeHtml(t.header.languageNames.en)}</option>
        </select>
      </label>
      <label class="preference-control" for="theme-select">
        <span class="preference-label">${escapeHtml(t.header.theme)}</span>
        <select
          id="theme-select"
          class="preference-select"
          data-preference="theme"
          aria-label="${escapeHtml(t.header.theme)}"
        >
          <option value="dark"${theme === "dark" ? " selected" : ""}>${escapeHtml(t.header.themeOptions.dark)}</option>
          <option value="light"${theme === "light" ? " selected" : ""}>${escapeHtml(t.header.themeOptions.light)}</option>
        </select>
      </label>
    </div>
    <div class="header-meta">
      <span class="version bidi-isolate" dir="auto">${escapeHtml(t.app.version)} <span class="bidi-isolate" dir="ltr">${escapeHtml(PROJECT_VERSION)}</span></span>
      <div class="api-status" data-status="${apiStatus}">
        <span class="status-dot"></span>
        <span class="status-text">${escapeHtml(t.header.apiStatus[apiStatus])}</span>
      </div>
    </div>
  `;
}

export function Header({
  apiStatus,
  locale = "fa",
  theme = "dark",
  onLocaleChange,
  onThemeChange,
}: HeaderProps): HeaderElement {
  let currentLocale: Locale = locale;
  let currentTheme: Theme = theme;
  let currentApiStatus: "connected" | "disconnected" | "checking" = apiStatus;

  const header = document.createElement("header") as HeaderElement;
  header.className = "dashboard-header";
  header.innerHTML = headerHtml({
    apiStatus: currentApiStatus,
    locale: currentLocale,
    theme: currentTheme,
  });

  const title = header.querySelector<HTMLHeadingElement>(".brand-text h1");
  const subtitle = header.querySelector<HTMLParagraphElement>(".subtitle");
  const languageLabel = header.querySelector<HTMLElement>(
    'label[for="language-select"] .preference-label',
  );
  const themeLabel = header.querySelector<HTMLElement>(
    'label[for="theme-select"] .preference-label',
  );
  const languageSelect = header.querySelector<HTMLSelectElement>("#language-select");
  const themeSelect = header.querySelector<HTMLSelectElement>("#theme-select");
  const version = header.querySelector<HTMLElement>(".version");
  const apiStatusElement = header.querySelector<HTMLElement>(".api-status");
  const apiStatusText = header.querySelector<HTMLElement>(".status-text");

  function refreshTexts(): void {
    const t = getTranslations(currentLocale);
    if (title !== null) title.textContent = t.app.title;
    if (subtitle !== null) subtitle.textContent = t.app.subtitle;
    if (languageLabel !== null) languageLabel.textContent = t.header.language;
    if (themeLabel !== null) themeLabel.textContent = t.header.theme;
    if (languageSelect !== null) {
      languageSelect.setAttribute("aria-label", t.header.language);
      const faOption = languageSelect.querySelector<HTMLOptionElement>('option[value="fa"]');
      const enOption = languageSelect.querySelector<HTMLOptionElement>('option[value="en"]');
      if (faOption !== null) faOption.textContent = t.header.languageNames.fa;
      if (enOption !== null) enOption.textContent = t.header.languageNames.en;
    }
    if (themeSelect !== null) {
      themeSelect.setAttribute("aria-label", t.header.theme);
      const darkOption = themeSelect.querySelector<HTMLOptionElement>('option[value="dark"]');
      const lightOption = themeSelect.querySelector<HTMLOptionElement>('option[value="light"]');
      if (darkOption !== null) darkOption.textContent = t.header.themeOptions.dark;
      if (lightOption !== null) lightOption.textContent = t.header.themeOptions.light;
    }
    if (version !== null) {
      version.innerHTML = `${escapeHtml(t.app.version)} <span class="bidi-isolate" dir="ltr">${escapeHtml(PROJECT_VERSION)}</span>`;
    }
  }

  function refreshApiStatus(): void {
    const t = getTranslations(currentLocale);
    if (apiStatusElement !== null) {
      apiStatusElement.dataset.status = currentApiStatus;
    }
    if (apiStatusText !== null) {
      apiStatusText.textContent = t.header.apiStatus[currentApiStatus];
    }
  }

  if (languageSelect !== null) {
    languageSelect.addEventListener("change", () => {
      const value = languageSelect.value;
      if (value !== "fa" && value !== "en") return;
      if (onLocaleChange !== undefined) {
        onLocaleChange(value);
      } else {
        header.update({ locale: value });
      }
    });
  }

  if (themeSelect !== null) {
    themeSelect.addEventListener("change", () => {
      const value = themeSelect.value;
      if (value !== "dark" && value !== "light") return;
      if (onThemeChange !== undefined) {
        onThemeChange(value);
      } else {
        header.update({ theme: value });
      }
    });
  }

  header.update = ({ apiStatus: nextApiStatus, locale: nextLocale, theme: nextTheme }) => {
    if (nextLocale !== undefined && nextLocale !== currentLocale) {
      currentLocale = nextLocale;
      refreshTexts();
      refreshApiStatus();
    }
    if (nextTheme !== undefined) {
      currentTheme = nextTheme;
    }
    if (nextApiStatus !== undefined) {
      currentApiStatus = nextApiStatus;
      refreshApiStatus();
    }
    if (languageSelect !== null) languageSelect.value = currentLocale;
    if (themeSelect !== null) themeSelect.value = currentTheme;
  };

  return header;
}
