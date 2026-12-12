import { describe, expect, test } from "bun:test";
import type { RepositoryHistoryRecordDTO, ScoreLabel } from "@repopulse/shared";
import { createHistoryStore } from "@repopulse/history";
import { createHistoryLineChart } from "../apps/web/src/charts";
import {
  historyPoints,
  summarizeHistory,
} from "../apps/web/src/utils/comparison";
import { makeReport } from "./helpers/reports";

const unusedStore = createHistoryStore({ directory: "/tmp/repopulse-web-unused" });

function record(
  score: number | null,
  capturedAt: string,
  options: { model?: string; label?: ScoreLabel } = {},
): RepositoryHistoryRecordDTO {
  return unusedStore.recordFromReport(
    makeReport("acme/demo", {
      analyzedAt: capturedAt,
      overallScore: score,
      scoreLabel: options.label ?? (score === null ? "insufficient" : "good"),
      available: score !== null,
      coverage: 90,
      scoringModelVersion: options.model ?? "1.0.0",
    }),
  );
}

describe("dashboard history summary", () => {
  test("identifies current, previous, and positive change", () => {
    const records = [
      record(70, "2026-12-01T00:00:00.000Z"),
      record(75.5, "2026-12-05T00:00:00.000Z"),
    ];
    const summary = summarizeHistory(records);

    expect(summary.current?.overallScore).toBe(75.5);
    expect(summary.previous?.overallScore).toBe(70);
    expect(summary.delta).toBe(5.5);
    expect(summary.change).toBe("increase");
    expect(summary.numericCount).toBe(2);
    expect(summary.modelMismatch).toBe(false);
  });

  test("identifies a decrease and an unchanged score", () => {
    expect(
      summarizeHistory([
        record(80, "2026-12-01T00:00:00.000Z"),
        record(70, "2026-12-05T00:00:00.000Z"),
      ]).change,
    ).toBe("decrease");

    expect(
      summarizeHistory([
        record(70, "2026-12-01T00:00:00.000Z"),
        record(70, "2026-12-05T00:00:00.000Z"),
      ]).change,
    ).toBe("same");
  });

  test("keeps a null latest score as current without a fabricated delta", () => {
    const summary = summarizeHistory([
      record(70, "2026-12-01T00:00:00.000Z"),
      record(null, "2026-12-05T00:00:00.000Z"),
    ]);

    expect(summary.current?.overallScore).toBeNull();
    expect(summary.previous).toBeNull();
    expect(summary.delta).toBeNull();
    expect(summary.change).toBe("unknown");
    expect(summary.hasInsufficient).toBe(true);
    expect(summary.numericCount).toBe(1);
  });

  test("skips insufficient records when finding the previous numeric score", () => {
    const summary = summarizeHistory([
      record(70, "2026-12-01T00:00:00.000Z"),
      record(null, "2026-12-03T00:00:00.000Z"),
      record(90, "2026-12-05T00:00:00.000Z"),
    ]);

    expect(summary.current?.overallScore).toBe(90);
    expect(summary.previous?.overallScore).toBe(70);
    expect(summary.delta).toBe(20);
  });

  test("flags mixed scoring model versions", () => {
    const summary = summarizeHistory([
      record(70, "2026-12-01T00:00:00.000Z", { model: "1.0.0" }),
      record(75, "2026-12-05T00:00:00.000Z", { model: "2.0.0" }),
    ]);

    expect(summary.modelVersions).toEqual(["1.0.0", "2.0.0"]);
    expect(summary.modelMismatch).toBe(true);
  });

  test("handles an empty history", () => {
    const summary = summarizeHistory([]);
    expect(summary.current).toBeNull();
    expect(summary.previous).toBeNull();
    expect(summary.delta).toBeNull();
    expect(summary.change).toBe("unknown");
    expect(summary.numericCount).toBe(0);
    expect(summary.modelMismatch).toBe(false);
  });

  test("historyPoints preserves null scores and indexes", () => {
    const points = historyPoints([
      record(80, "2026-12-01T00:00:00.000Z"),
      record(null, "2026-12-02T00:00:00.000Z"),
    ]);

    expect(points).toEqual([
      {
        capturedAt: "2026-12-01T00:00:00.000Z",
        score: 80,
        label: "good",
        index: 0,
      },
      {
        capturedAt: "2026-12-02T00:00:00.000Z",
        score: null,
        label: "insufficient",
        index: 1,
      },
    ]);
  });
});

describe("dashboard history chart", () => {
  test("does not plot an empty history", () => {
    const chart = createHistoryLineChart([], 600);
    expect(chart).toContain("history-chart-empty");
    expect(chart).not.toContain("<svg");
  });

  test("skips null scores instead of plotting them as zero", () => {
    const chart = createHistoryLineChart(
      [
        { capturedAt: "2026-12-01T00:00:00.000Z", score: 80, label: "good" },
        { capturedAt: "2026-12-02T00:00:00.000Z", score: null, label: "insufficient" },
        { capturedAt: "2026-12-03T00:00:00.000Z", score: 90, label: "excellent" },
      ],
      600,
      "en",
    );

    expect(chart).toContain("<svg");
    expect(chart.match(/<circle/g)?.length).toBe(2);
    expect(chart.match(/<polyline/g)?.length).toBe(1);
    // Null point is not rendered as a zero-valued marker.
    expect(chart).not.toContain(">0 / 100");
  });

  test("renders a single numeric record as a dot without a polyline", () => {
    const chart = createHistoryLineChart(
      [{ capturedAt: "2026-12-01T00:00:00.000Z", score: 80, label: "good" }],
      600,
      "fa",
    );

    expect(chart.match(/<circle/g)?.length).toBe(1);
    expect(chart).not.toContain("<polyline");
    expect(chart).toContain("aria-label=\"نمودار تاریخچه امتیاز\"");
  });

  test("renders localized empty text", () => {
    expect(createHistoryLineChart([], 600, "fa")).toContain("هیچ امتیاز عددی");
    expect(createHistoryLineChart([], 600, "en")).toContain("No numeric score");
  });
});
