export const SCORING_PACKAGE_NAME = "@repopulse/scoring";

/** Scoring is implemented in Phase 2. */
export const SCORING_STATUS = "implemented" as const;

export {
  FACTOR_NAMES,
  FACTOR_ORDER,
  FACTOR_WEIGHTS,
  MIN_FACTOR_AVAILABILITY,
  MIN_SCORE_COVERAGE,
  MODEL_NAME,
  MODEL_VERSION,
  SCORE_LABEL_THRESHOLDS,
  TRUNCATED_DATA_CONFIDENCE,
  buildFactor,
  combineComponents,
  decayScore,
  deriveScoreLabel,
  makeEvidence,
  scoreValue,
  type CombinedComponents,
  type EvidenceInput,
  type FactorBuildInput,
  type NumericScoreLabel,
  type ScoredComponent,
} from "./model";

export {
  scoreDeveloperCommunity,
  scoreDevelopmentActivity,
  scoreDocumentation,
  scoreFactors,
  scoreMaintenance,
  scoreTestingAndCi,
} from "./factors";

export { buildRecommendations } from "./recommendations";
export { buildRepositoryRiskAssessment } from "./risks";

export {
  scoringOptionsFromEnv,
  type ScoringEnv,
} from "./options";

export { scoreRepository } from "./report";
