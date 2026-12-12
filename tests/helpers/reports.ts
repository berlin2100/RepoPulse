import { scoreRepository } from "@repopulse/scoring";
import type {
  RepositoryIntelligenceReportDTO,
  ScoreLabel,
} from "@repopulse/shared";
import { buildSnapshot } from "./github";

export interface ReportOverrides {
  overallScore?: number | null;
  scoreLabel?: ScoreLabel;
  coverage?: number;
  confidence?: number;
  scoringModelVersion?: string;
  analyzedAt?: string;
  available?: boolean;
  id?: number;
}

/**
 * Build a real scoring report for a repository name, then adjust only the
 * fields a test needs. The underlying factor scores still come from the real
 * deterministic model.
 */
export function makeReport(
  fullName: string,
  overrides: ReportOverrides = {},
): RepositoryIntelligenceReportDTO {
  const [owner, name] = fullName.split("/");
  const safeOwner = owner ?? "acme";
  const safeName = name ?? "demo";
  const base = scoreRepository(
    buildSnapshot({
      analyzedAt: overrides.analyzedAt ?? "2026-12-09T00:00:00.000Z",
      repository: {
        id: overrides.id ?? 1000 + safeName.length,
        name: safeName,
        fullName: `${safeOwner}/${safeName}`,
        htmlUrl: `https://github.com/${safeOwner}/${safeName}`,
        description: `Fixture for ${safeOwner}/${safeName}`,
      },
    }),
  );

  const overallScore =
    overrides.overallScore === undefined
      ? base.overallScore
      : overrides.overallScore;
  const available =
    overrides.available === undefined
      ? overallScore !== null
      : overrides.available;
  const scoringModelVersion =
    overrides.scoringModelVersion ?? base.scoringModelVersion;

  return {
    ...base,
    available,
    overallScore,
    scoreLabel: overrides.scoreLabel ?? base.scoreLabel,
    coverage: overrides.coverage ?? base.coverage,
    confidence: overrides.confidence ?? base.confidence,
    scoringModelVersion,
    metadata: { ...base.metadata, scoringModelVersion },
  } as RepositoryIntelligenceReportDTO;
}
