import { describe, expect, test } from "bun:test";
import { CORE_PACKAGE_NAME, describeCore } from "@repopulse/core";
import {
  GITHUB_INTEGRATION_STATUS,
  GITHUB_PACKAGE_NAME,
} from "@repopulse/github";
import { SCORING_PACKAGE_NAME, SCORING_STATUS } from "@repopulse/scoring";

describe("workspace packages", () => {
  test("core package exposes deterministic metrics", () => {
    expect(CORE_PACKAGE_NAME).toBe("@repopulse/core");
    expect(describeCore()).toContain("deterministic repository metrics");
  });

  test("github package reports an implemented integration", () => {
    expect(GITHUB_PACKAGE_NAME).toBe("@repopulse/github");
    expect(GITHUB_INTEGRATION_STATUS).toBe("implemented");
  });

  test("scoring package reports an implemented status", () => {
    expect(SCORING_PACKAGE_NAME).toBe("@repopulse/scoring");
    expect(SCORING_STATUS).toBe("implemented");
  });
});
