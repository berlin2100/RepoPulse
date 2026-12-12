import {
  SCORING_MODEL_NAME,
  SCORING_MODEL_VERSION,
  type FactorScoreDTO,
  type ScoreEvidenceDTO,
  type ScoreEvidenceStatus,
  type ScoreFactorId,
  type ScoreLabel,
} from "@repopulse/shared";
import { clamp, roundTwo } from "@repopulse/core";

export const MODEL_NAME = SCORING_MODEL_NAME;
export const MODEL_VERSION = SCORING_MODEL_VERSION;

/** Fixed factor weights for scoring model 1.0.0. They must sum to 1. */
export const FACTOR_WEIGHTS: Readonly<Record<ScoreFactorId, number>> = {
  developmentActivity: 0.25,
  maintenance: 0.2,
  documentation: 0.2,
  testingAndCi: 0.2,
  developerCommunity: 0.15,
};

export const FACTOR_NAMES: Readonly<Record<ScoreFactorId, string>> = {
  developmentActivity: "Development Activity",
  maintenance: "Maintenance",
  documentation: "Documentation",
  testingAndCi: "Testing and CI Evidence",
  developerCommunity: "Developer Community",
};

/** Canonical display order for factors in every report. */
export const FACTOR_ORDER: readonly ScoreFactorId[] = [
  "developmentActivity",
  "maintenance",
  "documentation",
  "testingAndCi",
  "developerCommunity",
];

/**
 * A factor is available when at least this share of its internal component
 * weight has usable evidence. Below the threshold the factor is excluded from
 * the overall score instead of being scored on too little data.
 */
export const MIN_FACTOR_AVAILABILITY = 0.4;

/** Minimum coverage before a numeric score is presented as meaningful. */
export const MIN_SCORE_COVERAGE = 40;

/** Multiplier applied to confidence when the underlying data is truncated. */
export const TRUNCATED_DATA_CONFIDENCE = 0.7;

/** Score label thresholds, evaluated from highest to lowest. */
export type NumericScoreLabel = Exclude<ScoreLabel, "insufficient">;

export const SCORE_LABEL_THRESHOLDS: readonly {
  label: NumericScoreLabel;
  minimum: number;
}[] = [
  { label: "excellent", minimum: 85 },
  { label: "good", minimum: 70 },
  { label: "fair", minimum: 55 },
  { label: "needs-improvement", minimum: 40 },
  { label: "at-risk", minimum: 0 },
];

export interface ScoredComponent {
  weight: number;
  score: number | null;
  evidence: ScoreEvidenceDTO;
}

export interface CombinedComponents {
  /** Availability-weighted mean of component scores on a 0-100 scale. */
  score: number;
  availableWeight: number;
  totalWeight: number;
  /** Share of nominal component weight that had usable evidence. */
  availability: number;
  available: boolean;
}

/** Combine weighted components, re-normalizing over available evidence. */
export function combineComponents(
  components: readonly ScoredComponent[],
): CombinedComponents {
  let totalWeight = 0;
  let availableWeight = 0;
  let weightedSum = 0;

  for (const component of components) {
    totalWeight += component.weight;
    if (component.score === null) continue;
    availableWeight += component.weight;
    weightedSum += component.weight * component.score;
  }

  const availability =
    totalWeight > 0 ? availableWeight / totalWeight : 0;
  const score =
    availableWeight > 0 ? roundTwo(weightedSum / availableWeight) : 0;

  return {
    score,
    availableWeight,
    totalWeight,
    availability,
    available:
      totalWeight > 0 && availability >= MIN_FACTOR_AVAILABILITY,
  };
}

export interface EvidenceInput {
  id: string;
  label: string;
  source: string;
  status: ScoreEvidenceStatus;
  weight: number;
  value: string | number | boolean | null;
  explanation: string;
}

export function makeEvidence(input: EvidenceInput): ScoreEvidenceDTO {
  return {
    id: input.id,
    label: input.label,
    source: input.source,
    status: input.status,
    weight: input.weight,
    value: input.value,
    explanation: input.explanation,
  };
}

export interface FactorBuildInput {
  id: ScoreFactorId;
  components: readonly ScoredComponent[];
  confidence: number;
  strengths: string[];
  weaknesses: string[];
  explanation: string;
}

/** Assemble a public factor DTO from scored components. */
export function buildFactor(input: FactorBuildInput): FactorScoreDTO {
  const combined = combineComponents(input.components);
  return {
    id: input.id,
    name: FACTOR_NAMES[input.id],
    // Unavailable factors are excluded from the overall score, so their
    // numeric field is zero rather than a misleading partial value.
    score: combined.available ? combined.score : 0,
    weight: FACTOR_WEIGHTS[input.id],
    available: combined.available,
    confidence: roundTwo(clamp(input.confidence, 0, 100)),
    evidence: input.components.map((component) => component.evidence),
    strengths: input.strengths,
    weaknesses: input.weaknesses,
    explanation: input.explanation,
  };
}

/**
 * Linear decay score from a documented list of (age, score) points.
 * Ages beyond the final point receive the final score (usually 0).
 */
export function decayScore(
  ageDays: number | null,
  points: readonly (readonly [number, number])[],
): number | null {
  if (ageDays === null) return null;
  if (points.length === 0) return null;
  const first = points[0];
  if (first === undefined) return null;
  if (ageDays <= first[0]) return first[1];

  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (previous === undefined || current === undefined) continue;
    if (ageDays <= current[0]) {
      const span = current[0] - previous[0];
      if (span <= 0) return current[1];
      const ratio = (ageDays - previous[0]) / span;
      return roundTwo(previous[1] + (current[1] - previous[1]) * ratio);
    }
  }

  const last = points[points.length - 1];
  return last === undefined ? null : last[1];
}

/** Clamp a value to the 0-100 score range and round to two decimals. */
export function scoreValue(value: number): number {
  return roundTwo(clamp(value, 0, 100));
}

/** Map a numeric score and coverage to a public score label. */
export function deriveScoreLabel(
  overallScore: number | null,
  coverage: number,
): "excellent" | "good" | "fair" | "needs-improvement" | "at-risk" | "insufficient" {
  if (overallScore === null || coverage < MIN_SCORE_COVERAGE) {
    return "insufficient";
  }
  for (const threshold of SCORE_LABEL_THRESHOLDS) {
    if (overallScore >= threshold.minimum) return threshold.label;
  }
  return "at-risk";
}
