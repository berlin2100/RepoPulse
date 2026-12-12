/**
 * Dashboard header component.
 */

import { PROJECT_VERSION } from "@repopulse/shared";
import { getTranslations } from "../i18n/translations";

export interface HeaderProps {
  apiStatus: "connected" | "disconnected" | "checking";
  locale?: "fa" | "en";
}

export function Header({ apiStatus, locale = "fa" }: HeaderProps): HTMLElement {
  const t = getTranslations(locale);

  const header = document.createElement("header");
  header.className = "dashboard-header";
  header.innerHTML = `
    <div class="header-brand">
      <svg class="logo" viewBox="0 0 64 64" width="40" height="40" aria-hidden="true">
        <rect width="64" height="64" rx="12" fill="#0b1220"/>
        <path d="M10 36h12l6-16 10 32 7-24 5 8h18" fill="none" stroke="#4dd4ac" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <div class="brand-text">
        <h1>${t.app.title}</h1>
        <p class="subtitle">${t.app.subtitle}</p>
      </div>
    </div>
    <div class="header-meta">
      <span class="version">${t.app.version} ${PROJECT_VERSION}</span>
      <div class="api-status" data-status="${apiStatus}">
        <span class="status-dot"></span>
        <span class="status-text">${t.header.apiStatus[apiStatus]}</span>
      </div>
    </div>
  `;

  return header;
}
