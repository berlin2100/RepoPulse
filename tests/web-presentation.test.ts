import { describe, expect, test } from "bun:test";
import { getFactorTone, getScoreTone } from "../apps/web/src/utils/helpers";
import { faTranslations, enTranslations } from "../apps/web/src/i18n/translations";

describe("score presentation tones", () => {
  test("maps the server scoreLabel without re-deriving thresholds", () => {
    expect(getScoreTone("excellent")).toBe("positive");
    expect(getScoreTone("good")).toBe("positive");
    expect(getScoreTone("fair")).toBe("neutral");
    expect(getScoreTone("needs-improvement")).toBe("caution");
    expect(getScoreTone("at-risk")).toBe("caution");
    expect(getScoreTone("insufficient")).toBe("insufficient");
  });

  test("factor tones are visual-only and respect availability", () => {
    expect(getFactorTone(80, true)).toBe("positive");
    expect(getFactorTone(60, true)).toBe("neutral");
    expect(getFactorTone(20, true)).toBe("caution");
    expect(getFactorTone(100, false)).toBe("insufficient");
  });
});

describe("error translations", () => {
  test("Persian translations cover network, timeout and invalid responses", () => {
    expect(faTranslations.states.error.network).toContain("شبکه");
    expect(faTranslations.states.error.timeout).toContain("زمان");
    expect(faTranslations.states.error.invalidResponse).toContain("نامعتبر");
    expect(faTranslations.states.error.unknown).not.toBe("");
  });

  test("English translations cover the same states", () => {
    expect(enTranslations.states.error.network).toContain("Network");
    expect(enTranslations.states.error.timeout).toContain("timed out");
    expect(enTranslations.states.error.invalidResponse).toContain("invalid");
  });
});
