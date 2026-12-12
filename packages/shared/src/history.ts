/**
 * Phase 4 historical score records.
 *
 * Historical records preserve the score/label produced at analysis time. They
 * are never recalculated with a newer scoring model.
 */

import type { ScoreFactorId, ScoreLabel } from "./dto";
import type { RepositoryRecordIdentityDTO } from "./comparison";

/** Storage envelope schema, used as the on-disk format version. */
export const HISTORY_SCHEMA_VERSION = "repository-history-v1" as const;
/** Per-record schema version. */
export const HISTORY_RECORD_SCHEMA_VERSION = "1.0" as const;

export const HISTORY_DEFAULT_LIMIT = 50;
export const HISTORY_MAX_LIMIT = 200;
/** Bounded retention per repository; oldest records are pruned beyond this. */
export const HISTORY_MAX_RECORDS = 500;

export interface RepositoryHistoryFactorDTO {
  id: ScoreFactorId;
  score: number;
  weight: number;
  available: boolean;
  confidence: number;
}

export interface RepositoryHistoryRecordDTO {
  recordSchemaVersion: typeof HISTORY_RECORD_SCHEMA_VERSION;
  id: string;
  repository: RepositoryRecordIdentityDTO;
  /** The report's analysis timestamp, not the storage write time. */
  capturedAt: string;
  overallScore: number | null;
  scoreLabel: ScoreLabel;
  coverage: number;
  confidence: number;
  factors: RepositoryHistoryFactorDTO[];
  scoringModelVersion: string;
  reportSchemaVersion: string;
}

export interface RepositoryHistoryQueryDTO {
  limit?: number;
  from?: string;
  to?: string;
}

export interface RepositoryHistoryResponseDTO {
  schemaVersion: typeof HISTORY_SCHEMA_VERSION;
  repository: {
    fullName: string;
    htmlUrl: string | null;
  };
  /** Chronological (oldest first), already limited. */
  records: RepositoryHistoryRecordDTO[];
  /** Number of matching records before the limit was applied. */
  total: number;
  limit: number;
  from: string | null;
  to: string | null;
  warnings: string[];
}

/** On-disk envelope. Not returned by the API. */
export interface RepositoryHistoryFileDTO {
  schemaVersion: typeof HISTORY_SCHEMA_VERSION;
  repository: RepositoryRecordIdentityDTO;
  updatedAt: string;
  records: RepositoryHistoryRecordDTO[];
}
