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
  RepositoryComparisonDTO,
  RepositoryComparisonFactorDTO,
  RepositoryComparisonItemDTO,
  RepositoryHistoryRecordDTO,
  RepositoryHistoryResponseDTO,
  RepositoryIntelligenceReportDTO,
  RepositorySnapshotDTO,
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
    isScoringMetadata(value.metadata)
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

// Referenced for type-only documentation parity with the shared DTOs.
export type {
  RepositoryComparisonFactorDTO,
  RepositoryComparisonItemDTO,
  RepositoryHistoryRecordDTO,
};
