/**
 * Pure presentation helpers for Phase 4 comparison and history UI.
 *
 * These helpers validate form input and summarize server-produced data. They
 * never score repositories, derive labels, or recalculate historical values.
 */

import {
  COMPARISON_MAX_REPOSITORIES,
  COMPARISON_MIN_REPOSITORIES,
  type RepositoryHistoryRecordDTO,
} from "@repopulse/shared";
import { formatTranslation, getTranslations } from "../i18n/translations";
import { formatNumber, roundTwo, validateRepositoryInput } from "./helpers";

export interface ComparisonInputValidation {
  valid: boolean;
  error: string | null;
  /** Normalized `owner/name` identifiers, in the original order. */
  repositories: string[];
  /** Index of the first invalid input, when applicable. */
  errorIndex: number | null;
}

/**
 * Normalize a dashboard input to `owner/name`.
 *
 * Returns `null` for anything the dashboard cannot safely send to the API.
 */
export function normalizeRepositoryIdentifier(input: string): string | null {
  const validation = validateRepositoryInput(input);
  if (!validation.valid) return null;
  if (validation.owner === undefined || validation.name === undefined) {
    return null;
  }
  const name = validation.name.replace(/\.git$/i, "");
  if (name === "") return null;
  return `${validation.owner}/${name}`;
}

export function validateComparisonInputs(
  inputs: readonly string[],
  locale: "fa" | "en" = "en",
): ComparisonInputValidation {
  const t = getTranslations(locale);
  if (
    inputs.length < COMPARISON_MIN_REPOSITORIES ||
    inputs.length > COMPARISON_MAX_REPOSITORIES
  ) {
    return {
      valid: false,
      error: formatTranslation(t.comparison.errors.count, {
        min: COMPARISON_MIN_REPOSITORIES,
        max: COMPARISON_MAX_REPOSITORIES,
      }),
      repositories: [],
      errorIndex: null,
    };
  }

  const repositories: string[] = [];
  const seen = new Set<string>();

  for (let index = 0; index < inputs.length; index += 1) {
    const raw = inputs[index] ?? "";
    if (raw.trim() === "") {
      return {
        valid: false,
        error: t.comparison.errors.emptyField,
        repositories: [],
        errorIndex: index,
      };
    }

    const normalized = normalizeRepositoryIdentifier(raw);
    if (normalized === null) {
      return {
        valid: false,
        error: t.comparison.errors.invalidRepository,
        repositories: [],
        errorIndex: index,
      };
    }

    const key = normalized.toLowerCase();
    if (seen.has(key)) {
      return {
        valid: false,
        error: formatTranslation(t.comparison.errors.duplicate, {
          repository: normalized,
        }),
        repositories: [],
        errorIndex: index,
      };
    }
    seen.add(key);
    repositories.push(normalized);
  }

  return { valid: true, error: null, repositories, errorIndex: null };
}

export interface HistoryPoint {
  capturedAt: string;
  /** `null` scores are never plotted as zero. */
  score: number | null;
  label: string;
  index: number;
}

export function historyPoints(
  records: readonly RepositoryHistoryRecordDTO[],
): HistoryPoint[] {
  return records.map((record, index) => ({
    capturedAt: record.capturedAt,
    score: record.overallScore,
    label: record.scoreLabel,
    index,
  }));
}

export type HistoryChange = "increase" | "decrease" | "same" | "unknown";

export interface HistorySummary {
  /** Last stored record, even when it has no reliable score. */
  current: RepositoryHistoryRecordDTO | null;
  /** Previous record with a numeric score before `current`. */
  previous: RepositoryHistoryRecordDTO | null;
  /** Difference between current and previous numeric scores. */
  delta: number | null;
  change: HistoryChange;
  numericCount: number;
  modelVersions: string[];
  /** True when records span more than one scoring model version. */
  modelMismatch: boolean;
  hasInsufficient: boolean;
}

export function summarizeHistory(
  records: readonly RepositoryHistoryRecordDTO[],
): HistorySummary {
  const current = records.length > 0 ? (records[records.length - 1] ?? null) : null;
  const numeric = records.filter((record) => record.overallScore !== null);
  const currentNumericIndex =
    current !== null && current.overallScore !== null
      ? numeric.indexOf(current)
      : -1;
  const previous =
    currentNumericIndex > 0 ? (numeric[currentNumericIndex - 1] ?? null) : null;

  const currentScore = current?.overallScore ?? null;
  const previousScore = previous?.overallScore ?? null;
  const delta =
    currentScore !== null && previousScore !== null
      ? roundTwo(currentScore - previousScore)
      : null;

  const change: HistoryChange =
    delta === null ? "unknown" : delta > 0 ? "increase" : delta < 0 ? "decrease" : "same";

  const modelVersions = [
    ...new Set(records.map((record) => record.scoringModelVersion)),
  ];

  return {
    current,
    previous,
    delta,
    change,
    numericCount: numeric.length,
    modelVersions,
    modelMismatch: modelVersions.length > 1,
    hasInsufficient: records.some((record) => record.overallScore === null),
  };
}

/** Format a signed score delta without inventing precision. */
export function formatScoreDelta(delta: number): string {
  if (delta === 0) return "0";
  const absolute = formatNumber(Math.abs(delta));
  return delta > 0 ? `+${absolute}` : `-${absolute}`;
}
