/**
 * Multi-repository comparison.
 *
 * This module composes existing `RepositoryIntelligenceReportDTO` values. It
 * never introduces a new score, weight, or label rule. Ranking is derived only
 * from the server-produced overall scores and is withheld when scores are not
 * comparable (mixed model versions, insufficient evidence, or fewer than two
 * reliable scores).
 */

import { parseRepositoryInput, type RepositoryRef } from "@repopulse/github";
import {
  COMPARISON_MAX_REPOSITORIES,
  COMPARISON_MIN_REPOSITORIES,
  COMPARISON_SCHEMA_VERSION,
  type RepositoryComparisonDTO,
  type RepositoryComparisonFactorDTO,
  type RepositoryComparisonItemDTO,
  type RepositoryComparisonRankEntryDTO,
  type RepositoryIntelligenceReportDTO,
} from "@repopulse/shared";

export interface ComparisonErrorDescriptor {
  code: string;
  message: string;
}

export interface ComparisonRequestErrorDetails {
  index: number;
  identifier: string;
}

export type ComparisonRequestErrorCode =
  | "invalid_request"
  | "invalid_count"
  | "invalid_repository"
  | "duplicate_repository";

export interface ComparisonValidationError {
  code: ComparisonRequestErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export interface ComparisonValidationResult {
  ok: boolean;
  refs: RepositoryRef[];
  error: ComparisonValidationError | null;
}

export class ComparisonRequestError extends Error {
  readonly code: ComparisonRequestErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(error: ComparisonValidationError) {
    super(error.message);
    this.name = "ComparisonRequestError";
    this.code = error.code;
    this.details = error.details;
  }
}

export interface CompareRepositoriesDependencies {
  score: (ref: RepositoryRef) => Promise<RepositoryIntelligenceReportDTO>;
  /** Maps an upstream failure into a safe, client-facing descriptor. */
  mapError?: (error: unknown) => ComparisonErrorDescriptor;
  /** Called for every successful report; failures are ignored. */
  onReport?: (report: RepositoryIntelligenceReportDTO) => void | Promise<void>;
  concurrency?: number;
  now?: () => Date;
}

interface ResolvedItem {
  requested: string;
  ref: RepositoryRef;
  report: RepositoryIntelligenceReportDTO | null;
  error: ComparisonErrorDescriptor | null;
}

const DEFAULT_CONCURRENCY = 2;

export function validateComparisonRepositories(
  value: unknown,
): ComparisonValidationResult {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      refs: [],
      error: {
        code: "invalid_request",
        message: 'Request body must contain a "repositories" array.',
      },
    };
  }

  if (
    value.length < COMPARISON_MIN_REPOSITORIES ||
    value.length > COMPARISON_MAX_REPOSITORIES
  ) {
    return {
      ok: false,
      refs: [],
      error: {
        code: "invalid_count",
        message: `Provide between ${COMPARISON_MIN_REPOSITORIES} and ${COMPARISON_MAX_REPOSITORIES} repositories.`,
        details: { count: value.length },
      },
    };
  }

  const refs: RepositoryRef[] = [];
  const seen = new Set<string>();

  for (let index = 0; index < value.length; index += 1) {
    const entry = value[index];
    if (typeof entry !== "string") {
      return {
        ok: false,
        refs: [],
        error: {
          code: "invalid_repository",
          message: "Every repository identifier must be a string.",
          details: { index, identifier: null },
        },
      };
    }

    let ref: RepositoryRef;
    try {
      ref = parseRepositoryInput(entry);
    } catch (error) {
      return {
        ok: false,
        refs: [],
        error: {
          code: "invalid_repository",
          message:
            error instanceof Error
              ? error.message
              : "Invalid repository identifier.",
          details: { index, identifier: entry },
        },
      };
    }

    const key = ref.fullName.toLowerCase();
    if (seen.has(key)) {
      return {
        ok: false,
        refs: [],
        error: {
          code: "duplicate_repository",
          message: `Duplicate repository: ${ref.fullName}.`,
          details: { index, identifier: entry },
        },
      };
    }
    seen.add(key);
    refs.push(ref);
  }

  return { ok: true, refs, error: null };
}

function defaultMapError(error: unknown): ComparisonErrorDescriptor {
  return {
    code: "comparison_failed",
    message:
      error instanceof Error && error.message.length > 0
        ? error.message
        : "The repository could not be analyzed.",
  };
}

function toComparisonFactor(
  factor: RepositoryIntelligenceReportDTO["factors"][number],
): RepositoryComparisonFactorDTO {
  return {
    id: factor.id,
    name: factor.name,
    score: factor.score,
    weight: factor.weight,
    available: factor.available,
    confidence: factor.confidence,
  };
}

function itemWarnings(report: RepositoryIntelligenceReportDTO): string[] {
  const warnings: string[] = [];
  if (!report.available || report.overallScore === null) {
    warnings.push("Insufficient evidence for a reliable overall score.");
  } else if (report.scoreLabel === "insufficient") {
    warnings.push(
      "Coverage is below the reliable-score threshold; the numeric score is informational only.",
    );
  } else if (report.coverage < 100) {
    warnings.push(`Evidence coverage is ${report.coverage}%.`);
  }
  return warnings;
}

function buildItem(item: ResolvedItem): RepositoryComparisonItemDTO {
  if (item.report === null) {
    return {
      requested: item.requested,
      status: "error",
      repository: null,
      analyzedAt: null,
      overallScore: null,
      scoreLabel: null,
      coverage: null,
      confidence: null,
      factors: [],
      evidenceAvailable: false,
      scoringModelVersion: null,
      warnings: [],
      limitations: [],
      error: item.error,
      rank: null,
    };
  }

  const report = item.report;
  return {
    requested: item.requested,
    status: "success",
    repository: {
      id: report.repository.id,
      name: report.repository.name,
      fullName: report.repository.fullName,
      htmlUrl: report.repository.htmlUrl,
    },
    analyzedAt: report.analyzedAt,
    overallScore: report.overallScore,
    scoreLabel: report.scoreLabel,
    coverage: report.coverage,
    confidence: report.confidence,
    factors: report.factors.map(toComparisonFactor),
    evidenceAvailable: report.factors.some((factor) => factor.available),
    scoringModelVersion: report.scoringModelVersion,
    warnings: itemWarnings(report),
    limitations: [...report.limitations],
    error: null,
    rank: null,
  };
}

/**
 * Build the comparison response from already-resolved items. Pure: the caller
 * (or `compareRepositories`) owns scoring and error mapping.
 */
export function buildComparison(
  items: readonly {
    requested: string;
    report: RepositoryIntelligenceReportDTO | null;
    error: ComparisonErrorDescriptor | null;
  }[],
  comparisonAt: string,
): RepositoryComparisonDTO {
  const built = items.map((item) =>
    buildItem({
      requested: item.requested,
      ref: parseRepositoryInput(item.requested),
      report: item.report,
      error: item.error,
    }),
  );

  const successes = built.filter((item) => item.status === "success");
  const failures = built.length - successes.length;

  const modelVersions = [
    ...new Set(
      successes
        .map((item) => item.scoringModelVersion)
        .filter((version): version is string => version !== null),
    ),
  ].sort();

  const reliable = successes.filter(
    (item) =>
      item.overallScore !== null &&
      item.scoreLabel !== null &&
      item.scoreLabel !== "insufficient",
  );

  const singleModelVersion = modelVersions.length === 1;
  const comparable = singleModelVersion && reliable.length >= 2;
  const warnings = new Set<string>();
  let incompatibilityReason: string | null = null;

  if (modelVersions.length > 1) {
    incompatibilityReason = `Scores use different scoring model versions (${modelVersions.join(", ")}) and are not directly comparable.`;
    warnings.add(incompatibilityReason);
  }

  const ranking: RepositoryComparisonRankEntryDTO[] = [];
  if (comparable) {
    const ordered = [...reliable].sort(
      (a, b) => (b.overallScore ?? 0) - (a.overallScore ?? 0),
    );
    let previousScore: number | null = null;
    let previousRank = 0;

    ordered.forEach((item, index) => {
      const score = item.overallScore ?? 0;
      const rank =
        previousScore !== null && score === previousScore
          ? previousRank
          : index + 1;
      previousScore = score;
      previousRank = rank;

      const target = built.find((candidate) => candidate === item);
      if (target !== undefined) target.rank = rank;
      if (item.repository !== null) {
        ranking.push({
          fullName: item.repository.fullName,
          overallScore: score,
          rank,
        });
      }
    });
  }

  if (failures > 0 && successes.length > 0) {
    warnings.add(
      `${failures} of ${built.length} repositories could not be analyzed.`,
    );
  } else if (failures > 0 && successes.length === 0) {
    warnings.add("No repositories could be analyzed.");
  }

  if (
    successes.length >= 2 &&
    reliable.length < successes.length &&
    modelVersions.length <= 1
  ) {
    warnings.add(
      `${successes.length - reliable.length} repository score(s) were not ranked because evidence or coverage was insufficient.`,
    );
  }

  if (successes.length >= 2 && !comparable && modelVersions.length <= 1) {
    warnings.add(
      "At least two reliable scores are required to produce a ranking.",
    );
  }

  const coverages = successes
    .map((item) => item.coverage)
    .filter((coverage): coverage is number => coverage !== null);
  if (coverages.length >= 2) {
    const gap = Math.max(...coverages) - Math.min(...coverages);
    if (gap >= 25) {
      warnings.add(
        `Evidence coverage differs by ${gap} points across repositories; compare scores cautiously.`,
      );
    }
  }

  return {
    schemaVersion: COMPARISON_SCHEMA_VERSION,
    comparisonAt,
    scoringModelVersions: modelVersions,
    comparable,
    incompatibilityReason,
    items: built,
    ranking,
    warnings: [...warnings],
  };
}

/**
 * Validate, score (bounded concurrency), and compare repository identifiers.
 *
 * Throws `ComparisonRequestError` for invalid/duplicate input; upstream
 * failures become per-item errors so successful results are preserved.
 */
export async function compareRepositories(
  repositories: readonly string[],
  deps: CompareRepositoriesDependencies,
): Promise<RepositoryComparisonDTO> {
  const validation = validateComparisonRepositories(repositories);
  if (!validation.ok || validation.error !== null) {
    throw new ComparisonRequestError(
      validation.error ?? {
        code: "invalid_request",
        message: "Invalid comparison request.",
      },
    );
  }

  const mapError = deps.mapError ?? defaultMapError;
  const concurrency = Math.max(
    1,
    Math.min(
      deps.concurrency ?? DEFAULT_CONCURRENCY,
      validation.refs.length,
    ),
  );

  const resolved: ResolvedItem[] = new Array(validation.refs.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= validation.refs.length) return;

      const ref = validation.refs[index];
      const requested = repositories[index];
      if (ref === undefined || requested === undefined) return;

      try {
        const report = await deps.score(ref);
        resolved[index] = {
          requested,
          ref,
          report,
          error: null,
        };
        if (deps.onReport !== undefined) {
          try {
            await deps.onReport(report);
          } catch {
            // History persistence is best effort and must not fail comparison.
          }
        }
      } catch (error) {
        resolved[index] = {
          requested,
          ref,
          report: null,
          error: mapError(error),
        };
      }
    }
  }

  await Promise.all(
    Array.from({ length: concurrency }, () => worker()),
  );

  const now = deps.now ?? (() => new Date());
  return buildComparison(
    resolved.map((item) => ({
      requested: item.requested,
      report: item.report,
      error: item.error,
    })),
    now().toISOString(),
  );
}
