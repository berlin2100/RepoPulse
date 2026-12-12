import { describe, expect, test } from "bun:test";
import { validateRepositoryInput, formatNumber, formatDate, getPriorityColor } from "../../utils/helpers";
import { faTranslations, enTranslations } from "../../i18n/translations";

describe("utils/helpers", () => {
  describe("validateRepositoryInput", () => {
    test("accepts owner/repository format", () => {
      const result = validateRepositoryInput("octocat/Hello-World");
      expect(result.valid).toBe(true);
      expect(result.owner).toBe("octocat");
      expect(result.name).toBe("Hello-World");
    });

    test("accepts GitHub URL format", () => {
      const result = validateRepositoryInput("https://github.com/octocat/Hello-World");
      expect(result.valid).toBe(true);
      expect(result.owner).toBe("octocat");
      expect(result.name).toBe("Hello-World");
    });

    test("accepts GitHub URL with trailing slash", () => {
      const result = validateRepositoryInput("https://github.com/octocat/Hello-World/");
      expect(result.valid).toBe(true);
    });

    test("rejects invalid format", () => {
      expect(validateRepositoryInput("invalid").valid).toBe(false);
      expect(validateRepositoryInput("").valid).toBe(false);
      expect(validateRepositoryInput("owner/").valid).toBe(false);
    });
  });

  describe("formatNumber", () => {
    test("formats integers without decimals", () => {
      expect(formatNumber(42)).toBe("42");
      expect(formatNumber(100)).toBe("100");
    });

    test("formats decimals with two places", () => {
      expect(formatNumber(42.5)).toBe("42.50");
      expect(formatNumber(33.333)).toBe("33.33");
    });
  });

  describe("formatDate", () => {
    test("formats ISO date to Persian locale", () => {
      const result = formatDate("2026-12-09T12:30:00.000Z");
      // Persian numerals: ۱۴۰۵ or western 1405
      expect(result).toMatch(/1405|۱۴۰۵/);
      expect(result).toMatch(/12|۱۲/); // hour
      expect(result).toMatch(/30|۳۰/); // minute
    });
  });

  describe("getPriorityColor", () => {
    test("returns correct colors for each priority", () => {
      expect(getPriorityColor("critical")).toBe("#ff4444");
      expect(getPriorityColor("high")).toBe("#ff8800");
      expect(getPriorityColor("medium")).toBe("#ffcc00");
      expect(getPriorityColor("low")).toBe("#4dd4ac");
      expect(getPriorityColor("informational")).toBe("#88aaff");
      expect(getPriorityColor("unknown")).toBe("#9fb0cc");
    });
  });
});

describe("i18n/translations", () => {
  test("faTranslations has all required keys", () => {
    expect(faTranslations.app.title).toBe("RepoPulse");
    expect(faTranslations.search.placeholder).toContain("owner");
    expect(faTranslations.score.overall).toBe("امتیاز کلی");
    expect(faTranslations.factors.developmentActivity).toBe("فعالیت توسعه");
    expect(faTranslations.recommendations.priority.critical).toContain("بحرانی");
    expect(faTranslations.limitations.disclaimer).toContain("شاخص");
  });

  test("enTranslations has all required keys", () => {
    expect(enTranslations.app.title).toBe("RepoPulse");
    expect(enTranslations.search.placeholder).toContain("owner");
    expect(enTranslations.score.overall).toBe("Overall Score");
    expect(enTranslations.factors.developmentActivity).toBe("Development Activity");
    expect(enTranslations.recommendations.priority.critical).toBe("Critical");
    expect(enTranslations.limitations.disclaimer).toContain("evidence-based");
  });
});
