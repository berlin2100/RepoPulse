import { describe, expect, test } from "bun:test";
import { computeRepositoryTrends } from "@repopulse/history";
import type { RepositoryHistoryRecordDTO } from "@repopulse/shared";

function makeRecord(overrides: Partial<RepositoryHistoryRecordDTO> & { capturedAt: string }): RepositoryHistoryRecordDTO {
  return {
    recordSchemaVersion: "1.0",
    id: overrides.id ?? `id-${overrides.capturedAt}`,
    repository: overrides.repository ?? { id: 1, name: "demo", fullName: "acme/demo", htmlUrl: "https://github.com/acme/demo" },
    capturedAt: overrides.capturedAt,
    overallScore: "overallScore" in overrides ? (overrides.overallScore ?? null) : 80,
    scoreLabel: overrides.scoreLabel ?? "good",
    coverage: overrides.coverage ?? 100,
    confidence: overrides.confidence ?? 80,
    factors: overrides.factors ?? [
      { id: "developmentActivity", score: 70, weight: 0.25, available: true, confidence: 80 },
      { id: "maintenance", score: 80, weight: 0.2, available: true, confidence: 80 },
      { id: "documentation", score: 75, weight: 0.2, available: true, confidence: 80 },
      { id: "testingAndCi", score: 85, weight: 0.2, available: true, confidence: 80 },
      { id: "developerCommunity", score: 60, weight: 0.15, available: true, confidence: 80 },
    ],
    scoringModelVersion: overrides.scoringModelVersion ?? "1.0.0",
    reportSchemaVersion: overrides.reportSchemaVersion ?? "1.0",
  };
}

describe("computeRepositoryTrends", () => {
  test("insufficient when no records", () => {
    const t = computeRepositoryTrends("acme/demo", "https://github.com/acme/demo", [], "2026-12-12T00:00:00.000Z");
    expect(t.overall.direction).toBe("insufficient_data");
    expect(t.overall.dataSufficiency.sufficient).toBe(false);
    expect(t.risks.status).toBe("unavailable_from_stored_history");
    expect(t.codeQuality.status).toBe("unavailable_from_stored_history");
    expect(t.risks.reason.length).toBeGreaterThan(0);
    expect(t.codeQuality.reason.length).toBeGreaterThan(0);
  });

  test("insufficient when only one record", () => {
    const t = computeRepositoryTrends("acme/demo", null, [makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z" })], "2026-12-12T00:00:00.000Z");
    expect(t.overall.direction).toBe("insufficient_data");
    expect(t.factors.length).toBe(0);
  });

  test("improving overall score with two records", () => {
    const records = [
      makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 60 }),
      makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 75 }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.direction).toBe("improving");
    expect(t.overall.absoluteChange).toBe(15);
    expect(t.overall.previousScore).toBe(60);
    expect(t.overall.latestScore).toBe(75);
  });

  test("declining overall score with two records", () => {
    const records = [
      makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 80 }),
      makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 70 }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.direction).toBe("declining");
    expect(t.overall.absoluteChange).toBe(-10);
  });

  test("stable overall score", () => {
    const records = [
      makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 80 }),
      makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 80 }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.direction).toBe("stable");
    expect(t.overall.absoluteChange).toBe(0);
  });

  test("threshold boundary: change exactly 0.01 is stable by current rule", () => {
    const records = [
      makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 80 }),
      makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 80.01 }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.direction).toBe("stable");
  });

  test("threshold boundary: change just above 0.01 is improving", () => {
    const records = [
      makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 80 }),
      makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 80.02 }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.direction).toBe("improving");
  });

  test("zero baseline to zero gives percentChange 0 and stable", () => {
    const records = [
      makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 0 }),
      makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 0 }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.direction).toBe("stable");
    expect(t.overall.percentChange).toBe(0);
  });

  test("zero baseline to non-zero gives percentChange null", () => {
    const records = [
      makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 0 }),
      makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 10 }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.percentChange).toBeNull();
  });

  test("model version change adds warnings and flags", () => {
    const records = [
      makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 60, scoringModelVersion: "1.0.0" }),
      makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 70, scoringModelVersion: "1.1.0" }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.modelVersionChanged).toBe(true);
    expect(t.warnings.some((w) => /model versions differ/i.test(w))).toBe(true);
  });

  test("handles out-of-order input by sorting", () => {
    const records = [
      makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 75 }),
      makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 60 }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.direction).toBe("improving");
    expect(t.overall.previousScore).toBe(60);
    expect(t.overall.latestScore).toBe(75);
  });

  test("insufficient when overall score is null in compared records", () => {
    const records = [
      makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: null, scoreLabel: "insufficient" }),
      makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: null, scoreLabel: "insufficient" }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.direction).toBe("insufficient_data");
  });

  test("factor trends computed when available", () => {
    const records = [
      makeRecord({
        capturedAt: "2026-12-01T00:00:00.000Z",
        factors: [{ id: "maintenance", score: 50, weight: 0.2, available: true, confidence: 80 }],
      }),
      makeRecord({
        capturedAt: "2026-12-02T00:00:00.000Z",
        factors: [{ id: "maintenance", score: 70, weight: 0.2, available: true, confidence: 80 }],
      }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    const ft = t.factors.find((f) => f.id === "maintenance");
    expect(ft).toBeDefined();
    expect(ft!.direction).toBe("improving");
    expect(ft!.absoluteChange).toBe(20);
  });

  test("factor trend insufficient when unavailable", () => {
    const records = [
      makeRecord({
        capturedAt: "2026-12-01T00:00:00.000Z",
        factors: [{ id: "maintenance", score: 0, weight: 0.2, available: false, confidence: 0 }],
      }),
      makeRecord({
        capturedAt: "2026-12-02T00:00:00.000Z",
        factors: [{ id: "maintenance", score: 70, weight: 0.2, available: true, confidence: 80 }],
      }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    const ft = t.factors.find((f) => f.id === "maintenance");
    expect(ft).toBeDefined();
    expect(ft!.direction).toBe("insufficient_data");
  });

  test("factor missing from one record yields insufficient_data", () => {
    const records = [
      makeRecord({
        capturedAt: "2026-12-01T00:00:00.000Z",
        factors: [{ id: "maintenance", score: 50, weight: 0.2, available: true, confidence: 80 }],
      }),
      makeRecord({
        capturedAt: "2026-12-02T00:00:00.000Z",
        factors: [{ id: "documentation", score: 70, weight: 0.2, available: true, confidence: 80 }],
      }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    const m = t.factors.find((f) => f.id === "maintenance");
    const d = t.factors.find((f) => f.id === "documentation");
    expect(m?.direction).toBe("insufficient_data");
    expect(d?.direction).toBe("insufficient_data");
  });

  test("deterministic output for same input", () => {
    const records = [
      makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 60 }),
      makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 75 }),
    ];
    const a = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    const b = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(a).toEqual(b);
  });

  test("duplicate timestamps are tie-broken deterministically by id", () => {
    const records = [
      makeRecord({ id: "b", capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 70 }),
      makeRecord({ id: "a", capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 60 }),
      makeRecord({ id: "c", capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 80 }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.previousScore).toBe(70);
    expect(t.overall.latestScore).toBe(80);
    expect(t.overall.direction).toBe("improving");
  });

  test("reversed input order yields same deterministic result", () => {
    const r1 = makeRecord({ id: "r1", capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 60 });
    const r2 = makeRecord({ id: "r2", capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 75 });
    const a = computeRepositoryTrends("acme/demo", null, [r2, r1], "2026-12-12T00:00:00.000Z");
    const b = computeRepositoryTrends("acme/demo", null, [r1, r2], "2026-12-12T00:00:00.000Z");
    expect(a).toEqual(b);
    expect(a.overall.direction).toBe("improving");
  });

  test("invalid capturedAt records are excluded with warning and deterministic output", () => {
    const records = [
      makeRecord({ id: "good1", capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 60 }),
      makeRecord({ id: "bad", capturedAt: "not-a-date", overallScore: 99 }),
      makeRecord({ id: "good2", capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 70 }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.warnings.some((w) => /invalid capturedAt/i.test(w))).toBe(true);
    expect(t.overall.previousScore).toBe(60);
    expect(t.overall.latestScore).toBe(70);
    const t2 = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t2).toEqual(t);
  });

  test("missing scoringModelVersion is treated as incompatible (conservative)", () => {
    const r1 = makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 60, scoringModelVersion: "1.0.0" });
    (r1 as any).scoringModelVersion = undefined;
    const r2 = makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 70, scoringModelVersion: "1.0.0" });
    const records = [r1, r2];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.direction).toBe("insufficient_data");
    expect(t.overall.modelVersionChanged).toBe(true);
    expect(t.warnings.some((w) => /missing a scoring model version/i.test(w))).toBe(true);
  });

  test("same scoringModelVersion allows normal comparison", () => {
    const records = [
      makeRecord({ capturedAt: "2026-12-01T00:00:00.000Z", overallScore: 60, scoringModelVersion: "1.0.0" }),
      makeRecord({ capturedAt: "2026-12-02T00:00:00.000Z", overallScore: 70, scoringModelVersion: "1.0.0" }),
    ];
    const t = computeRepositoryTrends("acme/demo", null, records, "2026-12-12T00:00:00.000Z");
    expect(t.overall.direction).toBe("improving");
    expect(t.overall.modelVersionChanged).toBe(false);
  });
});
