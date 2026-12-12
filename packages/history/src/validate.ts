/**
 * Runtime validators for persisted history records.
 *
 * Records are validated on every read. Invalid records are dropped rather than
 * trusted, so a partial write or manual edit cannot poison the API response.
 */

import type {
  RepositoryHistoryFileDTO,
  RepositoryHistoryRecordDTO,
} from "@repopulse/shared";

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

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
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

function isNullableNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

function isIsoDateString(value: unknown): value is string {
  return isString(value) && Number.isFinite(Date.parse(value));
}

export function isRepositoryRecordIdentity(
  value: unknown,
): value is { id: number; name: string; fullName: string; htmlUrl: string } {
  if (!isRecord(value)) return false;
  return (
    isFiniteNumber(value.id) &&
    isString(value.name) &&
    isString(value.fullName) &&
    isString(value.htmlUrl)
  );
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

export function isRepositoryHistoryRecord(
  value: unknown,
): value is RepositoryHistoryRecordDTO {
  if (!isRecord(value)) return false;
  return (
    isString(value.recordSchemaVersion) &&
    isString(value.id) &&
    isRepositoryRecordIdentity(value.repository) &&
    isIsoDateString(value.capturedAt) &&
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

export function isRepositoryHistoryFile(
  value: unknown,
): value is RepositoryHistoryFileDTO {
  if (!isRecord(value)) return false;
  return (
    isString(value.schemaVersion) &&
    isRepositoryRecordIdentity(value.repository) &&
    isIsoDateString(value.updatedAt) &&
    Array.isArray(value.records)
  );
}
