/**
 * Trend computation from persisted history records (Phase 5.2).
 *
 * Conservative, deterministic. Only uses data present in stored history records.
 * Does not fabricate missing values.
 */

import type {
  FactorTrendEntryDTO,
  OverallScoreTrendDTO,
  RepositoryHistoryRecordDTO,
  RepositoryTrendsDTO,
  TrendDirection,
} from "@repopulse/shared";

const MIN_RECORDS_FOR_TREND = 2;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeRepositoryTrends(
  repositoryFullName: string,
  repositoryHtmlUrl: string | null,
  records: readonly RepositoryHistoryRecordDTO[],
  computedAt: string,
  extraWarnings: readonly string[] = [],
): RepositoryTrendsDTO {
  const warnings = [...extraWarnings];

  // Filter invalid timestamps deterministically; warn and exclude.
  const valid: RepositoryHistoryRecordDTO[] = [];
  let invalidCount = 0;
  for (const r of records) {
    const t = Date.parse(r.capturedAt);
    if (!Number.isFinite(t)) {
      invalidCount += 1;
      continue;
    }
    valid.push(r);
  }
  if (invalidCount > 0) {
    warnings.push(
      `${invalidCount} history record(s) with invalid capturedAt were excluded from trend analysis.`,
    );
  }

  // Sort by capturedAt ascending, tie-break by id for determinism.
  const ordered = [...valid].sort((a, b) => {
    const ta = Date.parse(a.capturedAt);
    const tb = Date.parse(b.capturedAt);
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });

  // Overall trend
  let overall: OverallScoreTrendDTO;
  const rawVersionsAll = ordered.map((r) => r.scoringModelVersion);
  const hasMissingModelVersion = rawVersionsAll.some((v) => typeof v !== "string" || v.length === 0);
  const versions = [...new Set(rawVersionsAll.filter((v): v is string => typeof v === "string" && v.length > 0))];
  let modelVersionChanged = false;

  if (ordered.length < MIN_RECORDS_FOR_TREND) {
    overall = {
      direction: "insufficient_data",
      previousScore: null,
      latestScore: ordered.length === 1 ? ordered[0]!.overallScore : null,
      absoluteChange: null,
      percentChange: null,
      previousCapturedAt: null,
      latestCapturedAt: ordered.length === 1 ? ordered[0]!.capturedAt : null,
      scoringModelVersions: versions,
      modelVersionChanged: false,
      explanation:
        ordered.length === 0
          ? "No history records available; trend cannot be computed."
          : "At least two history records are required to compute a trend.",
      dataSufficiency: {
        recordCount: ordered.length,
        minimumRequired: MIN_RECORDS_FOR_TREND,
        sufficient: false,
        notes: [
          ordered.length === 0
            ? "No stored history records found for this repository."
            : "Only one stored history record exists; need at least two for a trend comparison.",
        ],
      },
    };
  } else {
    const prev = ordered[ordered.length - 2]!;
    const latest = ordered[ordered.length - 1]!;
    modelVersionChanged =
      hasMissingModelVersion ||
      prev.scoringModelVersion !== latest.scoringModelVersion ||
      versions.length > 1;

    if (hasMissingModelVersion) {
      warnings.push(
        "One or more history records are missing a scoring model version; comparisons are treated as incompatible.",
      );
    }
    if (!hasMissingModelVersion && modelVersionChanged) {
      warnings.push(
        `Scoring model versions differ across history (observed: ${versions.join(", ")}); score comparisons are treated as incompatible.`,
      );
    }

    if (modelVersionChanged) {
      overall = {
        direction: "insufficient_data",
        previousScore: prev.overallScore,
        latestScore: latest.overallScore,
        absoluteChange: null,
        percentChange: null,
        previousCapturedAt: prev.capturedAt,
        latestCapturedAt: latest.capturedAt,
        scoringModelVersions: versions,
        modelVersionChanged: true,
        explanation:
          "Overall score trend is insufficient because scoring model versions are missing or differ across compared history records.",
        dataSufficiency: {
          recordCount: ordered.length,
          minimumRequired: MIN_RECORDS_FOR_TREND,
          sufficient: false,
          notes: [
            hasMissingModelVersion
              ? "At least one record has a missing scoring model version."
              : "Compared records use different scoring model versions.",
          ],
        },
      };
    } else if (prev.overallScore === null || latest.overallScore === null) {
      overall = {
        direction: "insufficient_data",
        previousScore: prev.overallScore,
        latestScore: latest.overallScore,
        absoluteChange: null,
        percentChange: null,
        previousCapturedAt: prev.capturedAt,
        latestCapturedAt: latest.capturedAt,
        scoringModelVersions: versions,
        modelVersionChanged,
        explanation:
          "Overall score trend is insufficient because one or both compared records have no numeric overall score (e.g., insufficient evidence).",
        dataSufficiency: {
          recordCount: ordered.length,
          minimumRequired: MIN_RECORDS_FOR_TREND,
          sufficient: false,
          notes: ["Compared records include null overall scores; numeric trend not computed."],
        },
      };
    } else {
      const abs = round2(latest.overallScore - prev.overallScore);
      let pct: number | null = null;
      if (prev.overallScore !== 0) {
        pct = round2((abs / Math.abs(prev.overallScore)) * 100);
      } else if (latest.overallScore === 0) {
        pct = 0;
      } else {
        pct = null;
      }

      let direction: TrendDirection = "stable";
      if (abs > 0.01) direction = "improving";
      else if (abs < -0.01) direction = "declining";
      else direction = "stable";

      overall = {
        direction,
        previousScore: prev.overallScore,
        latestScore: latest.overallScore,
        absoluteChange: abs,
        percentChange: pct,
        previousCapturedAt: prev.capturedAt,
        latestCapturedAt: latest.capturedAt,
        scoringModelVersions: versions,
        modelVersionChanged,
        explanation: `Overall score changed by ${abs >= 0 ? "+" : ""}${abs} from ${prev.overallScore} to ${latest.overallScore}.`,
        dataSufficiency: {
          recordCount: ordered.length,
          minimumRequired: MIN_RECORDS_FOR_TREND,
          sufficient: true,
          notes: ["Sufficient records for a basic previous→latest comparison with the same scoring model version."],
        },
      };
    }
  }

  // Factor trends (compare latest vs previous)
  const factors: FactorTrendEntryDTO[] = [];
  if (ordered.length >= MIN_RECORDS_FOR_TREND) {
    const prev = ordered[ordered.length - 2]!;
    const latest = ordered[ordered.length - 1]!;
    if (modelVersionChanged) {
      const prevById = new Map(prev.factors.map((f) => [f.id, f]));
      const latestById = new Map(latest.factors.map((f) => [f.id, f]));
      const allIds = new Set([...prevById.keys(), ...latestById.keys()]);
      for (const id of [...allIds].sort()) {
        const pf = prevById.get(id);
        const lf = latestById.get(id);
        factors.push({
          id,
          direction: "insufficient_data",
          previousScore: pf?.score ?? null,
          latestScore: lf?.score ?? null,
          absoluteChange: null,
          previousAvailable: pf?.available ?? false,
          latestAvailable: lf?.available ?? false,
          previousConfidence: pf?.confidence ?? null,
          latestConfidence: lf?.confidence ?? null,
          explanation:
            "Factor trend comparison is insufficient due to missing or differing scoring model versions across history records.",
        });
      }
    } else {
      const prevById = new Map(prev.factors.map((f) => [f.id, f]));
      const latestById = new Map(latest.factors.map((f) => [f.id, f]));
      const allIds = new Set([...prevById.keys(), ...latestById.keys()]);

      for (const id of [...allIds].sort()) {
        const pf = prevById.get(id);
        const lf = latestById.get(id);
        if (!pf || !lf) {
          factors.push({
            id,
            direction: "insufficient_data",
            previousScore: pf?.score ?? null,
            latestScore: lf?.score ?? null,
            absoluteChange: null,
            previousAvailable: pf?.available ?? false,
            latestAvailable: lf?.available ?? false,
            previousConfidence: pf?.confidence ?? null,
            latestConfidence: lf?.confidence ?? null,
            explanation: "Factor missing from one of the compared records; cannot compute a reliable trend.",
          });
          continue;
        }
        if (!pf.available || !lf.available) {
          factors.push({
            id,
            direction: "insufficient_data",
            previousScore: pf.score,
            latestScore: lf.score,
            absoluteChange: null,
            previousAvailable: pf.available,
            latestAvailable: lf.available,
            previousConfidence: pf.confidence,
            latestConfidence: lf.confidence,
            explanation: "Factor was unavailable in one or both compared records; trend not computed to avoid misleading results.",
          });
          continue;
        }
        const abs = round2(lf.score - pf.score);
        let direction: TrendDirection = "stable";
        if (abs > 0.01) direction = "improving";
        else if (abs < -0.01) direction = "declining";
        factors.push({
          id,
          direction,
          previousScore: pf.score,
          latestScore: lf.score,
          absoluteChange: abs,
          previousAvailable: pf.available,
          latestAvailable: lf.available,
          previousConfidence: pf.confidence,
          latestConfidence: lf.confidence,
          explanation: `Factor score changed by ${abs >= 0 ? "+" : ""}${abs}.`,
        });
      }
    }
  }

  return {
    schemaVersion: "repository-history-v1" as const,
    computedAt,
    repository: {
      fullName: repositoryFullName,
      htmlUrl: repositoryHtmlUrl,
    },
    overall,
    factors,
    risks: {
      status: "unavailable_from_stored_history",
      reason:
        "Risk assessments are not persisted in current history records; risk trends cannot be computed from stored data.",
    },
    codeQuality: {
      status: "unavailable_from_stored_history",
      reason:
        "Code quality observations are not persisted in current history records; code quality trends cannot be computed from stored data.",
    },
    warnings,
  };
}
