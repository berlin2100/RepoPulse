import { describe, expect, test } from "bun:test";
import { scoreRepository } from "@repopulse/scoring";
import { buildSnapshot } from "./helpers/github";

describe("recommendation prioritization (Phase 5.1)", () => {
  test("adds severity, priorityRank, evidenceIds while keeping existing fields", () => {
    const report = scoreRepository(buildSnapshot());
    expect(report.recommendations.length).toBeGreaterThan(0);
    for (const rec of report.recommendations) {
      expect(typeof rec.id).toBe("string");
      expect(typeof rec.priority).toBe("string");
      expect(typeof rec.category).toBe("string");
      expect(typeof rec.title).toBe("string");
      expect(typeof rec.description).toBe("string");
      expect(typeof rec.reason).toBe("string");
      expect(Array.isArray(rec.evidence)).toBe(true);
      // Phase 5.1 additive
      expect(rec.severity === "info" || rec.severity === "low" || rec.severity === "medium" || rec.severity === "high").toBe(true);
      expect(typeof rec.priorityRank).toBe("number");
      if (rec.evidenceIds) {
        expect(Array.isArray(rec.evidenceIds)).toBe(true);
        expect(rec.evidenceIds.length).toBe(rec.evidence.length);
      }
    }
  });

  test("severity mapping is consistent with priority", () => {
    const report = scoreRepository(buildSnapshot());
    for (const rec of report.recommendations) {
      if (rec.priority === "critical" || rec.priority === "high") {
        expect(rec.severity).toBe("high");
      } else if (rec.priority === "medium") {
        expect(rec.severity).toBe("medium");
      } else if (rec.priority === "low") {
        expect(rec.severity).toBe("low");
      } else if (rec.priority === "informational") {
        expect(rec.severity).toBe("info");
      }
    }
  });

  test("priorityRank ordering is stable (non-decreasing by rank then category/id)", () => {
    const report = scoreRepository(buildSnapshot());
    const recs = report.recommendations;
    for (let i = 1; i < recs.length; i++) {
      const prev = recs[i - 1];
      const curr = recs[i];
      if (!prev || !curr) continue;
      if (prev.priorityRank !== undefined && curr.priorityRank !== undefined) {
        if (prev.priorityRank === curr.priorityRank) {
          const catCmp = prev.category.localeCompare(curr.category);
          if (catCmp === 0) {
            expect(prev.id.localeCompare(curr.id) <= 0).toBe(true);
          } else {
            expect(catCmp <= 0).toBe(true);
          }
        } else {
          expect(prev.priorityRank <= curr.priorityRank).toBe(true);
        }
      }
    }
  });
});
