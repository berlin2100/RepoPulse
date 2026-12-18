/**
 * RepoPulse Dashboard — main entry point.
 */

import { Dashboard, type DashboardElement } from "./components/Dashboard";
import { PROJECT_VERSION, CURRENT_PHASE } from "@repopulse/shared";
import { formatTranslation, getTranslations } from "./i18n/translations";
import {
  applyPreferencesToDocument,
  loadPreferences,
  savePreferences,
  type Locale,
} from "./preferences";

function updateDocumentMeta(locale: Locale): void {
  const t = getTranslations(locale);
  document.title = t.meta.documentTitle;

  const status = document.querySelector<HTMLElement>("#build-status");
  if (status) {
    status.textContent = formatTranslation(t.meta.buildStatus, {
      version: PROJECT_VERSION,
      phase: CURRENT_PHASE,
    });
  }
}

// Apply persisted language/theme before mounting to avoid a flash of defaults.
const initialPreferences = loadPreferences();
applyPreferencesToDocument(document, initialPreferences);
updateDocumentMeta(initialPreferences.locale);

// Mount dashboard
const app = document.querySelector<HTMLElement>("#app");
if (app) {
  const dashboard: DashboardElement = Dashboard({
    locale: initialPreferences.locale,
    theme: initialPreferences.theme,
    onPreferencesChange: (next) => {
      const saved = savePreferences(next);
      applyPreferencesToDocument(document, saved);
      updateDocumentMeta(saved.locale);
    },
  });
  app.appendChild(dashboard);
  window.addEventListener("pagehide", () => dashboard.dispose(), { once: true });
}

const year = document.querySelector<HTMLElement>("#year");
if (year) {
  year.textContent = String(new Date().getFullYear());
}
