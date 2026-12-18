/**
 * Normalized repository snapshot DTOs.
 *
 * These types are the public data contract shared by the API, CLI, and web UI.
 * GitHub fields that can legitimately be absent are represented as `null`
 * instead of being fabricated. Lists default to empty arrays only when the
 * upstream response is a valid empty collection.
 */

export const SNAPSHOT_SCHEMA_VERSION = "1.0" as const;

export interface RepositoryLicenseDTO {
  key: string;
  name: string;
  spdxId: string | null;
  url: string | null;
}

export interface RepositoryDTO {
  id: number;
  name: string;
  fullName: string;
  description: string | null;
  htmlUrl: string;
  homepage: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  pushedAt: string | null;
  defaultBranch: string | null;
  stargazersCount: number | null;
  watchersCount: number | null;
  forksCount: number | null;
  openIssuesCount: number | null;
  /** Repository size reported by GitHub, in kilobytes. */
  sizeKb: number | null;
  visibility: string | null;
  archived: boolean | null;
  disabled: boolean | null;
  license: RepositoryLicenseDTO | null;
  topics: string[];
}

export interface LanguageDTO {
  name: string;
  bytes: number;
  /** Share of total language bytes, rounded to two decimals. */
  percentage: number;
}

export interface LanguageStatsDTO {
  totalBytes: number;
  mainLanguage: string | null;
  languages: LanguageDTO[];
}

export interface CommitActorDTO {
  name: string | null;
  email: string | null;
  login: string | null;
  avatarUrl: string | null;
}

export interface CommitDTO {
  sha: string;
  message: string;
  author: CommitActorDTO;
  committer: CommitActorDTO;
  /** Committer date when available, otherwise author date, ISO 8601. */
  date: string | null;
  /** GitHub API resource URL. */
  url: string | null;
  /** Human-facing GitHub URL. */
  htmlUrl: string | null;
}

export interface ContributorDTO {
  username: string;
  profileUrl: string | null;
  contributions: number;
  avatarUrl: string | null;
  type: string | null;
}

export type FileTreeEntryType = "blob" | "tree" | "commit" | "unknown";

export interface FileTreeEntryDTO {
  path: string;
  type: FileTreeEntryType;
  size: number | null;
  sha: string;
  url: string | null;
}

export interface FileTreeDTO {
  sha: string | null;
  entries: FileTreeEntryDTO[];
  count: number;
  /** True when GitHub truncated the tree or the local entry cap was reached. */
  truncated: boolean;
  truncatedReason: "github" | "entry_limit" | null;
}

export interface NameEvidenceDTO {
  present: boolean;
  files: string[];
}

export interface ProjectIndicatorsDTO {
  readme: NameEvidenceDTO;
  license: NameEvidenceDTO;
  packageJson: boolean;
  tsconfig: boolean;
  testDirectories: string[];
  githubActions: NameEvidenceDTO & { workflowFiles: string[] };
  configFiles: string[];
}

export interface CollectionWarningDTO {
  code: string;
  message: string;
}

export interface SnapshotSourceDTO {
  provider: "github";
  apiBaseUrl: string;
  apiVersion: string;
}

export interface RepositorySnapshotDTO {
  schemaVersion: typeof SNAPSHOT_SCHEMA_VERSION;
  analyzedAt: string;
  source: SnapshotSourceDTO;
  repository: RepositoryDTO;
  languages: LanguageStatsDTO;
  commits: CommitDTO[];
  contributors: ContributorDTO[];
  fileTree: FileTreeDTO;
  indicators: ProjectIndicatorsDTO;
  collectionWarnings: CollectionWarningDTO[];
}

/* ------------------------------------------------------------------------- */
/* Phase 2: repository intelligence and deterministic scoring contracts.      */
/* ------------------------------------------------------------------------- */

export const INTELLIGENCE_SCHEMA_VERSION = "1.0" as const;
export const SCORING_MODEL_VERSION = "1.0.0" as const;
export const SCORING_MODEL_NAME = "RepoPulse Repository Health Model" as const;

export type ScoreFactorId =
  | "developmentActivity"
  | "maintenance"
  | "documentation"
  | "testingAndCi"
  | "developerCommunity";

export type ScoreLabel =
  | "excellent"
  | "good"
  | "fair"
  | "needs-improvement"
  | "at-risk"
  | "insufficient";

export type RecommendationPriority =
  | "critical"
  | "high"
  | "medium"
  | "low"
  | "informational";

export type ScoreEvidenceStatus =
  | "present"
  | "missing"
  | "partial"
  | "unavailable"
  | "informational";

/**
 * One observable signal behind a factor score.
 *
 * `weight` is a sub-weight within its factor on a 0-100 scale. Informational
 * evidence has weight 0 and never affects the score.
 */
export interface ScoreEvidenceDTO {
  id: string;
  label: string;
  source: string;
  status: ScoreEvidenceStatus;
  weight: number;
  value: string | number | boolean | null;
  explanation: string;
}

/**
 * One weighted factor of the health model.
 *
 * `weight` is the factor's share of the overall model on a 0-1 scale. When
 * `available` is false the factor is excluded from the weighted denominator.
 */
export interface FactorScoreDTO {
  id: ScoreFactorId;
  name: string;
  score: number;
  weight: number;
  available: boolean;
  confidence: number;
  evidence: ScoreEvidenceDTO[];
  strengths: string[];
  weaknesses: string[];
  explanation: string;
}

export type RecommendationSeverity = "info" | "low" | "medium" | "high";

export interface ScoreRecommendationDTO {
  id: string;
  priority: RecommendationPriority;
  /** Stable category used for grouping and prioritization rules. */
  category: string;
  title: string;
  description: string;
  reason: string;
  evidence: string[];
  /** Optional qualitative severity for UI prioritization (additive). */
  severity?: RecommendationSeverity;
  /** Optional machine-readable evidence identifiers (additive). */
  evidenceIds?: string[];
  /** Optional deterministic ordering key (lower sorts first, additive). */
  priorityRank?: number;
}

export type CodeQualityObservationStatus =
  | ScoreEvidenceStatus
  | "not_applicable";

export interface CodeQualityObservationDTO {
  id: string;
  label: string;
  status: CodeQualityObservationStatus;
  value: string | number | boolean | null;
  explanation: string;
}

export interface CodeQualityLanguageSummaryDTO {
  available: boolean;
  mainLanguage: string | null;
  totalBytes: number;
  topLanguages: Array<{ name: string; percentage: number }>;
  note: string;
}

export interface CodeQualityObservationsDTO {
  /** Always "1.0" for this extension field. */
  version: "1.0";
  generatedAt: string;
  summary: string;
  languageSummary: CodeQualityLanguageSummaryDTO;
  structure: CodeQualityObservationDTO[];
  tooling: CodeQualityObservationDTO[];
  maintainabilitySignals: CodeQualityObservationDTO[];
  limitations: string[];
}

export type RepositoryRiskLevel = "low" | "moderate" | "high" | "unknown";
export type RepositoryRiskDataAvailability =
  | "sufficient"
  | "partial"
  | "unavailable";

export interface RepositoryRiskItemDTO {
  id: string;
  category: string;
  level: RepositoryRiskLevel;
  title: string;
  rationale: string[];
  evidence: ScoreEvidenceDTO[];
  confidence: number;
  dataAvailability: RepositoryRiskDataAvailability;
  /** True when the signal is inferred rather than directly verified. */
  inferred: boolean;
}

export interface RepositoryRiskAssessmentDTO {
  /** Always "1.0" for this extension field. */
  version: "1.0";
  generatedAt: string;
  summary: string;
  risks: RepositoryRiskItemDTO[];
  warnings: string[];
}

export interface RepositoryIdentityDTO {
  id: number;
  name: string;
  fullName: string;
  htmlUrl: string;
  description: string | null;
  mainLanguage: string | null;
  stars: number | null;
  forks: number | null;
}

export interface ScoringMetadataDTO {
  modelName: string;
  scoringModelVersion: string;
  generatedAt: string;
  totalWeight: number;
  supportedWeight: number;
  observationWindowDays: number;
  documentation: string;
  dataCoverageNotes: string[];
}

/**
 * The score portion of the report. `overallScore` is `null` when no factor had
 * sufficient evidence; consumers must not render that as a zero score.
 */
export interface RepositoryHealthScoreDTO {
  available: boolean;
  overallScore: number | null;
  scoreLabel: ScoreLabel;
  coverage: number;
  confidence: number;
  factors: FactorScoreDTO[];
  recommendations: ScoreRecommendationDTO[];
  strengths: string[];
  weaknesses: string[];
}

export interface RepositoryIntelligenceReportDTO
  extends RepositoryHealthScoreDTO {
  schemaVersion: typeof INTELLIGENCE_SCHEMA_VERSION;
  scoringModelVersion: typeof SCORING_MODEL_VERSION;
  analyzedAt: string;
  repository: RepositoryIdentityDTO;
  limitations: string[];
  metadata: ScoringMetadataDTO;
  /** Optional Phase 5.1 code-quality observations (additive). */
  codeQuality?: CodeQualityObservationsDTO;
  /** Optional Phase 5.1 repository risk assessment (additive). */
  risks?: RepositoryRiskAssessmentDTO;
}
