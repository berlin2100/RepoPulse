export const PROJECT_NAME = "RepoPulse";
export const PROJECT_VERSION = "0.5.0";
export const PROJECT_DESCRIPTION =
  "GitHub Repository Intelligence & Analytics Platform";

/** Current delivery phase. */
export const CURRENT_PHASE = 4;

export { parseBoundedInt, parsePort } from "./env";
export { redactSecrets } from "./redact";
export {
  COMPARISON_MAX_REPOSITORIES,
  COMPARISON_MIN_REPOSITORIES,
  COMPARISON_SCHEMA_VERSION,
  type ComparisonItemStatus,
  type RepositoryComparisonDTO,
  type RepositoryComparisonErrorDTO,
  type RepositoryComparisonFactorDTO,
  type RepositoryComparisonItemDTO,
  type RepositoryComparisonRankEntryDTO,
  type RepositoryComparisonRequestDTO,
  type RepositoryRecordIdentityDTO,
} from "./comparison";
export {
  HISTORY_DEFAULT_LIMIT,
  HISTORY_MAX_LIMIT,
  HISTORY_MAX_RECORDS,
  HISTORY_RECORD_SCHEMA_VERSION,
  HISTORY_SCHEMA_VERSION,
  type RepositoryHistoryFactorDTO,
  type RepositoryHistoryFileDTO,
  type RepositoryHistoryQueryDTO,
  type RepositoryHistoryRecordDTO,
  type RepositoryHistoryResponseDTO,
} from "./history";
export {
  INTELLIGENCE_SCHEMA_VERSION,
  SCORING_MODEL_NAME,
  SCORING_MODEL_VERSION,
  SNAPSHOT_SCHEMA_VERSION,
  type CollectionWarningDTO,
  type CommitActorDTO,
  type CommitDTO,
  type ContributorDTO,
  type FactorScoreDTO,
  type FileTreeDTO,
  type FileTreeEntryDTO,
  type FileTreeEntryType,
  type LanguageDTO,
  type LanguageStatsDTO,
  type NameEvidenceDTO,
  type ProjectIndicatorsDTO,
  type RecommendationPriority,
  type RepositoryDTO,
  type RepositoryHealthScoreDTO,
  type RepositoryIdentityDTO,
  type RepositoryIntelligenceReportDTO,
  type RepositoryLicenseDTO,
  type RepositorySnapshotDTO,
  type ScoreEvidenceDTO,
  type ScoreEvidenceStatus,
  type ScoreFactorId,
  type ScoreLabel,
  type ScoreRecommendationDTO,
  type ScoringMetadataDTO,
  type SnapshotSourceDTO,
} from "./dto";
