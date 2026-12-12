import { describe, expect, test } from "bun:test";
import {
  formatScoreDelta,
  normalizeRepositoryIdentifier,
  validateComparisonInputs,
} from "../apps/web/src/utils/comparison";

describe("dashboard comparison input validation", () => {
  test("accepts owner/name and URL forms and normalizes them", () => {
    const result = validateComparisonInputs([
      "acme/demo",
      "https://github.com/other/project/",
    ]);

    expect(result.valid).toBe(true);
    expect(result.repositories).toEqual(["acme/demo", "other/project"]);
    expect(result.error).toBeNull();
    expect(result.errorIndex).toBeNull();
  });

  test("rejects fewer than two or more than five inputs", () => {
    const tooFew = validateComparisonInputs(["acme/demo"]);
    expect(tooFew.valid).toBe(false);
    expect(tooFew.error).toContain("between 2 and 5");

    const tooMany = validateComparisonInputs([
      "a/1",
      "a/2",
      "a/3",
      "a/4",
      "a/5",
      "a/6",
    ]);
    expect(tooMany.valid).toBe(false);
    expect(tooMany.error).toContain("between 2 and 5");
  });

  test("rejects blank fields and reports their index", () => {
    const result = validateComparisonInputs(["acme/demo", "   "]);
    expect(result.valid).toBe(false);
    expect(result.error).toContain("every field");
    expect(result.errorIndex).toBe(1);
  });

  test("rejects malformed identifiers and reports their index", () => {
    const result = validateComparisonInputs(["acme/demo", "not a repo"]);
    expect(result.valid).toBe(false);
    expect(result.error).toContain("Invalid repository");
    expect(result.errorIndex).toBe(1);
  });

  test("rejects duplicates case-insensitively", () => {
    const result = validateComparisonInputs(["Acme/Demo", "acme/demo"]);
    expect(result.valid).toBe(false);
    expect(result.error).toContain("Duplicate repository");
    expect(result.errorIndex).toBe(1);
  });

  test("normalizeRepositoryIdentifier handles URLs and invalid input", () => {
    expect(normalizeRepositoryIdentifier("https://github.com/a/b")).toBe("a/b");
    expect(normalizeRepositoryIdentifier("a/b.git")).toBe("a/b");
    expect(normalizeRepositoryIdentifier("")).toBeNull();
    expect(normalizeRepositoryIdentifier("just-a-name")).toBeNull();
  });

  test("formats signed deltas without inventing precision", () => {
    expect(formatScoreDelta(5)).toBe("+5");
    expect(formatScoreDelta(-2.5)).toBe("-2.50");
    expect(formatScoreDelta(0)).toBe("0");
    expect(formatScoreDelta(1.234)).toBe("+1.23");
  });
});
