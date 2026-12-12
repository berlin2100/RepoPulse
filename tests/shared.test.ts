import { describe, expect, test } from "bun:test";
import {
  CURRENT_PHASE,
  parseBoundedInt,
  parsePort,
  PROJECT_DESCRIPTION,
  PROJECT_NAME,
  PROJECT_VERSION,
  redactSecrets,
  SNAPSHOT_SCHEMA_VERSION,
} from "@repopulse/shared";

describe("shared identity", () => {
  test("exposes the project identity", () => {
    expect(PROJECT_NAME).toBe("RepoPulse");
    expect(PROJECT_VERSION).toBe("0.5.0");
    expect(PROJECT_DESCRIPTION).toContain("GitHub");
    expect(CURRENT_PHASE).toBe(4);
    expect(SNAPSHOT_SCHEMA_VERSION).toBe("1.0");
  });
});

describe("parsePort", () => {
  test("parses a valid port", () => {
    expect(parsePort("8080", 3000)).toBe(8080);
  });

  test("falls back for missing or empty input", () => {
    expect(parsePort(undefined, 3000)).toBe(3000);
    expect(parsePort("   ", 3000)).toBe(3000);
  });

  test("falls back for out-of-range or non-integer input", () => {
    expect(parsePort("0", 3000)).toBe(3000);
    expect(parsePort("65536", 3000)).toBe(3000);
    expect(parsePort("1.5", 3000)).toBe(3000);
    expect(parsePort("abc", 3000)).toBe(3000);
  });

  test("accepts the boundary ports", () => {
    expect(parsePort("1", 3000)).toBe(1);
    expect(parsePort("65535", 3000)).toBe(65535);
  });
});

describe("parseBoundedInt", () => {
  test("parses values inside the inclusive range", () => {
    expect(parseBoundedInt("10", 5, 1, 20)).toBe(10);
    expect(parseBoundedInt("1", 5, 1, 20)).toBe(1);
    expect(parseBoundedInt("20", 5, 1, 20)).toBe(20);
    expect(parseBoundedInt("0", 5, 0, 20)).toBe(0);
  });

  test("falls back outside the range or for malformed input", () => {
    expect(parseBoundedInt("0", 5, 1, 20)).toBe(5);
    expect(parseBoundedInt("21", 5, 1, 20)).toBe(5);
    expect(parseBoundedInt("1.5", 5, 1, 20)).toBe(5);
    expect(parseBoundedInt("abc", 5, 1, 20)).toBe(5);
    expect(parseBoundedInt(undefined, 5, 1, 20)).toBe(5);
    expect(parseBoundedInt("   ", 5, 1, 20)).toBe(5);
  });
});

describe("redactSecrets", () => {
  test("removes every literal occurrence of each secret", () => {
    const text = "token=abc123 and again abc123";
    expect(redactSecrets(text, ["abc123"])).toBe(
      "token=[REDACTED] and again [REDACTED]",
    );
  });

  test("handles multiple secrets and ignores empty values", () => {
    const text = "a-secret b-secret";
    expect(redactSecrets(text, ["a-secret", null, undefined, "", "  ", "b-secret"])).toBe(
      "[REDACTED] [REDACTED]",
    );
  });

  test("treats secrets literally, not as regular expressions", () => {
    expect(redactSecrets("a.b aXb", ["a.b"])).toBe("[REDACTED] aXb");
  });

  test("returns the original text when nothing matches", () => {
    expect(redactSecrets("safe text", ["missing"])).toBe("safe text");
  });
});
