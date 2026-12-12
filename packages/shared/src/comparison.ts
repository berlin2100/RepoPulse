/**
 * Phase 4 comparison contracts.
 *
 * Comparison is a presentation of existing deterministic reports. These types
 * do not introduce a new scoring formula.
 */

import type {
  ScoreFactorId,
  ScoreLabel,
} from "./dto";

export const COMPARISON_SCHEMA_VERSION = "1.0" as const;
export const COMPARISON_MIN_REPOSITORIES = 2;
export const COMPARISON_MAX_REPOSITORIES = 5;

export interface RepositoryComparisonRequestDTO {
  repositories: string[];
}

/** Minimal repository identity used by comparison and history records. */
export interface RepositoryRecordIdentityDTO {
  id: number;
  name: string;
  fullName: string;
  htmlUrl: string;
}

export interface RepositoryComparisonFactorDTO {
  id: ScoreFactorId;
  name: string;
  score: number;
  weight: number;
  available: boolean;
  confidence: number;
}

export type ComparisonItemStatus = "success" | "error";

export interface RepositoryComparisonErrorDTO {
  code: string;
  message: string;
}

export interface RepositoryComparisonItemDTO {
  /** The identifier exactly as supplied by the caller. */
  requested: string;
  status: ComparisonItemStatus;
  repository: RepositoryRecordIdentityDTO | null;
  analyzedAt: string | null;
  overallScore: number | null;
  scoreLabel: ScoreLabel | null;
  coverage: number | null;
  confidence: number | null;
  factors: RepositoryComparisonFactorDTO[];
  /** True when at least one factor has usable evidence. */
  evidenceAvailable: boolean;
  scoringModelVersion: string | null;
  warnings: string[];
  limitations: string[];
  error: RepositoryComparisonErrorDTO | null;
  /** Competition rank among comparable scores only; null when not ranked. */
  rank: number | null;
}

export interface RepositoryComparisonRankEntryDTO {
  fullName: string;
  overallScore: number;
  rank: number;
}

export interface RepositoryComparisonDTO {
  schemaVersion: typeof COMPARISON_SCHEMA_VERSION;
  comparisonAt: string;
  scoringModelVersions: string[];
  /** True when at least two valid scores share one model version. */
  comparable: boolean;
  incompatibilityReason: string | null;
  items: RepositoryComparisonItemDTO[];
  ranking: RepositoryComparisonRankEntryDTO[];
  warnings: string[];
}
