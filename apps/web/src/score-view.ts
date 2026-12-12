import type {
  RepositoryIntelligenceReportDTO,
  ScoreRecommendationDTO,
} from "@repopulse/shared";

/**
 * Presentation-only model for the Phase 3 dashboard.
 *
 * This module converts the API's intelligence report into display strings.
 * It contains no scoring, weighting, or evidence-selection logic; the server
 * remains the single source of truth.
 */

export type ScoreTone = "positive" | "neutral" | "caution" | "insufficient";

export interface ScoreFactorViewModel {
  id: string;
  name: string;
  available: boolean;
  scoreText: string;
  weightText: string;
  confidenceText: string;
  explanation: string;
  strengths: string[];
  weaknesses: string[];
}

export interface ScoreRecommendationViewModel {
  id: string;
  priority: string;
  category: string;
  title: string;
  description: string;
  reason: string;
  evidence: string[];
}

export interface RepositoryScoreViewModel {
  repositoryName: string;
  repositoryUrl: string;
  descriptionText: string;
  languageText: string;
  available: boolean;
  tone: ScoreTone;
  scoreText: string;
  labelText: string;
  headline: string;
  coverageText: string;
  confidenceText: string;
  modelText: string;
  analyzedAtText: string;
  factors: ScoreFactorViewModel[];
  strengths: string[];
  weaknesses: string[];
  recommendations: ScoreRecommendationViewModel[];
  limitations: string[];
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function toneFor(
  report: RepositoryIntelligenceReportDTO,
  reliable: boolean,
): ScoreTone {
  if (!reliable || report.overallScore === null) return "insufficient";
  if (report.overallScore >= 70) return "positive";
  if (report.overallScore >= 55) return "neutral";
  return "caution";
}

function recommendationView(
  recommendation: ScoreRecommendationDTO,
): ScoreRecommendationViewModel {
  return {
    id: recommendation.id,
    priority: recommendation.priority,
    category: recommendation.category,
    title: recommendation.title,
    description: recommendation.description,
    reason: recommendation.reason,
    evidence: [...recommendation.evidence],
  };
}

export function presentScoreReport(
  report: RepositoryIntelligenceReportDTO,
): RepositoryScoreViewModel {
  const hasScore = report.available && report.overallScore !== null;
  // A numeric score with the `insufficient` label means coverage is below the
  // documented threshold. Presenting it as reliable would contradict the model.
  const reliable = hasScore && report.scoreLabel !== "insufficient";
  const scoreText = reliable
    ? `${formatNumber(report.overallScore as number)} / 100`
    : "N/A";
  const labelText = reliable
    ? report.scoreLabel.replace(/-/g, " ")
    : hasScore
      ? "insufficient coverage"
      : "insufficient evidence";
  const headline = reliable
    ? `${scoreText} — ${labelText}`
    : hasScore
      ? "Insufficient coverage for a reliable score"
      : "Insufficient evidence for a reliable score";

  return {
    repositoryName: report.repository.fullName,
    repositoryUrl: report.repository.htmlUrl,
    descriptionText:
      report.repository.description ?? "No repository description.",
    languageText: report.repository.mainLanguage ?? "Unknown",
    available: reliable,
    tone: toneFor(report, reliable),
    scoreText,
    labelText,
    headline,
    coverageText: `${formatNumber(report.coverage)}%`,
    confidenceText: `${formatNumber(report.confidence)}%`,
    modelText: `${report.metadata.modelName} v${report.scoringModelVersion}`,
    analyzedAtText: report.analyzedAt,
    factors: report.factors.map((factor) => ({
      id: factor.id,
      name: factor.name,
      available: factor.available,
      scoreText: factor.available
        ? `${formatNumber(factor.score)} / 100`
        : "N/A",
      weightText: `${formatNumber(factor.weight * 100)}%`,
      confidenceText: `${formatNumber(factor.confidence)}%`,
      explanation: factor.explanation,
      strengths: [...factor.strengths],
      weaknesses: [...factor.weaknesses],
    })),
    strengths: [...report.strengths],
    weaknesses: [...report.weaknesses],
    recommendations: report.recommendations.map(recommendationView),
    limitations: [...report.limitations],
  };
}
