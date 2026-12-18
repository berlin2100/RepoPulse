import {
  INTELLIGENCE_SCHEMA_VERSION,
  SCORING_MODEL_VERSION,
  type FactorScoreDTO,
  type RepositoryIdentityDTO,
  type RepositoryIntelligenceReportDTO,
  type RepositorySnapshotDTO,
  type ScoreLabel,
  type ScoringMetadataDTO,
} from "@repopulse/shared";
import {
  extractCodeQualityObservations,
  extractRepositoryMetrics,
  roundTwo,
  type MetricOptions,
  type RepositoryMetrics,
} from "@repopulse/core";
import { scoreFactors } from "./factors";
import { buildRecommendations } from "./recommendations";
import { buildRepositoryRiskAssessment } from "./risks";
import {
  deriveScoreLabel,
  FACTOR_WEIGHTS,
  MIN_SCORE_COVERAGE,
  MODEL_NAME,
  MODEL_VERSION,
} from "./model";

interface OverallResult {
  available: boolean;
  overallScore: number | null;
  scoreLabel: ScoreLabel;
  coverage: number;
  confidence: number;
  supportedWeight: number;
  totalWeight: number;
}

function computeOverall(factors: readonly FactorScoreDTO[]): OverallResult {
  let totalWeight = 0;
  let supportedWeight = 0;
  let weightedScore = 0;
  let weightedConfidence = 0;

  for (const factor of factors) {
    const weight = FACTOR_WEIGHTS[factor.id];
    totalWeight += weight;
    if (!factor.available) continue;
    supportedWeight += weight;
    weightedScore += factor.score * weight;
    weightedConfidence += factor.confidence * weight;
  }

  const coverage =
    totalWeight > 0 ? roundTwo((supportedWeight / totalWeight) * 100) : 0;

  if (supportedWeight <= 0) {
    return {
      available: false,
      overallScore: null,
      scoreLabel: "insufficient",
      coverage: 0,
      confidence: 0,
      supportedWeight: 0,
      totalWeight,
    };
  }

  const overallScore = roundTwo(weightedScore / supportedWeight);
  const averageConfidence = weightedConfidence / supportedWeight;
  const confidence = roundTwo(averageConfidence * (coverage / 100));

  return {
    available: true,
    overallScore,
    scoreLabel: deriveScoreLabel(overallScore, coverage),
    coverage,
    confidence,
    supportedWeight,
    totalWeight,
  };
}

function collectStrengths(
  factors: readonly FactorScoreDTO[],
): string[] {
  const strengths: string[] = [];
  const seen = new Set<string>();
  const ordered = [...factors].sort((a, b) => b.score - a.score);

  for (const factor of ordered) {
    if (!factor.available || factor.score < 65) continue;
    for (const strength of factor.strengths) {
      if (seen.has(strength)) continue;
      seen.add(strength);
      strengths.push(strength);
      if (strengths.length >= 6) return strengths;
    }
  }

  return strengths;
}

function collectWeaknesses(
  factors: readonly FactorScoreDTO[],
): string[] {
  const weaknesses: string[] = [];
  const seen = new Set<string>();
  const ordered = [...factors].sort((a, b) => a.score - b.score);

  for (const factor of ordered) {
    if (factor.available && factor.score > 55) continue;
    if (factor.weaknesses.length === 0) {
      const message = `${factor.name} could not be evaluated reliably.`;
      if (!seen.has(message)) {
        seen.add(message);
        weaknesses.push(message);
      }
    }
    for (const weakness of factor.weaknesses) {
      if (seen.has(weakness)) continue;
      seen.add(weakness);
      weaknesses.push(weakness);
      if (weaknesses.length >= 6) return weaknesses;
    }
  }

  return weaknesses;
}

function buildLimitations(
  metrics: RepositoryMetrics,
  coverage: number,
): string[] {
  const limitations: string[] = [
    "RepoPulse health scores are an internal analytical model, not an official GitHub quality standard.",
    "Scores describe evidence collected in one snapshot; they do not prove code quality, test success, or CI success.",
    "Absence of a file in the collected tree means it was not observed, not that it does not exist elsewhere.",
  ];

  if (!metrics.commit.hasCommitData) {
    limitations.push(
      "Development activity was not scored because no usable commit dates were collected.",
    );
  } else if (metrics.commit.truncated) {
    limitations.push(
      "The collected commit history is truncated, so activity and consistency are lower bounds.",
    );
  } else {
    limitations.push(
      "Commit metrics reflect the collected window (bounded by the ingestion limit), not the project's complete history.",
    );
  }

  if (!metrics.community.hasContributorData) {
    limitations.push(
      "Developer community was not scored because no contributor records were collected.",
    );
  } else if (metrics.community.truncated) {
    limitations.push(
      "The contributor list is truncated, so community breadth is a lower bound.",
    );
  }

  if (!metrics.documentation.treeAvailable) {
    limitations.push(
      "Documentation and testing factors were not scored because the file tree was unavailable.",
    );
  } else if (metrics.documentation.treeTruncated) {
    limitations.push(
      "The file tree is truncated, so documentation and testing evidence may be incomplete.",
    );
  }

  if (coverage < 100) {
    limitations.push(
      `Only ${coverage}% of the model weight had sufficient evidence; the overall score is re-normalized over available factors.`,
    );
    if (coverage < MIN_SCORE_COVERAGE) {
      limitations.push(
        `Coverage below ${MIN_SCORE_COVERAGE}% is reported as insufficient rather than as a reliable score.`,
      );
    }
  }

  for (const warning of metrics.warningCodes) {
    const message = `Collection warning: ${warning}.`;
    if (!limitations.includes(message)) limitations.push(message);
  }

  return limitations;
}

function buildMetadata(
  metrics: RepositoryMetrics,
  supportedWeight: number,
  totalWeight: number,
): ScoringMetadataDTO {
  const notes: string[] = [
    `Commits collected: ${metrics.commit.collectedCommitCount} (${metrics.commit.datedCommitCount} with usable dates).`,
    `Contributors collected: ${metrics.community.contributorCount}.`,
    `File tree entries: ${metrics.documentation.treeAvailable ? "collected" : "unavailable"}${metrics.documentation.treeTruncated ? ", truncated" : ""}.`,
  ];

  if (metrics.warningCodes.length > 0) {
    notes.push(
      `Collection warnings: ${metrics.warningCodes.join(", ")}.`,
    );
  }

  return {
    modelName: MODEL_NAME,
    scoringModelVersion: MODEL_VERSION,
    generatedAt: metrics.analyzedAt,
    totalWeight: roundTwo(totalWeight),
    supportedWeight: roundTwo(supportedWeight),
    observationWindowDays: metrics.window.longWindowDays,
    documentation: "docs/scoring-model.md",
    dataCoverageNotes: notes,
  };
}

function buildIdentity(
  snapshot: RepositorySnapshotDTO,
): RepositoryIdentityDTO {
  const repository = snapshot.repository;
  return {
    id: repository.id,
    name: repository.name,
    fullName: repository.fullName,
    htmlUrl: repository.htmlUrl,
    description: repository.description,
    mainLanguage: snapshot.languages.mainLanguage,
    stars: repository.stargazersCount,
    forks: repository.forksCount,
  };
}

/**
 * Score a normalized repository snapshot with the deterministic model.
 *
 * The function is pure with respect to the snapshot unless `options.now` is
 * supplied. By default relative ages are measured from `snapshot.analyzedAt`,
 * so repeated scoring of the same snapshot is byte-for-byte deterministic.
 */
export function scoreRepository(
  snapshot: RepositorySnapshotDTO,
  options: MetricOptions = {},
): RepositoryIntelligenceReportDTO {
  const metrics = extractRepositoryMetrics(snapshot, options);
  const factors = scoreFactors(metrics);
  const overall = computeOverall(factors);
  const recommendations = buildRecommendations(
    metrics,
    factors,
    overall.coverage,
    overall.supportedWeight,
  );
  const codeQuality = extractCodeQualityObservations(snapshot, metrics);
  const risks = buildRepositoryRiskAssessment(metrics, snapshot.analyzedAt);

  return {
    schemaVersion: INTELLIGENCE_SCHEMA_VERSION,
    scoringModelVersion: SCORING_MODEL_VERSION,
    analyzedAt: snapshot.analyzedAt,
    repository: buildIdentity(snapshot),
    available: overall.available,
    overallScore: overall.overallScore,
    scoreLabel: overall.scoreLabel,
    coverage: overall.coverage,
    confidence: overall.confidence,
    factors,
    recommendations,
    strengths: collectStrengths(factors),
    weaknesses: collectWeaknesses(factors),
    limitations: buildLimitations(metrics, overall.coverage),
    metadata: buildMetadata(
      metrics,
      overall.supportedWeight,
      overall.totalWeight,
    ),
    codeQuality,
    risks,
  };
}
