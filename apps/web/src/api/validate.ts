/**
 * Runtime validators for API response payloads.
 *
 * The browser must never trust TypeScript type assertions on data that came
 * over the network. These guards check the documented DTO shape (and the
 * essential nested structures) before the dashboard renders anything.
 *
 * They intentionally validate the contract only. They do not re-implement the
 * server's scoring model, weights, or label derivation.
 */

import type {
  DependencyDeclarationDTO,
  DependencyDiagnosticDTO,
  DependencyEcosystemSummaryDTO,
  DependencyIntelligenceDTO,
  DependencyManifestDTO,
  RepositoryComparisonDTO,
  RepositoryComparisonFactorDTO,
  RepositoryComparisonItemDTO,
  RepositoryHistoryRecordDTO,
  RepositoryHistoryResponseDTO,
  RepositoryIntelligenceReportDTO,
  RepositorySnapshotDTO,
  RepositoryTrendsDTO,
} from "@repopulse/shared";
import {
  DEPENDENCY_ECOSYSTEM_ORDER,
  DEPENDENCY_GROUP_ORDER,
  DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION,
  DEPENDENCY_INVENTORY_STATUSES,
  DEPENDENCY_MANIFEST_ANALYSIS_STATUSES,
  DEPENDENCY_MAX_BLOB_SHA_LENGTH,
  DEPENDENCY_MAX_CONSTRAINT_LENGTH,
  DEPENDENCY_MAX_DECLARATIONS_PER_MANIFEST,
  DEPENDENCY_MAX_DIAGNOSTIC_CODE_LENGTH,
  DEPENDENCY_MAX_DIAGNOSTIC_MESSAGE_LENGTH,
  DEPENDENCY_MAX_DIAGNOSTICS_PER_MANIFEST,
  DEPENDENCY_MAX_ECOSYSTEMS,
  DEPENDENCY_MAX_FORMAT_LENGTH,
  DEPENDENCY_MAX_LIMITATION_LENGTH,
  DEPENDENCY_MAX_LIMITATIONS,
  DEPENDENCY_MAX_MANIFESTS,
  DEPENDENCY_MAX_NAME_LENGTH,
  DEPENDENCY_MAX_PACKAGE_ROOT_LENGTH,
  DEPENDENCY_MAX_PATH_LENGTH,
  DEPENDENCY_MAX_REASON_LENGTH,
  DEPENDENCY_MAX_TOTAL_DECLARATIONS,
  DEPENDENCY_MAX_WARNINGS,
} from "@repopulse/shared";

type JsonRecord = Record<string, unknown>;

const SCORE_LABELS = new Set([
  "excellent",
  "good",
  "fair",
  "needs-improvement",
  "at-risk",
  "insufficient",
]);

const FACTOR_IDS = new Set([
  "developmentActivity",
  "maintenance",
  "documentation",
  "testingAndCi",
  "developerCommunity",
]);

const EVIDENCE_STATUSES = new Set([
  "present",
  "missing",
  "partial",
  "unavailable",
  "informational",
]);

const PRIORITIES = new Set([
  "critical",
  "high",
  "medium",
  "low",
  "informational",
]);

const RISK_LEVELS = new Set(["low", "moderate", "high", "unknown"]);
const RISK_DATA_AVAILABILITY = new Set(["sufficient", "partial", "unavailable"]);
const CODE_QUALITY_STATUSES = new Set([
  "present",
  "missing",
  "partial",
  "unavailable",
  "informational",
  "not_applicable",
]);

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function isRepositoryIdentity(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isFiniteNumber(value.id) &&
    isString(value.name) &&
    isString(value.fullName) &&
    isString(value.htmlUrl) &&
    isNullableString(value.description) &&
    isNullableString(value.mainLanguage) &&
    isNullableNumber(value.stars) &&
    isNullableNumber(value.forks)
  );
}

function isScoreEvidence(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    isString(value.label) &&
    isString(value.source) &&
    isString(value.status) &&
    EVIDENCE_STATUSES.has(value.status) &&
    isFiniteNumber(value.weight) &&
    (value.value === null ||
      typeof value.value === "string" ||
      typeof value.value === "number" ||
      typeof value.value === "boolean") &&
    isString(value.explanation)
  );
}

function isRiskItem(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    isString(value.category) &&
    isString(value.level) &&
    RISK_LEVELS.has(value.level) &&
    isString(value.title) &&
    Array.isArray(value.rationale) &&
    value.rationale.every(isString) &&
    Array.isArray(value.evidence) &&
    value.evidence.every(isScoreEvidence) &&
    isFiniteNumber(value.confidence) &&
    isString(value.dataAvailability) &&
    RISK_DATA_AVAILABILITY.has(value.dataAvailability) &&
    isBoolean(value.inferred)
  );
}

function isRiskAssessment(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.version) &&
    isString(value.generatedAt) &&
    isString(value.summary) &&
    Array.isArray(value.risks) &&
    value.risks.every(isRiskItem) &&
    Array.isArray(value.warnings) &&
    value.warnings.every(isString)
  );
}

function isCodeQualityObservation(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    isString(value.label) &&
    isString(value.status) &&
    CODE_QUALITY_STATUSES.has(value.status) &&
    (value.value === null ||
      typeof value.value === "string" ||
      typeof value.value === "number" ||
      typeof value.value === "boolean") &&
    isString(value.explanation)
  );
}

function isCodeQualityLanguageSummary(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isBoolean(value.available) &&
    isNullableString(value.mainLanguage) &&
    isFiniteNumber(value.totalBytes) &&
    Array.isArray(value.topLanguages) &&
    value.topLanguages.every((lang: unknown) =>
      isRecord(lang) &&
      isString(lang.name) &&
      isFiniteNumber(lang.percentage)
    ) &&
    isString(value.note)
  );
}

function isCodeQualityObservations(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.version) &&
    isString(value.generatedAt) &&
    isString(value.summary) &&
    isCodeQualityLanguageSummary(value.languageSummary) &&
    Array.isArray(value.structure) &&
    value.structure.every(isCodeQualityObservation) &&
    Array.isArray(value.tooling) &&
    value.tooling.every(isCodeQualityObservation) &&
    Array.isArray(value.maintainabilitySignals) &&
    value.maintainabilitySignals.every(isCodeQualityObservation) &&
    Array.isArray(value.limitations) &&
    value.limitations.every(isString)
  );
}

function isFactorScore(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    FACTOR_IDS.has(value.id) &&
    isString(value.name) &&
    isFiniteNumber(value.score) &&
    isFiniteNumber(value.weight) &&
    isBoolean(value.available) &&
    isFiniteNumber(value.confidence) &&
    Array.isArray(value.evidence) &&
    value.evidence.every(isScoreEvidence) &&
    isStringArray(value.strengths) &&
    isStringArray(value.weaknesses) &&
    isString(value.explanation)
  );
}

function isScoreRecommendation(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    isString(value.priority) &&
    PRIORITIES.has(value.priority) &&
    isString(value.category) &&
    isString(value.title) &&
    isString(value.description) &&
    isString(value.reason) &&
    isStringArray(value.evidence)
  );
}

function isScoringMetadata(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.modelName) &&
    isString(value.scoringModelVersion) &&
    isString(value.generatedAt) &&
    isFiniteNumber(value.totalWeight) &&
    isFiniteNumber(value.supportedWeight) &&
    isFiniteNumber(value.observationWindowDays) &&
    isString(value.documentation) &&
    isStringArray(value.dataCoverageNotes)
  );
}

/**
 * Validate a successful `POST /api/score` payload.
 */
export function isRepositoryIntelligenceReportDTO(
  value: unknown,
): value is RepositoryIntelligenceReportDTO {
  if (!isRecord(value)) return false;
  return (
    isString(value.schemaVersion) &&
    isString(value.scoringModelVersion) &&
    isString(value.analyzedAt) &&
    isRepositoryIdentity(value.repository) &&
    isBoolean(value.available) &&
    isNullableNumber(value.overallScore) &&
    isString(value.scoreLabel) &&
    SCORE_LABELS.has(value.scoreLabel) &&
    isFiniteNumber(value.coverage) &&
    isFiniteNumber(value.confidence) &&
    Array.isArray(value.factors) &&
    value.factors.every(isFactorScore) &&
    Array.isArray(value.recommendations) &&
    value.recommendations.every(isScoreRecommendation) &&
    isStringArray(value.strengths) &&
    isStringArray(value.weaknesses) &&
    isStringArray(value.limitations) &&
    isScoringMetadata(value.metadata) &&
    (value.risks === undefined || isRiskAssessment(value.risks)) &&
    (value.codeQuality === undefined || isCodeQualityObservations(value.codeQuality))
  );
}

/**
 * Validate the `GET /health` payload used by the connectivity indicator.
 */
export function isHealthResponse(
  value: unknown,
): value is { name: string; version: string; phase: number; status: string } {
  if (!isRecord(value)) return false;
  return (
    isString(value.name) &&
    isString(value.version) &&
    isFiniteNumber(value.phase) &&
    isString(value.status)
  );
}

/**
 * Validate the essential, browser-consumed shape of `POST /api/analyze`.
 * The dashboard does not render snapshots directly, but the client still
 * rejects obviously malformed payloads instead of returning them as typed data.
 */
export function isRepositorySnapshotDTO(
  value: unknown,
): value is RepositorySnapshotDTO {
  if (!isRecord(value)) return false;
  if (!isRecord(value.repository)) return false;
  if (!isRecord(value.languages)) return false;
  if (!isRecord(value.fileTree)) return false;
  if (!isRecord(value.indicators)) return false;
  if (!isRecord(value.source)) return false;
  return (
    isString(value.schemaVersion) &&
    isString(value.analyzedAt) &&
    isString(value.source.provider) &&
    isFiniteNumber(value.repository.id) &&
    isString(value.repository.fullName) &&
    isString(value.repository.htmlUrl) &&
    isFiniteNumber(value.languages.totalBytes) &&
    isNullableString(value.languages.mainLanguage) &&
    Array.isArray(value.languages.languages) &&
    Array.isArray(value.commits) &&
    Array.isArray(value.contributors) &&
    isFiniteNumber(value.fileTree.count) &&
    isBoolean(value.fileTree.truncated) &&
    Array.isArray(value.indicators.configFiles) &&
    Array.isArray(value.collectionWarnings)
  );
}

function isRecordIdentity(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isFiniteNumber(value.id) &&
    isString(value.name) &&
    isString(value.fullName) &&
    isString(value.htmlUrl)
  );
}

function isComparisonFactor(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    FACTOR_IDS.has(value.id) &&
    isString(value.name) &&
    isFiniteNumber(value.score) &&
    isFiniteNumber(value.weight) &&
    isBoolean(value.available) &&
    isFiniteNumber(value.confidence)
  );
}

function isComparisonError(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return isString(value.code) && isString(value.message);
}

function isComparisonRankEntry(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.fullName) &&
    isFiniteNumber(value.overallScore) &&
    isFiniteNumber(value.rank)
  );
}

function isComparisonItem(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.status !== "success" && value.status !== "error") return false;
  if (value.repository !== null && !isRecordIdentity(value.repository)) {
    return false;
  }
  if (value.error !== null && !isComparisonError(value.error)) return false;
  return (
    isString(value.requested) &&
    isNullableString(value.analyzedAt) &&
    isNullableNumber(value.overallScore) &&
    (value.scoreLabel === null ||
      (isString(value.scoreLabel) && SCORE_LABELS.has(value.scoreLabel))) &&
    isNullableNumber(value.coverage) &&
    isNullableNumber(value.confidence) &&
    Array.isArray(value.factors) &&
    value.factors.every(isComparisonFactor) &&
    isBoolean(value.evidenceAvailable) &&
    (value.scoringModelVersion === null ||
      isString(value.scoringModelVersion)) &&
    isStringArray(value.warnings) &&
    isStringArray(value.limitations) &&
    (value.rank === null || isFiniteNumber(value.rank))
  );
}

/** Validate a successful `POST /api/compare` payload. */
export function isRepositoryComparisonDTO(
  value: unknown,
): value is RepositoryComparisonDTO {
  if (!isRecord(value)) return false;
  if (!isString(value.schemaVersion)) return false;
  if (!isString(value.comparisonAt)) return false;
  if (!isStringArray(value.scoringModelVersions)) return false;
  if (!isBoolean(value.comparable)) return false;
  if (!isNullableString(value.incompatibilityReason)) return false;
  if (!Array.isArray(value.items) || !value.items.every(isComparisonItem)) {
    return false;
  }
  if (
    !Array.isArray(value.ranking) ||
    !value.ranking.every(isComparisonRankEntry)
  ) {
    return false;
  }
  return isStringArray(value.warnings);
}

function isHistoryFactor(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    FACTOR_IDS.has(value.id) &&
    isFiniteNumber(value.score) &&
    isFiniteNumber(value.weight) &&
    isBoolean(value.available) &&
    isFiniteNumber(value.confidence)
  );
}

function isHistoryRecord(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.recordSchemaVersion) &&
    isString(value.id) &&
    isRecordIdentity(value.repository) &&
    isString(value.capturedAt) &&
    isNullableNumber(value.overallScore) &&
    isString(value.scoreLabel) &&
    SCORE_LABELS.has(value.scoreLabel) &&
    isFiniteNumber(value.coverage) &&
    isFiniteNumber(value.confidence) &&
    Array.isArray(value.factors) &&
    value.factors.every(isHistoryFactor) &&
    isString(value.scoringModelVersion) &&
    isString(value.reportSchemaVersion)
  );
}

/** Validate a successful `GET /api/history/:owner/:repo` payload. */
export function isRepositoryHistoryResponseDTO(
  value: unknown,
): value is RepositoryHistoryResponseDTO {
  if (!isRecord(value)) return false;
  if (!isRecord(value.repository)) return false;
  return (
    isString(value.schemaVersion) &&
    isString(value.repository.fullName) &&
    isNullableString(value.repository.htmlUrl) &&
    Array.isArray(value.records) &&
    value.records.every(isHistoryRecord) &&
    isFiniteNumber(value.total) &&
    isFiniteNumber(value.limit) &&
    isNullableString(value.from) &&
    isNullableString(value.to) &&
    isStringArray(value.warnings)
  );
}

function isTrendDirection(value: unknown): value is "improving" | "declining" | "stable" | "insufficient_data" {
  return (
    value === "improving" ||
    value === "declining" ||
    value === "stable" ||
    value === "insufficient_data"
  );
}

function isTrendDataSufficiency(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isFiniteNumber(value.recordCount) &&
    isFiniteNumber(value.minimumRequired) &&
    isBoolean(value.sufficient) &&
    isStringArray(value.notes)
  );
}

function isOverallScoreTrend(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isTrendDirection(value.direction) &&
    isNullableNumber(value.previousScore) &&
    isNullableNumber(value.latestScore) &&
    isNullableNumber(value.absoluteChange) &&
    isNullableNumber(value.percentChange) &&
    isNullableString(value.previousCapturedAt) &&
    isNullableString(value.latestCapturedAt) &&
    isStringArray(value.scoringModelVersions) &&
    isBoolean(value.modelVersionChanged) &&
    isString(value.explanation) &&
    isTrendDataSufficiency(value.dataSufficiency)
  );
}

function isFactorTrendEntry(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    (value.name === undefined || isNullableString(value.name)) &&
    isTrendDirection(value.direction) &&
    isNullableNumber(value.previousScore) &&
    isNullableNumber(value.latestScore) &&
    isNullableNumber(value.absoluteChange) &&
    isBoolean(value.previousAvailable) &&
    isBoolean(value.latestAvailable) &&
    isNullableNumber(value.previousConfidence) &&
    isNullableNumber(value.latestConfidence) &&
    isString(value.explanation)
  );
}

function isUnavailableTrendSection(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    value.status === "unavailable_from_stored_history" &&
    isString(value.reason)
  );
}

/** Validate a successful `GET /api/trends/:owner/:repo` payload. */
export function isRepositoryTrendsDTO(
  value: unknown,
): value is RepositoryTrendsDTO {
  if (!isRecord(value)) return false;
  if (!isRecord(value.repository)) return false;
  return (
    isString(value.schemaVersion) &&
    isString(value.computedAt) &&
    isString(value.repository.fullName) &&
    isNullableString(value.repository.htmlUrl) &&
    isOverallScoreTrend(value.overall) &&
    Array.isArray(value.factors) &&
    value.factors.every(isFactorTrendEntry) &&
    isUnavailableTrendSection(value.risks) &&
    isUnavailableTrendSection(value.codeQuality) &&
    isStringArray(value.warnings)
  );
}

const DEPENDENCY_ECOSYSTEM_SET: ReadonlySet<string> = new Set(
  DEPENDENCY_ECOSYSTEM_ORDER,
);
const DEPENDENCY_GROUP_SET: ReadonlySet<string> = new Set(
  DEPENDENCY_GROUP_ORDER,
);
const DEPENDENCY_INVENTORY_STATUS_SET: ReadonlySet<string> = new Set(
  DEPENDENCY_INVENTORY_STATUSES,
);
const DEPENDENCY_ANALYSIS_STATUS_SET: ReadonlySet<string> = new Set(
  DEPENDENCY_MANIFEST_ANALYSIS_STATUSES,
);
const DEPENDENCY_TRUNCATION_REASONS: ReadonlySet<string> = new Set([
  "github",
  "entry_limit",
]);

function isNonNegativeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  );
}

function isNullableNonNegativeInteger(value: unknown): value is number | null {
  return value === null || isNonNegativeInteger(value);
}

function isBoundedString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length <= maxLength;
}

function isNonEmptyBoundedString(
  value: unknown,
  maxLength: number,
): value is string {
  return isBoundedString(value, maxLength) && value.length > 0;
}

function isNullableBoundedString(
  value: unknown,
  maxLength: number,
): value is string | null {
  return value === null || isBoundedString(value, maxLength);
}

function isDependencyEcosystemId(value: unknown): boolean {
  return typeof value === "string" && DEPENDENCY_ECOSYSTEM_SET.has(value);
}

function isDependencyDiagnostic(
  value: unknown,
): value is DependencyDiagnosticDTO {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyBoundedString(value.code, DEPENDENCY_MAX_DIAGNOSTIC_CODE_LENGTH) &&
    isBoundedString(value.message, DEPENDENCY_MAX_DIAGNOSTIC_MESSAGE_LENGTH) &&
    (value.manifestPath === null ||
      isBoundedString(value.manifestPath, DEPENDENCY_MAX_PATH_LENGTH))
  );
}

function isDependencyDeclaration(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyBoundedString(value.name, DEPENDENCY_MAX_NAME_LENGTH) &&
    isDependencyEcosystemId(value.ecosystem) &&
    isNonEmptyBoundedString(value.manifestPath, DEPENDENCY_MAX_PATH_LENGTH) &&
    isBoundedString(value.packageRoot, DEPENDENCY_MAX_PACKAGE_ROOT_LENGTH) &&
    typeof value.group === "string" &&
    DEPENDENCY_GROUP_SET.has(value.group) &&
    isNullableBoundedString(value.constraint, DEPENDENCY_MAX_CONSTRAINT_LENGTH)
  );
}

function isDependencyManifest(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.detection !== "detected") return false;
  if (!isNonEmptyBoundedString(value.path, DEPENDENCY_MAX_PATH_LENGTH)) {
    return false;
  }
  if (!isBoundedString(value.packageRoot, DEPENDENCY_MAX_PACKAGE_ROOT_LENGTH)) {
    return false;
  }
  if (!isDependencyEcosystemId(value.ecosystem)) return false;
  if (
    value.format !== null &&
    !isNonEmptyBoundedString(value.format, DEPENDENCY_MAX_FORMAT_LENGTH)
  ) {
    return false;
  }
  if (!isNonEmptyBoundedString(value.blobSha, DEPENDENCY_MAX_BLOB_SHA_LENGTH)) {
    return false;
  }
  if (value.sizeBytes !== null && !isNonNegativeInteger(value.sizeBytes)) {
    return false;
  }
  if (
    typeof value.analysisStatus !== "string" ||
    !DEPENDENCY_ANALYSIS_STATUS_SET.has(value.analysisStatus)
  ) {
    return false;
  }
  if (
    value.statusReason !== null &&
    !isBoundedString(value.statusReason, DEPENDENCY_MAX_REASON_LENGTH)
  ) {
    return false;
  }
  if (
    !Array.isArray(value.declarations) ||
    value.declarations.length > DEPENDENCY_MAX_DECLARATIONS_PER_MANIFEST ||
    !value.declarations.every(isDependencyDeclaration)
  ) {
    return false;
  }
  const manifestPath = value.path as string;
  const packageRoot = value.packageRoot as string;
  const ecosystem = value.ecosystem as string;
  for (const declaration of value.declarations as readonly DependencyDeclarationDTO[]) {
    if (
      declaration.manifestPath !== manifestPath ||
      declaration.packageRoot !== packageRoot ||
      declaration.ecosystem !== ecosystem
    ) {
      return false;
    }
  }
  if (
    value.analysisStatus !== "parsed" &&
    value.analysisStatus !== "partial" &&
    value.declarations.length > 0
  ) {
    return false;
  }
  return (
    Array.isArray(value.diagnostics) &&
    value.diagnostics.length <= DEPENDENCY_MAX_DIAGNOSTICS_PER_MANIFEST &&
    value.diagnostics.every(isDependencyDiagnostic)
  );
}

function isDependencyEcosystemSummary(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isDependencyEcosystemId(value.id) &&
    isNonNegativeInteger(value.packageRootCount)
  );
}

function isDependencyInventory(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (
    typeof value.status !== "string" ||
    !DEPENDENCY_INVENTORY_STATUS_SET.has(value.status)
  ) {
    return false;
  }
  if (typeof value.treeTruncated !== "boolean") return false;
  if (
    value.treeTruncatedReason !== null &&
    (typeof value.treeTruncatedReason !== "string" ||
      !DEPENDENCY_TRUNCATION_REASONS.has(value.treeTruncatedReason))
  ) {
    return false;
  }
  if (
    !Array.isArray(value.ecosystems) ||
    value.ecosystems.length > DEPENDENCY_MAX_ECOSYSTEMS ||
    !value.ecosystems.every(isDependencyEcosystemSummary)
  ) {
    return false;
  }
  if (typeof value.isLowerBound !== "boolean") return false;

  if (value.treeTruncated) {
    if (value.treeTruncatedReason === null || value.isLowerBound !== true) {
      return false;
    }
  } else if (value.treeTruncatedReason !== null) {
    return false;
  }

  if (value.status === "unavailable") {
    return (
      value.packageRootCount === null &&
      value.manifestCount === null &&
      value.ecosystems.length === 0
    );
  }
  if (
    !isNonNegativeInteger(value.packageRootCount) ||
    !isNonNegativeInteger(value.manifestCount)
  ) {
    return false;
  }

  const seenEcosystems = new Set<string>();
  for (const ecosystem of value.ecosystems as readonly DependencyEcosystemSummaryDTO[]) {
    if (seenEcosystems.has(ecosystem.id)) return false;
    seenEcosystems.add(ecosystem.id);
  }
  return true;
}

const DEPENDENCY_SUMMARY_COUNT_FIELDS = [
  "parsedManifests",
  "partialManifests",
  "unsupportedManifests",
  "unavailableManifests",
  "tooLargeManifests",
  "invalidManifests",
  "notAnalyzedManifests",
  "observedDeclarations",
] as const;

function isDependencySummary(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return DEPENDENCY_SUMMARY_COUNT_FIELDS.every((field) =>
    isNullableNonNegativeInteger(value[field]),
  );
}

function isDependencySummaryUnavailable(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return DEPENDENCY_SUMMARY_COUNT_FIELDS.every(
    (field) => value[field] === null,
  );
}

function isDependencyRepositoryIdentity(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isFiniteNumber(value.id) &&
    isNonEmptyBoundedString(value.name, 256) &&
    isNonEmptyBoundedString(value.fullName, 512) &&
    isNonEmptyBoundedString(value.htmlUrl, 2_048)
  );
}

/**
 * Validate a successful `POST /api/dependencies` payload against the shared
 * Dependency Intelligence contract, including bounds and cross-field
 * invariants. The validator only checks shape and consistency; it does not
 * derive or infer dependency facts.
 */
export function isDependencyIntelligenceDTO(
  value: unknown,
): value is DependencyIntelligenceDTO {
  if (!isRecord(value)) return false;
  if (value.schemaVersion !== DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION) {
    return false;
  }
  if (
    typeof value.generatedAt !== "string" ||
    value.generatedAt.length === 0 ||
    value.generatedAt.length > 128
  ) {
    return false;
  }
  if (!isDependencyRepositoryIdentity(value.repository)) return false;
  if (!isDependencyInventory(value.inventory)) return false;
  if (!Array.isArray(value.manifests)) return false;
  if (value.manifests.length > DEPENDENCY_MAX_MANIFESTS) return false;
  if (!value.manifests.every(isDependencyManifest)) return false;

  let totalDeclarations = 0;
  for (const manifest of value.manifests as readonly DependencyManifestDTO[]) {
    totalDeclarations += manifest.declarations.length;
    if (totalDeclarations > DEPENDENCY_MAX_TOTAL_DECLARATIONS) return false;
  }
  if (!isDependencySummary(value.summary)) return false;

  const inventory = value.inventory as JsonRecord;
  const manifests = value.manifests as readonly DependencyManifestDTO[];
  const summary = value.summary as Record<string, number | null>;

  if (inventory.status === "unavailable") {
    if (!isDependencySummaryUnavailable(value.summary) || manifests.length !== 0) {
      return false;
    }
  } else {
    const inventoryStatus = inventory.status as string;
    if (inventoryStatus === "present" && manifests.length === 0) {
      return false;
    }
    if (inventoryStatus === "missing" && manifests.length !== 0) {
      return false;
    }

    const packageRoots = new Set<string>();
    const rootsByEcosystem = new Map<string, Set<string>>();
    const statusCounts: Record<string, number> = {
      parsed: 0,
      partial: 0,
      unsupported: 0,
      unavailable: 0,
      too_large: 0,
      invalid: 0,
      not_analyzed: 0,
    };
    let observedDeclarations = 0;

    for (const manifest of manifests) {
      packageRoots.add(manifest.packageRoot);
      let ecosystemRoots = rootsByEcosystem.get(manifest.ecosystem);
      if (ecosystemRoots === undefined) {
        ecosystemRoots = new Set<string>();
        rootsByEcosystem.set(manifest.ecosystem, ecosystemRoots);
      }
      ecosystemRoots.add(manifest.packageRoot);
      statusCounts[manifest.analysisStatus] =
        (statusCounts[manifest.analysisStatus] ?? 0) + 1;
      observedDeclarations += manifest.declarations.length;
    }

    if (
      inventory.manifestCount !== manifests.length ||
      inventory.packageRootCount !== packageRoots.size
    ) {
      return false;
    }
    const ecosystems = inventory.ecosystems as ReadonlyArray<
      DependencyEcosystemSummaryDTO
    >;
    if (ecosystems.length !== rootsByEcosystem.size) return false;
    for (const ecosystem of ecosystems) {
      const expectedRoots = rootsByEcosystem.get(ecosystem.id);
      if (
        expectedRoots === undefined ||
        expectedRoots.size !== ecosystem.packageRootCount
      ) {
        return false;
      }
    }
    if (
      summary.parsedManifests !== statusCounts.parsed ||
      summary.partialManifests !== statusCounts.partial ||
      summary.unsupportedManifests !== statusCounts.unsupported ||
      summary.unavailableManifests !== statusCounts.unavailable ||
      summary.tooLargeManifests !== statusCounts.too_large ||
      summary.invalidManifests !== statusCounts.invalid ||
      summary.notAnalyzedManifests !== statusCounts.not_analyzed ||
      summary.observedDeclarations !== observedDeclarations
    ) {
      return false;
    }
  }

  if (
    !Array.isArray(value.warnings) ||
    value.warnings.length > DEPENDENCY_MAX_WARNINGS ||
    !value.warnings.every(isDependencyDiagnostic)
  ) {
    return false;
  }
  return (
    Array.isArray(value.limitations) &&
    value.limitations.length <= DEPENDENCY_MAX_LIMITATIONS &&
    value.limitations.every((entry) =>
      isBoundedString(entry, DEPENDENCY_MAX_LIMITATION_LENGTH),
    )
  );
}

// Referenced for type-only documentation parity with the shared DTOs.
export type {
  RepositoryComparisonFactorDTO,
  RepositoryComparisonItemDTO,
  RepositoryHistoryRecordDTO,
};
