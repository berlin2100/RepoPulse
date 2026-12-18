import { describe, expect, test } from "bun:test";
import { extractCodeQualityObservations, extractRepositoryMetrics } from "@repopulse/core";
import { buildSnapshot } from "./helpers/github";
import { entries, PERFECT_TREE } from "./helpers/scoring";

describe("extractCodeQualityObservations", () => {
  test("normal snapshot produces deterministic code quality observations", () => {
    const snapshot = buildSnapshot();
    const metrics = extractRepositoryMetrics(snapshot);
    const a = extractCodeQualityObservations(snapshot, metrics);
    const b = extractCodeQualityObservations(snapshot, metrics);
    expect(a).toEqual(b);
    expect(a.version).toBe("1.0");
    expect(a.languageSummary).toBeDefined();
    expect(Array.isArray(a.structure)).toBe(true);
    expect(Array.isArray(a.tooling)).toBe(true);
    expect(Array.isArray(a.maintainabilitySignals)).toBe(true);
    expect(Array.isArray(a.limitations)).toBe(true);
  });

  test("missing language information is reported clearly", () => {
    const snapshot = buildSnapshot({
      languages: { languages: [], totalBytes: 0, mainLanguage: null },
    });
    const metrics = extractRepositoryMetrics(snapshot);
    const cq = extractCodeQualityObservations(snapshot, metrics);
    expect(cq.languageSummary.available).toBe(false);
    expect(cq.languageSummary.mainLanguage).toBeNull();
    expect(cq.limitations.some((l) => /Language composition/i.test(l))).toBe(true);
  });

  test("missing/unavailable tree yields unavailable structure observations", () => {
    const snapshot = buildSnapshot({
      fileTree: { entries: [], truncated: false, count: 0 },
      collectionWarnings: [{ code: "tree_unavailable", message: "Tree unavailable" }],
    });
    const metrics = extractRepositoryMetrics(snapshot);
    const cq = extractCodeQualityObservations(snapshot, metrics);
    expect(cq.structure.some((o) => o.id === "structure.tree" && o.status === "unavailable")).toBe(true);
    expect(cq.limitations.some((l) => /File tree was unavailable/i.test(l))).toBe(true);
  });

  test("empty tree is handled", () => {
    const snapshot = buildSnapshot({
      fileTree: { entries: [], truncated: false, count: 0 },
    });
    const metrics = extractRepositoryMetrics(snapshot);
    const cq = extractCodeQualityObservations(snapshot, metrics);
    expect(cq).toBeDefined();
    expect(cq.structure.length).toBeGreaterThan(0);
  });

  test("truncated tree is reflected in observations and limitations", () => {
    const snapshot = buildSnapshot({
      fileTree: { entries: entries([...PERFECT_TREE]), truncated: true, count: PERFECT_TREE.length },
      collectionWarnings: [{ code: "tree_truncated", message: "truncated" }],
    });
    const metrics = extractRepositoryMetrics(snapshot);
    const cq = extractCodeQualityObservations(snapshot, metrics);
    expect(cq.structure.some((o) => o.id === "structure.tree.truncated" && o.value === true)).toBe(true);
    expect(cq.limitations.some((l) => /truncated/i.test(l.toLowerCase()))).toBe(true);
  });
});
