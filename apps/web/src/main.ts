/**
 * RepoPulse Dashboard — main entry point.
 */

import { Dashboard, type DashboardElement } from "./components/Dashboard";
import { PROJECT_NAME, PROJECT_VERSION, CURRENT_PHASE } from "@repopulse/shared";

// Mount dashboard
const app = document.querySelector<HTMLElement>("#app");
if (app) {
  const dashboard = Dashboard({ locale: "fa" }) as DashboardElement;
  app.appendChild(dashboard);
  window.addEventListener("pagehide", () => dashboard.dispose(), { once: true });
}

// Update build status
const status = document.querySelector<HTMLElement>("#build-status");
if (status) {
  status.textContent = `${PROJECT_NAME} v${PROJECT_VERSION} · Phase ${CURRENT_PHASE} — ingestion, deterministic health scoring, and the interactive dashboard are available via API, CLI, and web.`;
}

const year = document.querySelector<HTMLElement>("#year");
if (year) {
  year.textContent = String(new Date().getFullYear());
}
