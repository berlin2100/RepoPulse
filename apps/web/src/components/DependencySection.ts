/**
 * Dependency Intelligence section.
 *
 * The browser renders bounded, declarative manifest evidence from
 * `POST /api/dependencies` exactly as supplied by the server. It never
 * installs packages, resolves versions, scans vulnerabilities, or derives
 * dependency risk scores.
 */

import type {
  DependencyDiagnosticDTO,
  DependencyGroup,
  DependencyIntelligenceDTO,
  DependencyManifestAnalysisStatus,
  DependencyManifestDTO,
  DependencyInventoryStatus,
} from "@repopulse/shared";
import { ApiClient, createApiClient, type ApiResponse } from "../api/client";
import { getTranslations, type Translations } from "../i18n/translations";
import type { Locale } from "../preferences";
import {
  escapeHtml,
  formatDate,
  formatNumber,
  safeHttpUrl,
  validateRepositoryInput,
} from "../utils/helpers";

export interface DependencySectionProps {
  locale?: Locale;
  apiClient?: ApiClient;
}

export interface DependencySectionElement extends HTMLElement {
  dispose(): void;
  setLocale(locale: Locale): void;
}

type DependencyErrorState =
  | { kind: "invalid" }
  | { kind: "server"; code: string }
  | { kind: "invalidResponse" }
  | null;

function manifestStatusLabel(
  status: DependencyManifestAnalysisStatus,
  t: Translations,
): string {
  switch (status) {
    case "parsed":
      return t.dependency.statuses.parsed;
    case "partial":
      return t.dependency.statuses.partial;
    case "unsupported":
      return t.dependency.statuses.unsupported;
    case "unavailable":
      return t.dependency.statuses.unavailable;
    case "too_large":
      return t.dependency.statuses.tooLarge;
    case "invalid":
      return t.dependency.statuses.invalid;
    case "not_analyzed":
      return t.dependency.statuses.notAnalyzed;
  }
}

function inventoryStatusLabel(
  status: DependencyInventoryStatus,
  t: Translations,
): string {
  switch (status) {
    case "present":
      return t.dependency.inventoryStatus.present;
    case "missing":
      return t.dependency.inventoryStatus.missing;
    case "unavailable":
      return t.dependency.inventoryStatus.unavailable;
  }
}

function groupLabel(group: DependencyGroup, t: Translations): string {
  switch (group) {
    case "runtime":
      return t.dependency.groups.runtime;
    case "development":
      return t.dependency.groups.development;
    case "peer":
      return t.dependency.groups.peer;
    case "optional":
      return t.dependency.groups.optional;
    case "indirect":
      return t.dependency.groups.indirect;
  }
}

function truncationReasonLabel(
  reason: "github" | "entry_limit" | null,
  t: Translations,
): string {
  if (reason === "github") return t.dependency.truncationReasons.github;
  if (reason === "entry_limit") return t.dependency.truncationReasons.entryLimit;
  return t.dependency.truncationReasons.none;
}

function countText(value: number | null, t: Translations): string {
  return value === null
    ? escapeHtml(t.dependency.notAvailable)
    : escapeHtml(formatNumber(value));
}

function boolText(value: boolean, t: Translations): string {
  return escapeHtml(value ? t.dependency.yes : t.dependency.no);
}

function diagnosticHtml(diagnostic: DependencyDiagnosticDTO): string {
  const path =
    diagnostic.manifestPath === null
      ? ""
      : `<span class="dependency-diagnostic-path bidi-isolate" dir="auto">${escapeHtml(diagnostic.manifestPath)}</span>`;
  return `
    <li class="dependency-diagnostic-item">
      <span class="dependency-diagnostic-code bidi-isolate" dir="auto">${escapeHtml(diagnostic.code)}</span>
      ${path}
      <span class="dependency-diagnostic-message bidi-isolate" dir="auto">${escapeHtml(diagnostic.message)}</span>
    </li>
  `;
}

function manifestHtml(
  manifest: DependencyManifestDTO,
  t: Translations,
): string {
  const statusLabel = manifestStatusLabel(manifest.analysisStatus, t);
  const rootLabel =
    manifest.packageRoot === ""
      ? t.dependency.repositoryRoot
      : manifest.packageRoot;
  const formatLabel =
    manifest.format === null ? t.dependency.notAvailable : manifest.format;
  const reasonLabel =
    manifest.statusReason === null
      ? t.dependency.notAvailable
      : manifest.statusReason;
  const sizeLabel = manifest.sizeBytes === null
    ? t.dependency.notAvailable
    : formatNumber(manifest.sizeBytes);

  const declarations =
    manifest.declarations.length === 0
      ? `<p class="dependency-empty-inline" dir="auto">${escapeHtml(t.dependency.noDeclarations)}</p>`
      : `
        <div class="dependency-table-wrapper">
          <table class="dependency-table dependency-declarations-table">
            <thead>
              <tr>
                <th scope="col">${escapeHtml(t.dependency.name)}</th>
                <th scope="col">${escapeHtml(t.dependency.group)}</th>
                <th scope="col">${escapeHtml(t.dependency.constraint)}</th>
              </tr>
            </thead>
            <tbody>
              ${manifest.declarations
                .map(
                  (declaration) => `
                    <tr>
                      <td class="bidi-isolate" dir="ltr">${escapeHtml(declaration.name)}</td>
                      <td dir="auto">${escapeHtml(groupLabel(declaration.group, t))}</td>
                      <td class="bidi-isolate" dir="ltr">${
                        declaration.constraint === null
                          ? escapeHtml(t.dependency.noConstraint)
                          : escapeHtml(declaration.constraint)
                      }</td>
                    </tr>
                  `,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `;

  const diagnostics =
    manifest.diagnostics.length === 0
      ? `<p class="dependency-empty-inline" dir="auto">${escapeHtml(t.dependency.noDiagnostics)}</p>`
      : `<ul class="dependency-diagnostics-list">${manifest.diagnostics
          .map((diagnostic) => diagnosticHtml(diagnostic))
          .join("")}</ul>`;

  return `
    <article class="dependency-manifest">
      <div class="dependency-manifest-header">
        <h4 class="dependency-manifest-path bidi-isolate" dir="ltr">${escapeHtml(manifest.path)}</h4>
        <span class="dependency-badge bidi-isolate" dir="auto">${escapeHtml(statusLabel)}</span>
      </div>
      <dl class="dependency-manifest-meta">
        <div>
          <dt>${escapeHtml(t.dependency.packageRoot)}</dt>
          <dd class="bidi-isolate" dir="auto">${escapeHtml(rootLabel)}</dd>
        </div>
        <div>
          <dt>${escapeHtml(t.dependency.ecosystem)}</dt>
          <dd class="bidi-isolate" dir="ltr">${escapeHtml(manifest.ecosystem)}</dd>
        </div>
        <div>
          <dt>${escapeHtml(t.dependency.format)}</dt>
          <dd class="bidi-isolate" dir="ltr">${escapeHtml(formatLabel)}</dd>
        </div>
        <div>
          <dt>${escapeHtml(t.dependency.blobSha)}</dt>
          <dd class="bidi-isolate dependency-sha" dir="ltr">${escapeHtml(manifest.blobSha)}</dd>
        </div>
        <div>
          <dt>${escapeHtml(t.dependency.sizeBytes)}</dt>
          <dd class="bidi-isolate" dir="ltr">${escapeHtml(sizeLabel)}</dd>
        </div>
        <div>
          <dt>${escapeHtml(t.dependency.status)}</dt>
          <dd class="bidi-isolate" dir="auto">${escapeHtml(statusLabel)}</dd>
        </div>
        <div>
          <dt>${escapeHtml(t.dependency.reason)}</dt>
          <dd class="bidi-isolate" dir="auto">${escapeHtml(reasonLabel)}</dd>
        </div>
      </dl>
      <details class="dependency-manifest-details">
        <summary>${escapeHtml(t.dependency.manifestDetails)}</summary>
        <h5 class="dependency-subsection-title">${escapeHtml(t.dependency.declarations)}</h5>
        ${declarations}
        <h5 class="dependency-subsection-title">${escapeHtml(t.dependency.diagnostics)}</h5>
        ${diagnostics}
      </details>
    </article>
  `;
}

/** Render a validated DependencyIntelligenceDTO as localized, escaped HTML. */
export function dependencyResultHtml(
  data: DependencyIntelligenceDTO,
  locale: Locale = "fa",
): string {
  const t = getTranslations(locale);
  const repositoryUrl = safeHttpUrl(data.repository.htmlUrl);
  const repositoryName = escapeHtml(data.repository.fullName);
  const repositoryLink =
    repositoryUrl === null
      ? `<span class="repo-name dependency-repo-name" dir="ltr">${repositoryName}</span>`
      : `<a class="repo-name dependency-repo-name" href="${escapeHtml(repositoryUrl)}" target="_blank" rel="noopener noreferrer" dir="ltr">${repositoryName}</a>`;

  const ecosystemItems = data.inventory.ecosystems
    .map(
      (ecosystem) => `
        <li>
          <span class="bidi-isolate" dir="ltr">${escapeHtml(ecosystem.id)}</span>:
          <span class="bidi-isolate" dir="ltr">${escapeHtml(formatNumber(ecosystem.packageRootCount))}</span>
        </li>
      `,
    )
    .join("");
  const ecosystemsHtml =
    data.inventory.ecosystems.length === 0
      ? `<p class="dependency-empty-inline" dir="auto">${escapeHtml(t.dependency.noEcosystems)}</p>`
      : `<ul class="dependency-ecosystems-list">${ecosystemItems}</ul>`;

  const summaryEntries: ReadonlyArray<[string, number | null]> = [
    [t.dependency.summaryLabels.parsed, data.summary.parsedManifests],
    [t.dependency.summaryLabels.partial, data.summary.partialManifests],
    [t.dependency.summaryLabels.unsupported, data.summary.unsupportedManifests],
    [t.dependency.summaryLabels.unavailable, data.summary.unavailableManifests],
    [t.dependency.summaryLabels.tooLarge, data.summary.tooLargeManifests],
    [t.dependency.summaryLabels.invalid, data.summary.invalidManifests],
    [t.dependency.summaryLabels.notAnalyzed, data.summary.notAnalyzedManifests],
    [t.dependency.summaryLabels.observedDeclarations, data.summary.observedDeclarations],
  ];
  const summaryHtml = summaryEntries
    .map(
      ([label, value]) => `
        <div class="dependency-summary-card">
          <dt>${escapeHtml(label)}</dt>
          <dd class="bidi-isolate" dir="ltr">${countText(value, t)}</dd>
        </div>
      `,
    )
    .join("");

  const inventoryStatus = inventoryStatusLabel(data.inventory.status, t);
  const manifestsHtml =
    data.manifests.length === 0
      ? `<div class="dependency-empty">
          <p dir="auto">${escapeHtml(
            data.inventory.status === "missing"
              ? t.dependency.inventoryNote.missing
              : data.inventory.status === "unavailable"
                ? t.dependency.inventoryNote.unavailable
                : t.dependency.noManifests,
          )}</p>
        </div>`
      : `<div class="dependency-manifests-list">${data.manifests
          .map((manifest) => manifestHtml(manifest, t))
          .join("")}</div>`;

  const warningsHtml =
    data.warnings.length === 0
      ? `<p class="dependency-empty-inline" dir="auto">${escapeHtml(t.dependency.noWarnings)}</p>`
      : `<ul class="dependency-warnings-list">${data.warnings
          .map((warning) => diagnosticHtml(warning))
          .join("")}</ul>`;

  const limitationsHtml =
    data.limitations.length === 0
      ? `<p class="dependency-empty-inline" dir="auto">${escapeHtml(t.dependency.notAvailable)}</p>`
      : `<ul class="dependency-limitations-list">${data.limitations
          .map((limitation) => `<li dir="auto">${escapeHtml(limitation)}</li>`)
          .join("")}</ul>`;

  return `
    <div class="dependency-overview">
      <div class="dependency-overview-head">
        ${repositoryLink}
        <span class="dependency-badge bidi-isolate" dir="auto">${escapeHtml(inventoryStatus)}</span>
      </div>
      <p class="dependency-generated" dir="auto">${escapeHtml(t.dependency.generatedAt)}: <bdi class="bidi-isolate" dir="auto">${escapeHtml(formatDate(data.generatedAt, locale))}</bdi></p>
      <dl class="dependency-inventory-grid">
        <div>
          <dt>${escapeHtml(t.dependency.manifestCount)}</dt>
          <dd class="bidi-isolate" dir="ltr">${countText(data.inventory.manifestCount, t)}</dd>
        </div>
        <div>
          <dt>${escapeHtml(t.dependency.packageRootCount)}</dt>
          <dd class="bidi-isolate" dir="ltr">${countText(data.inventory.packageRootCount, t)}</dd>
        </div>
        <div>
          <dt>${escapeHtml(t.dependency.treeTruncated)}</dt>
          <dd class="bidi-isolate" dir="auto">${boolText(data.inventory.treeTruncated, t)}</dd>
        </div>
        <div>
          <dt>${escapeHtml(t.dependency.treeTruncatedReason)}</dt>
          <dd class="bidi-isolate" dir="auto">${escapeHtml(truncationReasonLabel(data.inventory.treeTruncatedReason, t))}</dd>
        </div>
        <div>
          <dt>${escapeHtml(t.dependency.lowerBound)}</dt>
          <dd class="bidi-isolate" dir="auto">${boolText(data.inventory.isLowerBound, t)}</dd>
        </div>
      </dl>
      ${
        data.inventory.isLowerBound
          ? `<p class="dependency-lower-bound-note" dir="auto">${escapeHtml(t.dependency.lowerBoundNote)}</p>`
          : ""
      }
      <div class="dependency-ecosystems">
        <h3>${escapeHtml(t.dependency.ecosystems)}</h3>
        ${ecosystemsHtml}
      </div>
    </div>
    <div class="dependency-summary">
      <h3>${escapeHtml(t.dependency.summary)}</h3>
      <dl class="dependency-summary-grid">${summaryHtml}</dl>
    </div>
    <div class="dependency-manifests-section">
      <h3>${escapeHtml(t.dependency.manifests)}</h3>
      ${manifestsHtml}
    </div>
    <div class="dependency-warnings">
      <h3>${escapeHtml(t.dependency.warnings)}</h3>
      ${warningsHtml}
    </div>
    <div class="dependency-limitations">
      <h3>${escapeHtml(t.dependency.limitations)}</h3>
      ${limitationsHtml}
    </div>
  `;
}

export function DependencySection(
  { locale = "fa", apiClient }: DependencySectionProps = {},
): DependencySectionElement {
  let currentLocale: Locale = locale;
  let t = getTranslations(currentLocale);
  const client = apiClient ?? createApiClient();

  const section = document.createElement("section") as DependencySectionElement;
  section.className = "dependency-section";
  section.setAttribute("aria-labelledby", "dependency-title");

  section.innerHTML = `
    <div class="section-heading">
      <h2 id="dependency-title" class="section-title">${escapeHtml(t.dependency.title)}</h2>
      <p class="section-subtitle">${escapeHtml(t.dependency.subtitle)}</p>
    </div>
    <form class="search-form dependency-form" novalidate>
      <div class="search-input-wrapper">
        <label for="dependency-repo-input" class="visually-hidden">${escapeHtml(t.dependency.repository)}</label>
        <input
          id="dependency-repo-input"
          class="search-input dependency-input"
          type="text"
          dir="ltr"
          autocomplete="off"
          spellcheck="false"
          placeholder="${escapeHtml(t.dependency.placeholder)}"
          aria-label="${escapeHtml(t.dependency.repository)}"
        />
      </div>
      <button type="submit" class="search-button dependency-submit">${escapeHtml(t.dependency.load)}</button>
    </form>
    <p class="search-error dependency-error" role="alert" dir="auto" hidden></p>
    <div class="dependency-status" role="status" aria-live="polite"></div>
    <div class="dependency-results"></div>
  `;

  const headingTitle = section.querySelector<HTMLElement>("#dependency-title");
  const headingSubtitle = section.querySelector<HTMLElement>(".section-subtitle");
  const form = section.querySelector<HTMLFormElement>("form");
  const label = section.querySelector<HTMLLabelElement>("label");
  const input = section.querySelector<HTMLInputElement>(".dependency-input");
  const submitButton = section.querySelector<HTMLButtonElement>(".dependency-submit");
  const error = section.querySelector<HTMLElement>(".dependency-error");
  const status = section.querySelector<HTMLElement>(".dependency-status");
  const results = section.querySelector<HTMLElement>(".dependency-results");

  let loading = false;
  let errorState: DependencyErrorState = null;
  let lastResult: DependencyIntelligenceDTO | null = null;

  function messageForError(code: string): string {
    switch (code) {
      case "invalid_repository":
      case "repository_not_found":
        return t.dependency.invalid;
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
      case "internal_error":
      case "github_upstream_error":
      case "github_invalid_response":
      case "server_error":
        return t.states.error.server;
      default:
        return t.dependency.error;
    }
  }

  function resolveErrorMessage(state: Exclude<DependencyErrorState, null>): string {
    switch (state.kind) {
      case "invalid":
        return t.dependency.invalid;
      case "server":
        return messageForError(state.code);
      case "invalidResponse":
        return t.states.error.invalidResponse;
    }
  }

  function setErrorState(state: DependencyErrorState, focus: boolean): void {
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
    if (state.kind === "invalid") {
      input?.setAttribute("aria-invalid", "true");
      if (focus) input?.focus();
    } else {
      input?.removeAttribute("aria-invalid");
    }
  }

  function setLoading(value: boolean): void {
    loading = value;
    if (input !== null) input.disabled = value;
    if (submitButton !== null) {
      submitButton.disabled = value;
      submitButton.setAttribute("aria-busy", String(value));
    }
    results?.setAttribute("aria-busy", String(value));
  }

  function showLoadingStatus(): void {
    if (status !== null) {
      status.innerHTML = `<div class="spinner"></div><span>${escapeHtml(t.dependency.loading)}</span>`;
    }
  }

  function render(data: DependencyIntelligenceDTO): void {
    lastResult = data;
    if (results !== null) {
      results.innerHTML = dependencyResultHtml(data, currentLocale);
    }
  }

  async function submit(): Promise<void> {
    if (loading || input === null) return;
    setErrorState(null, false);
    const validation = validateRepositoryInput(input.value);
    if (!validation.valid) {
      setErrorState({ kind: "invalid" }, true);
      return;
    }

    setLoading(true);
    lastResult = null;
    showLoadingStatus();
    if (results !== null) results.replaceChildren();

    let response: ApiResponse<DependencyIntelligenceDTO>;
    try {
      response = await client.dependencies(input.value.trim());
    } catch {
      setLoading(false);
      if (status !== null) status.replaceChildren();
      setErrorState({ kind: "server", code: "unexpected_error" }, false);
      return;
    }

    setLoading(false);
    if (status !== null) status.replaceChildren();

    if (response.error !== null) {
      setErrorState({ kind: "server", code: response.error.code }, false);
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

    if (headingTitle !== null) headingTitle.textContent = t.dependency.title;
    if (headingSubtitle !== null) headingSubtitle.textContent = t.dependency.subtitle;
    if (label !== null) label.textContent = t.dependency.repository;
    if (input !== null) {
      input.placeholder = t.dependency.placeholder;
      input.setAttribute("aria-label", t.dependency.repository);
    }
    if (submitButton !== null) submitButton.textContent = t.dependency.load;

    if (loading) showLoadingStatus();
    if (errorState !== null) setErrorState(errorState, false);
    if (lastResult !== null) render(lastResult);
  };

  section.dispose = () => {
    client.abort();
  };

  return section;
}
