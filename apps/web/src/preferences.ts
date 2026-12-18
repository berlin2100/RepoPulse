/**
 * Persisted dashboard preferences (language and theme).
 *
 * Preferences are stored in `localStorage` with safe fallbacks: missing,
 * invalid, or unreadable values fall back to the existing Persian + dark
 * defaults. Storage failures (private mode, quota, disabled storage) never
 * break the dashboard.
 */

export type Locale = "fa" | "en";
export type Theme = "dark" | "light";

export interface Preferences {
  locale: Locale;
  theme: Theme;
}

export const LOCALE_STORAGE_KEY = "repopulse.locale";
export const THEME_STORAGE_KEY = "repopulse.theme";

export const DEFAULT_LOCALE: Locale = "fa";
export const DEFAULT_THEME: Theme = "dark";

export const DEFAULT_PREFERENCES: Preferences = {
  locale: DEFAULT_LOCALE,
  theme: DEFAULT_THEME,
};

export interface PreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function isLocale(value: unknown): value is Locale {
  return value === "fa" || value === "en";
}

export function isTheme(value: unknown): value is Theme {
  return value === "dark" || value === "light";
}

export function normalizeLocale(value: unknown): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

export function normalizeTheme(value: unknown): Theme {
  return isTheme(value) ? value : DEFAULT_THEME;
}

function defaultStorage(): PreferenceStorage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function loadPreferences(
  storage: PreferenceStorage | null = defaultStorage(),
): Preferences {
  if (storage === null) return { ...DEFAULT_PREFERENCES };

  let locale: Locale = DEFAULT_LOCALE;
  let theme: Theme = DEFAULT_THEME;

  try {
    locale = normalizeLocale(storage.getItem(LOCALE_STORAGE_KEY));
  } catch {
    locale = DEFAULT_LOCALE;
  }

  try {
    theme = normalizeTheme(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    theme = DEFAULT_THEME;
  }

  return { locale, theme };
}

export function savePreferences(
  preferences: Preferences,
  storage: PreferenceStorage | null = defaultStorage(),
): Preferences {
  const normalized: Preferences = {
    locale: normalizeLocale(preferences.locale),
    theme: normalizeTheme(preferences.theme),
  };

  if (storage !== null) {
    try {
      storage.setItem(LOCALE_STORAGE_KEY, normalized.locale);
    } catch {
      // Ignore storage failures; the in-memory preference still applies.
    }
    try {
      storage.setItem(THEME_STORAGE_KEY, normalized.theme);
    } catch {
      // Ignore storage failures; the in-memory preference still applies.
    }
  }

  return normalized;
}

export interface ThemeDocumentRoot {
  lang: string;
  dir: string;
  setAttribute?(name: string, value: string): void;
}

export interface PreferenceDocument {
  documentElement?: ThemeDocumentRoot | null;
  querySelector?(selector: string): { setAttribute(name: string, value: string): void } | null;
}

/**
 * Apply locale/theme to the document root. `dir` is RTL for Persian and LTR
 * for English; `data-theme` selects the CSS token set.
 */
export function applyPreferencesToDocument(
  doc: PreferenceDocument | null | undefined,
  preferences: Preferences,
): Preferences {
  const normalized: Preferences = {
    locale: normalizeLocale(preferences.locale),
    theme: normalizeTheme(preferences.theme),
  };
  const root = doc?.documentElement;
  if (root) {
    const dir = normalized.locale === "fa" ? "rtl" : "ltr";
    root.lang = normalized.locale;
    root.dir = dir;
    if (typeof root.setAttribute === "function") {
      root.setAttribute("lang", normalized.locale);
      root.setAttribute("dir", dir);
      root.setAttribute("data-theme", normalized.theme);
    }
  }

  if (typeof doc?.querySelector === "function") {
    try {
      const meta = doc.querySelector('meta[name="theme-color"]');
      if (meta !== null) {
        meta.setAttribute(
          "content",
          normalized.theme === "light" ? "#f4f7fb" : "#0b1220",
        );
      }
    } catch {
      // Optional metadata only; ignore if unavailable.
    }
  }

  return normalized;
}
