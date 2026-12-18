/**
 * Repository search component.
 *
 * The component is created once and then updated in place so the user's input
 * and the last submitted query survive loading/error/locale renders.
 */

import { validateRepositoryInput } from "../utils/helpers";
import { getTranslations } from "../i18n/translations";

export interface SearchProps {
  onSearch: (repository: string) => void;
  onInvalid?: (message: string) => void;
  loading?: boolean;
  error?: string | null;
  initialValue?: string;
  locale?: "fa" | "en";
}

export interface SearchUpdate {
  loading?: boolean;
  error?: string | null;
  locale?: "fa" | "en";
}

export interface SearchElement extends HTMLElement {
  update(state: SearchUpdate): void;
}

/**
 * Return the localized validation message for an invalid repository input,
 * or `null` when the input is valid. Shared with tests.
 */
export function getSearchValidationError(
  input: string,
  locale: "fa" | "en" = "fa",
): string | null {
  return validateRepositoryInput(input).valid
    ? null
    : getTranslations(locale).search.validationError;
}

export function Search({
  onSearch,
  onInvalid,
  loading = false,
  error = null,
  initialValue = "",
  locale = "fa",
}: SearchProps): SearchElement {
  let currentLocale: "fa" | "en" = locale;
  let t = getTranslations(currentLocale);

  const section = document.createElement("section") as SearchElement;
  section.className = "search-section";
  section.innerHTML = `
    <form class="search-form" novalidate>
      <div class="search-input-wrapper">
        <label for="repo-input" class="visually-hidden">${t.search.placeholder}</label>
        <input
          type="text"
          id="repo-input"
          class="search-input"
          placeholder="${t.search.placeholder}"
          aria-describedby="search-hint"
          autocomplete="off"
          spellcheck="false"
          dir="ltr"
        />
        <button
          type="submit"
          class="search-button"
          aria-busy="false"
        >
          ${t.search.button}
        </button>
      </div>
      <p id="search-hint" class="search-hint">${t.search.urlPlaceholder}</p>
      <p class="search-error" role="alert" hidden></p>
    </form>
  `;

  const form = section.querySelector<HTMLFormElement>(".search-form")!;
  const label = section.querySelector<HTMLLabelElement>("label");
  const input = section.querySelector<HTMLInputElement>("#repo-input")!;
  const button = section.querySelector<HTMLButtonElement>(".search-button")!;
  const hint = section.querySelector<HTMLParagraphElement>("#search-hint");
  const errorElement = section.querySelector<HTMLParagraphElement>(".search-error")!;

  input.value = initialValue;

  let isLoading = loading;
  let errorSource: "validation" | "external" | null = null;

  function showError(
    message: string | null,
    source: "validation" | "external" = "external",
  ): void {
    if (message === null || message.trim() === "") {
      errorElement.textContent = "";
      errorElement.hidden = true;
      errorSource = null;
      return;
    }
    errorElement.textContent = message;
    errorElement.hidden = false;
    errorSource = source;
  }

  function setLoading(nextLoading: boolean): void {
    isLoading = nextLoading;
    input.disabled = nextLoading;
    button.disabled = nextLoading;
    button.setAttribute("aria-busy", String(nextLoading));
    button.innerHTML = nextLoading
      ? `<span class="spinner" aria-hidden="true"></span>${t.search.loading}`
      : t.search.button;
  }

  function refreshTexts(): void {
    t = getTranslations(currentLocale);
    if (label !== null) label.textContent = t.search.placeholder;
    input.placeholder = t.search.placeholder;
    if (hint !== null) hint.textContent = t.search.urlPlaceholder;
    button.innerHTML = isLoading
      ? `<span class="spinner" aria-hidden="true"></span>${t.search.loading}`
      : t.search.button;
    if (errorSource === "validation" && !errorElement.hidden) {
      showError(getSearchValidationError(input.value, currentLocale), "validation");
    }
  }

  section.update = ({ loading: nextLoading, error: nextError, locale: nextLocale }: SearchUpdate) => {
    if (nextLocale !== undefined && nextLocale !== currentLocale) {
      currentLocale = nextLocale;
      refreshTexts();
    }
    if (nextLoading !== undefined) {
      setLoading(nextLoading);
    }
    if (nextError !== undefined) {
      showError(nextError);
    }
  };

  // Apply the initial server-side error/loading state exactly once.
  setLoading(loading);
  showError(error);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (isLoading) return;

    const value = input.value.trim();
    const validationError = getSearchValidationError(value, currentLocale);
    if (validationError === null) {
      showError(null);
      onSearch(value);
      return;
    }

    showError(validationError, "validation");
    onInvalid?.(validationError);
  });

  // Enter key support (forms do this natively, but keep explicit behavior).
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !isLoading) {
      event.preventDefault();
      form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    }
  });

  return section;
}
