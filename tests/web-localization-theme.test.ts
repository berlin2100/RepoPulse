import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  enTranslations,
  faTranslations,
  formatScoreLabel,
  formatTranslation,
  getTranslations,
} from "../apps/web/src/i18n/translations";
import {
  DEFAULT_PREFERENCES,
  LOCALE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  applyPreferencesToDocument,
  isLocale,
  isTheme,
  loadPreferences,
  normalizeLocale,
  normalizeTheme,
  savePreferences,
  type PreferenceStorage,
} from "../apps/web/src/preferences";
import { headerHtml } from "../apps/web/src/components/Header";
import { formatDate, getPriorityColorVar, getToneColorVar } from "../apps/web/src/utils/helpers";
import { validateComparisonInputs } from "../apps/web/src/utils/comparison";
import {
  createCoverageConfidenceBars,
  createFactorBarChart,
  createHistoryLineChart,
  createOverallScoreGauge,
} from "../apps/web/src/charts";
import { FactorCards } from "../apps/web/src/components/FactorCards";
import { ScoreSummary } from "../apps/web/src/components/ScoreSummary";
import { recommendationsHtml } from "../apps/web/src/components/Recommendations";
import { riskSectionHtml } from "../apps/web/src/components/RiskSection";
import { codeQualitySectionHtml } from "../apps/web/src/components/CodeQualitySection";
import { trendsSectionHtml } from "../apps/web/src/components/TrendsSection";
import { makeReport } from "./helpers/reports";

const styles = readFileSync(new URL("../apps/web/styles.css", import.meta.url), "utf8");
const dashboardSource = readFileSync(
  new URL("../apps/web/src/components/Dashboard.ts", import.meta.url),
  "utf8",
);
const searchSource = readFileSync(
  new URL("../apps/web/src/components/Search.ts", import.meta.url),
  "utf8",
);
const comparisonSource = readFileSync(
  new URL("../apps/web/src/components/ComparisonSection.ts", import.meta.url),
  "utf8",
);
const historySource = readFileSync(
  new URL("../apps/web/src/components/HistorySection.ts", import.meta.url),
  "utf8",
);
const dependencySource = readFileSync(
  new URL("../apps/web/src/components/DependencySection.ts", import.meta.url),
  "utf8",
);
const mainSource = readFileSync(
  new URL("../apps/web/src/main.ts", import.meta.url),
  "utf8",
);
const indexHtml = readFileSync(new URL("../apps/web/index.html", import.meta.url), "utf8");

function flattenTranslations(
  value: unknown,
  prefix = "",
): Array<{ key: string; value: string }> {
  if (typeof value === "string") return [{ key: prefix, value }];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    flattenTranslations(child, prefix === "" ? key : `${prefix}.${key}`),
  );
}

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? "").sort();
}

function makeStorage(initial: Record<string, string> = {}): {
  storage: PreferenceStorage;
  data: Record<string, string>;
} {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    storage: {
      getItem(key: string): string | null {
        return key in data ? (data[key] ?? null) : null;
      },
      setItem(key: string, value: string): void {
        data[key] = value;
      },
    },
  };
}

function renderWithStubDocument(render: () => { innerHTML: string }): string {
  const globalRecord = globalThis as unknown as Record<string, unknown>;
  const hadDocument = "document" in globalRecord;
  const previous = globalRecord.document;
  globalRecord.document = {
    createElement: () => ({
      className: "",
      innerHTML: "",
      setAttribute(_name: string, _value: string): void {},
    }),
  };
  try {
    return render().innerHTML;
  } finally {
    if (hadDocument) {
      globalRecord.document = previous;
    } else {
      delete globalRecord.document;
    }
  }
}

function token(block: string, name: string): string {
  const match = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (match?.[1] === undefined) throw new Error(`Missing CSS token --${name}`);
  return match[1].trim();
}

function luminance(hex: string): number {
  const value = hex.slice(1);
  const channels = [0, 2, 4].map((offset) => {
    const channel = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return (
    0.2126 * (channels[0] ?? 0) +
    0.7152 * (channels[1] ?? 0) +
    0.0722 * (channels[2] ?? 0)
  );
}

function contrast(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe("language and direction preferences", () => {
  test("Persian is RTL and English is LTR on the document root", () => {
    const root = {
      lang: "",
      dir: "",
      attrs: {} as Record<string, string>,
      setAttribute(name: string, value: string): void {
        this.attrs[name] = value;
      },
    };
    const meta = {
      attrs: {} as Record<string, string>,
      setAttribute(name: string, value: string): void {
        this.attrs[name] = value;
      },
    };
    const doc = {
      documentElement: root,
      querySelector(selector: string) {
        return selector === 'meta[name="theme-color"]' ? meta : null;
      },
    };

    applyPreferencesToDocument(doc, { locale: "fa", theme: "dark" });
    expect(root.lang).toBe("fa");
    expect(root.dir).toBe("rtl");
    expect(root.attrs["data-theme"]).toBe("dark");
    expect(meta.attrs.content).toBe("#0b1220");

    applyPreferencesToDocument(doc, { locale: "en", theme: "light" });
    expect(root.lang).toBe("en");
    expect(root.dir).toBe("ltr");
    expect(root.attrs["data-theme"]).toBe("light");
    expect(meta.attrs.content).toBe("#f4f7fb");
  });

  test("invalid preferences normalize to safe defaults", () => {
    expect(isLocale("fa")).toBe(true);
    expect(isLocale("en")).toBe(true);
    expect(isLocale("de")).toBe(false);
    expect(isTheme("dark")).toBe(true);
    expect(isTheme("light")).toBe(true);
    expect(isTheme("blue")).toBe(false);
    expect(normalizeLocale("xx")).toBe("fa");
    expect(normalizeTheme("blue")).toBe("dark");
  });

  test("header exposes keyboard-accessible localized language and theme selectors", () => {
    const fa = headerHtml({ apiStatus: "connected", locale: "fa", theme: "dark" });
    expect(fa).toContain('id="language-select"');
    expect(fa).toContain('id="theme-select"');
    expect(fa).toContain('for="language-select"');
    expect(fa).toContain('for="theme-select"');
    expect(fa).toContain('aria-label="زبان"');
    expect(fa).toContain('aria-label="پوسته"');
    expect(fa).toContain("حالت تاریک");
    expect(fa).toContain("حالت روشن");
    expect(fa).toContain('value="fa" selected');
    expect(fa).toContain('value="dark" selected');
    expect(fa).toContain('class="logo-bg"');
    expect(fa).toContain('class="logo-stroke"');
    expect(fa).not.toContain('fill="#');
    expect(fa).not.toContain('stroke="#');

    const en = headerHtml({ apiStatus: "checking", locale: "en", theme: "light" });
    expect(en).toContain('aria-label="Language"');
    expect(en).toContain('aria-label="Theme"');
    expect(en).toContain("Dark Mode");
    expect(en).toContain("Light Mode");
    expect(en).toContain('value="en" selected');
    expect(en).toContain('value="light" selected');
    expect(en).toContain("Checking...");
  });

  test("date formatting follows the active locale", () => {
    const iso = "2026-12-05T10:30:00.000Z";
    const en = formatDate(iso, "en");
    const fa = formatDate(iso, "fa");
    expect(en).toContain("2026");
    expect(en).toMatch(/December|5/);
    expect(fa).toMatch(/۱۴۰۵|1405/);
    expect(fa).not.toBe(en);
  });
});

describe("preference persistence and fallback", () => {
  test("saves and restores language and theme", () => {
    const { storage, data } = makeStorage();
    const saved = savePreferences({ locale: "en", theme: "light" }, storage);
    expect(saved).toEqual({ locale: "en", theme: "light" });
    expect(data[LOCALE_STORAGE_KEY]).toBe("en");
    expect(data[THEME_STORAGE_KEY]).toBe("light");
    expect(loadPreferences(storage)).toEqual({ locale: "en", theme: "light" });
  });

  test("missing or invalid stored values fall back safely", () => {
    expect(loadPreferences(makeStorage().storage)).toEqual(DEFAULT_PREFERENCES);

    const invalid = makeStorage({
      [LOCALE_STORAGE_KEY]: "de",
      [THEME_STORAGE_KEY]: "blue",
    });
    expect(loadPreferences(invalid.storage)).toEqual({ locale: "fa", theme: "dark" });

    const partial = makeStorage({
      [LOCALE_STORAGE_KEY]: "en",
      [THEME_STORAGE_KEY]: "sepia",
    });
    expect(loadPreferences(partial.storage)).toEqual({ locale: "en", theme: "dark" });
  });

  test("storage failures never break the dashboard", () => {
    const throwing: PreferenceStorage = {
      getItem(): string | null {
        throw new Error("blocked");
      },
      setItem(): void {
        throw new Error("quota");
      },
    };
    expect(loadPreferences(throwing)).toEqual(DEFAULT_PREFERENCES);
    expect(savePreferences({ locale: "en", theme: "light" }, throwing)).toEqual({
      locale: "en",
      theme: "light",
    });
    expect(loadPreferences(null)).toEqual(DEFAULT_PREFERENCES);
  });
});

describe("complete centralized translations", () => {
  test("Persian and English dictionaries have identical, non-empty keys", () => {
    const fa = flattenTranslations(faTranslations);
    const en = flattenTranslations(enTranslations);
    expect(fa.map((entry) => entry.key).sort()).toEqual(en.map((entry) => entry.key).sort());
    for (const entry of [...fa, ...en]) {
      expect(entry.value.trim().length).toBeGreaterThan(0);
    }
  });

  test("placeholder templates match between languages", () => {
    const faMap = new Map(flattenTranslations(faTranslations).map((entry) => [entry.key, entry.value]));
    for (const entry of flattenTranslations(enTranslations)) {
      const faValue = faMap.get(entry.key);
      expect(faValue).toBeDefined();
      expect(placeholders(entry.value)).toEqual(placeholders(faValue ?? ""));
    }
  });

  test("English dictionary contains no stray Persian text except the native language name", () => {
    const persian = /[\u0600-\u06FF]/;
    for (const entry of flattenTranslations(enTranslations)) {
      if (entry.key === "header.languageNames.fa") continue;
      expect(persian.test(entry.value)).toBe(false);
    }
    expect(enTranslations.header.languageNames.fa).toBe("فارسی");
    expect(faTranslations.score.overall).toBe("امتیاز کلی");
  });

  test("components, charts, and main entry have no hardcoded Persian strings or hex colors", () => {
    const persian = /[\u0600-\u06FF]/;
    const files: Array<[string, string]> = [
      ["Header.ts", readFileSync(new URL("../apps/web/src/components/Header.ts", import.meta.url), "utf8")],
      ["Search.ts", searchSource],
      ["ScoreSummary.ts", readFileSync(new URL("../apps/web/src/components/ScoreSummary.ts", import.meta.url), "utf8")],
      ["FactorCards.ts", readFileSync(new URL("../apps/web/src/components/FactorCards.ts", import.meta.url), "utf8")],
      ["Recommendations.ts", readFileSync(new URL("../apps/web/src/components/Recommendations.ts", import.meta.url), "utf8")],
      ["Limitations.ts", readFileSync(new URL("../apps/web/src/components/Limitations.ts", import.meta.url), "utf8")],
      ["ComparisonSection.ts", comparisonSource],
      ["HistorySection.ts", historySource],
      ["DependencySection.ts", dependencySource],
      ["RiskSection.ts", readFileSync(new URL("../apps/web/src/components/RiskSection.ts", import.meta.url), "utf8")],
      ["CodeQualitySection.ts", readFileSync(new URL("../apps/web/src/components/CodeQualitySection.ts", import.meta.url), "utf8")],
      ["TrendsSection.ts", readFileSync(new URL("../apps/web/src/components/TrendsSection.ts", import.meta.url), "utf8")],
      ["Dashboard.ts", dashboardSource],
      ["charts/index.ts", readFileSync(new URL("../apps/web/src/charts/index.ts", import.meta.url), "utf8")],
      ["utils/comparison.ts", readFileSync(new URL("../apps/web/src/utils/comparison.ts", import.meta.url), "utf8")],
      ["main.ts", mainSource],
    ];
    for (const [name, source] of files) {
      expect(persian.test(source), `${name} has hardcoded Persian`).toBe(false);
    }
    for (const [name, source] of files.filter(([name]) => name !== "main.ts")) {
      expect(source, `${name} has hardcoded hex colors`).not.toMatch(/#[0-9a-fA-F]{3,8}/);
      expect(source, `${name} has hardcoded rgb colors`).not.toMatch(/rgba?\(/);
    }
  });

  test("comparison validation errors localize while preserving the English default", () => {
    expect(validateComparisonInputs(["acme/a"]).error).toBe(
      "Provide between 2 and 5 repositories.",
    );
    expect(validateComparisonInputs(["acme/a"], "fa").error).toBe("بین 2 تا 5 مخزن وارد کنید");
    expect(validateComparisonInputs(["acme/a", "acme/a"], "fa").error).toContain("مخزن تکراری");
    expect(validateComparisonInputs(["acme/a", "acme/a"], "en").error).toBe(
      "Duplicate repository: acme/a.",
    );
    expect(validateComparisonInputs(["acme/a", "bad input"], "en").error).toBe(
      "Invalid repository. Use owner/repository or a GitHub URL.",
    );
    expect(validateComparisonInputs(["", "acme/a"], "fa").error).toBe(
      "در هر فیلد یک مخزن وارد کنید",
    );
    expect(formatTranslation("Coverage: {value}%", { value: 80 })).toBe("Coverage: 80%");
  });

  test("score labels and tone/priority color variables are localized and theme-aware", () => {
    expect(formatScoreLabel("good", getTranslations("en"))).toBe("Good");
    expect(formatScoreLabel("good", getTranslations("fa"))).toBe("خوب");
    expect(formatScoreLabel("needs-improvement", getTranslations("en"))).toBe("Needs Improvement");
    expect(formatScoreLabel("insufficient", getTranslations("fa"))).toBe("شواهد ناکافی");
    expect(formatScoreLabel(null, getTranslations("en"))).toBe("—");
    expect(formatScoreLabel("needs-review", getTranslations("en"))).toBe("needs review");

    expect(getToneColorVar("positive")).toBe("var(--accent)");
    expect(getToneColorVar("neutral")).toBe("var(--warning)");
    expect(getToneColorVar("caution")).toBe("var(--caution)");
    expect(getToneColorVar("insufficient")).toBe("var(--text-dim)");
    expect(getPriorityColorVar("critical")).toBe("var(--danger)");
    expect(getPriorityColorVar("high")).toBe("var(--caution)");
    expect(getPriorityColorVar("unknown")).toBe("var(--text-dim)");
  });
});

describe("theme tokens and complete theme application", () => {
  const rootMatch = styles.match(/:root\s*\{[^}]*\}/s);
  const lightMatch = styles.match(
    /:root\[data-theme="light"\],\s*\[data-theme="light"\]\s*\{[^}]*\}/s,
  );
  if (rootMatch === null || lightMatch === null) throw new Error("Missing theme blocks");
  const darkBlock = rootMatch[0];
  const lightBlock = lightMatch[0];

  test("dark defaults are preserved and light tokens override every semantic surface", () => {
    expect(token(darkBlock, "bg")).toBe("#0b1220");
    expect(token(darkBlock, "surface")).toBe("#121c30");
    expect(token(darkBlock, "surface-elevated")).toBe("#162238");
    expect(token(darkBlock, "text")).toBe("#e7eefc");
    expect(token(darkBlock, "text-dim")).toBe("#86a3cc");
    expect(token(darkBlock, "accent")).toBe("#4dd4ac");
    expect(token(darkBlock, "warning")).toBe("#ffcc00");
    expect(token(darkBlock, "danger")).toBe("#ff4444");
    expect(token(darkBlock, "info")).toBe("#88aaff");

    const names = [
      "bg", "surface", "surface-elevated", "border", "border-strong", "text",
      "text-muted", "text-dim", "accent", "accent-strong", "accent-dim", "warning",
      "danger", "danger-strong", "info", "caution", "status-neutral", "on-accent",
      "bg-glow-1", "bg-glow-2", "selection-bg", "focus-ring", "accent-soft",
      "accent-soft-strong", "accent-border", "warning-soft", "warning-soft-strong",
      "warning-border", "danger-soft", "danger-surface", "danger-border", "caution-soft",
      "caution-border", "info-soft", "info-soft-strong", "neutral-soft", "track",
      "chart-grid", "chart-axis", "chart-line", "chart-dot-stroke", "chart-gauge-track",
      "logo-bg", "logo-stroke", "shadow", "shadow-sm",
    ];
    for (const name of names) {
      expect(token(darkBlock, name).length).toBeGreaterThan(0);
      expect(token(lightBlock, name).length).toBeGreaterThan(0);
    }
    expect(token(lightBlock, "bg")).not.toBe(token(darkBlock, "bg"));
    expect(token(lightBlock, "surface")).not.toBe(token(darkBlock, "surface"));
    expect(token(lightBlock, "on-accent")).not.toBe(token(darkBlock, "on-accent"));
  });

  test("light theme text and badge tokens meet WCAG AA contrast", () => {
    const lightToken = (name: string): string => {
      const value = token(lightBlock, name);
      if (!value.startsWith("#")) throw new Error(`Expected hex token --${name}, got ${value}`);
      return value;
    };
    for (const fg of ["text", "text-muted", "text-dim"]) {
      for (const bg of ["bg", "surface", "surface-elevated"]) {
        expect(contrast(lightToken(fg), lightToken(bg))).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const bg of ["accent", "warning", "danger", "info", "caution", "status-neutral"]) {
      expect(contrast(lightToken("on-accent"), lightToken(bg))).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(lightToken("accent"), lightToken("surface"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(lightToken("warning"), lightToken("surface"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(lightToken("danger-strong"), lightToken("surface"))).toBeGreaterThanOrEqual(4.5);
  });

  test("no hardcoded colors remain outside the token blocks", () => {
    const lightEnd = (lightMatch.index ?? 0) + lightMatch[0].length;
    const rest = styles.slice(lightEnd);
    expect(rest).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(rest).not.toMatch(/rgba?\(/);
  });

  test("charts and sections use theme tokens and CSS classes", () => {
    for (const selector of [
      ".chart-grid-line", ".chart-axis-label", ".chart-line", ".history-dot",
      ".gauge-track", ".gauge-progress", ".gauge-score", ".gauge-label", ".gauge-metric",
      ".history-dot.tone-positive", ".gauge-progress.tone-caution", ".gauge-score.tone-neutral",
      ".logo-bg", ".logo-stroke", ".header-controls", ".preference-control",
      ".preference-select",
    ]) {
      expect(styles).toContain(selector);
    }
    const riskLevelRule = styles.match(/\.risk-level\s*\{([^}]*)\}/s)?.[1] ?? "";
    expect(riskLevelRule).toContain("background: var(--risk-color");
    expect(riskLevelRule).toContain("color: var(--on-accent)");
    expect(styles).toMatch(/\.observation-status\s*\{[^}]*color:\s*var\(--on-accent\)/s);
    expect(styles).toMatch(/\.recommendation-priority\s*\{[^}]*color:\s*var\(--on-accent\)/s);
    expect(styles).toMatch(/\.trend-direction-badge\s*\{[^}]*color:\s*var\(--on-accent\)/s);
    expect(styles).toMatch(/\.trend-factor-badge\s*\{[^}]*color:\s*var\(--on-accent\)/s);
    expect(styles).toMatch(/\.comparison-rank\s*\{[^}]*color:\s*var\(--on-accent\)/s);
    expect(styles).toMatch(/\.chart-line\s*\{[^}]*stroke:\s*var\(--chart-line\)/s);
    expect(styles).toMatch(/\.gauge-track\s*\{[^}]*stroke:\s*var\(--chart-gauge-track\)/s);
    expect(styles).toMatch(/\.logo-bg\s*\{[^}]*fill:\s*var\(--logo-bg\)/s);
    expect(styles).toMatch(/\.logo-stroke\s*\{[^}]*stroke:\s*var\(--logo-stroke\)/s);

    const history = createHistoryLineChart(
      [
        { capturedAt: "2026-12-01T00:00:00.000Z", score: 60, label: "good" },
        { capturedAt: "2026-12-02T00:00:00.000Z", score: 75, label: "good" },
      ],
      600,
      "en",
    );
    expect(history).toContain('class="chart-grid-line"');
    expect(history).toContain('class="chart-line"');
    expect(history).toContain('class="history-dot tone-positive"');
    expect(history).toContain('aria-label="Score history chart"');
    expect(history).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(history).not.toMatch(/rgba?\(/);

    const gauge = createOverallScoreGauge(82, "good", 91, 88, 200, "en");
    expect(gauge).toContain('class="gauge-track"');
    expect(gauge).toContain("gauge-progress tone-positive");
    expect(gauge).toContain("gauge-score tone-positive");
    expect(gauge).toContain("Good");
    expect(gauge).toContain("Coverage: 91%");
    expect(gauge).toContain("Confidence: 88%");
    expect(gauge).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    const gaugeFa = createOverallScoreGauge(82, "good", 91, 88, 200, "fa");
    expect(gaugeFa).toContain("خوب");
    expect(gaugeFa).toContain("پوشش: 91%");

    const factorChart = createFactorBarChart(
      [{ id: "maintenance", name: "Maintenance", score: 60, weight: 0.2, available: true, confidence: 80 }],
      320,
      "en",
    );
    expect(factorChart).toContain("var(--warning)");
    expect(factorChart).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    const coverageBars = createCoverageConfidenceBars(80, 55, 300, "en");
    expect(coverageBars).toContain("var(--accent)");
    expect(coverageBars).not.toMatch(/#[0-9a-fA-F]{3,8}/);

    const report = makeReport("acme/demo");
    const summaryHtml = renderWithStubDocument(() => ScoreSummary({ report, locale: "en" }));
    expect(summaryHtml).toContain('class="coverage-bars"');
    expect(summaryHtml).toContain('class="score-gauge-container"');
    expect(summaryHtml).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    const factorHtml = renderWithStubDocument(() => FactorCards({ factors: report.factors, locale: "en" }));
    expect(factorHtml).toContain('class="factor-grid"');
    expect(factorHtml).not.toMatch(/#[0-9a-fA-F]{3,8}/);

    const riskHtml = riskSectionHtml(report.risks, "en");
    const codeHtml = codeQualitySectionHtml(report.codeQuality, "en");
    const recHtml = recommendationsHtml(report.recommendations, "en");
    for (const html of [riskHtml, codeHtml, recHtml]) {
      expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}/);
      expect(html).not.toMatch(/rgba?\(/);
    }
    expect(riskHtml).toContain("var(--");
    expect(codeHtml).toContain("var(--");
    expect(recHtml).toContain("var(--");
    expect(trendsSectionHtml(null, "en")).toContain("Historical Trends");
  });
});

describe("dashboard state preservation and mobile layout guards", () => {
  test("locale/theme changes update components in place instead of recreating the dashboard", () => {
    expect(dashboardSource).toContain("const header: HeaderElement = Header(");
    expect(dashboardSource).toContain("header.update({");
    expect(dashboardSource).toContain("search.update({ locale: currentLocale })");
    expect(dashboardSource).toContain("comparison.setLocale(currentLocale)");
    expect(dashboardSource).toContain("history.setLocale(currentLocale)");
    expect(dashboardSource).toContain("dependencies.setLocale(currentLocale)");
    expect(dependencySource).toContain("section.setLocale =");
    expect(dependencySource).toContain("lastResult");
    expect(dashboardSource).toContain("currentState");
    expect(dashboardSource).toContain("onPreferencesChange?.({ locale: currentLocale, theme: currentTheme })");
    expect(dashboardSource).not.toContain("headerHost.replaceChildren");
    expect(dashboardSource).toContain("ScoreSummary({ report: currentState.report");
    expect(dashboardSource).toContain("FactorCards({ factors: currentState.report.factors");
    expect(dashboardSource).toContain("RiskSection({ risks: currentState.report.risks");
    expect(dashboardSource).toContain("CodeQualitySection({ codeQuality: currentState.report.codeQuality");
    expect(dashboardSource).toContain("Recommendations({ recommendations: currentState.report.recommendations");
    expect(dashboardSource).toContain("Limitations({ report: currentState.report");
    expect(dashboardSource).toContain("TrendsSection({ trends: currentState.trends");

    expect(searchSource.match(/input\.value\s*=/g)?.length ?? 0).toBe(1);
    expect(comparisonSource).toContain("section.setLocale =");
    expect(comparisonSource).toContain("lastComparison");
    expect(historySource).toContain("section.setLocale =");
    expect(historySource).toContain("lastResponse");

    expect(mainSource.indexOf("loadPreferences()")).toBeLessThan(
      mainSource.indexOf("Dashboard({"),
    );
    expect(mainSource).toContain("applyPreferencesToDocument(document, initialPreferences)");
    expect(mainSource).toContain("savePreferences(next)");
    expect(mainSource).toContain("updateDocumentMeta(saved.locale)");
    expect(indexHtml).toContain('data-theme="dark"');
  });

  test("Phase 5.6.1.12 mobile readability and bidi guards remain intact", () => {
    expect(styles).toMatch(
      /\.factor-bar-row,\s*\.coverage-bar-row\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(7rem, 10\.5rem\) minmax\(0, 1fr\) auto;/s,
    );
    expect(styles).toContain('"label label"');
    expect(styles).toContain('"track value"');
    expect(styles).toContain("grid-area: track;");
    expect(styles).toContain("grid-area: value;");
    expect(styles).not.toContain("text-overflow: ellipsis");
    expect(styles).toMatch(/\[dir="auto"\],\s*\.bidi-isolate\s*\{[^}]*unicode-bidi:\s*isolate;/s);
    expect(styles).toContain("overflow-wrap: anywhere;");
    expect(styles).toContain("word-break: break-word;");
    expect(styles).toContain("minmax(min(100%, 280px), 1fr)");
    expect(styles).not.toContain("minmax(280px, 1fr)");
    expect(styles).not.toContain("minmax(300px, 1fr)");
    expect(styles).toMatch(/\.comparison-factor-table-wrapper\s*\{[^}]*overflow-x:\s*auto;/s);
    expect(styles).toMatch(/\.preference-select\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s);
    expect(styles).toMatch(/\.header-controls\s*\{[^}]*flex-wrap:\s*wrap;[^}]*min-width:\s*0;/s);
    expect(styles).toMatch(/@media\s*\(max-width:\s*640px\)\s*\{[\s\S]*?\.header-controls\s*\{[^}]*width:\s*100%;/s);
    expect(styles).toContain("@media (max-width: 360px)");
  });
});
