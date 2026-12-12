/**
 * Configurable observation windows for the deterministic metric extractor.
 *
 * All values are whole days. The defaults are part of scoring model `1.0.0`
 * and are documented in `docs/scoring-model.md`.
 */
export interface MetricOptions {
  /**
   * Timestamp in milliseconds used as "now" for relative ages. When omitted,
   * the snapshot's own `analyzedAt` timestamp is used so scoring the same
   * snapshot twice always produces the same result.
   */
  now?: number;
  /** Window for the recent-commit frequency signal. Default: 30 days. */
  recentWindowDays?: number;
  /** Window for the mid-term activity signal. Default: 90 days. */
  midWindowDays?: number;
  /** Window used to describe long-term commit history coverage. Default: 365. */
  longWindowDays?: number;
  /** Window for the commit-consistency signal. Default: 84 days (12 weeks). */
  consistencyWindowDays?: number;
  /** Age after which maintenance is described as stale. Default: 180 days. */
  staleAfterDays?: number;
}

export interface ResolvedMetricOptions {
  recentWindowDays: number;
  midWindowDays: number;
  longWindowDays: number;
  consistencyWindowDays: number;
  staleAfterDays: number;
}

export const DEFAULT_METRIC_OPTIONS: ResolvedMetricOptions = {
  recentWindowDays: 30,
  midWindowDays: 90,
  longWindowDays: 365,
  consistencyWindowDays: 84,
  staleAfterDays: 180,
};

function positiveInt(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isInteger(value) || value < 1) {
    return fallback;
  }
  return value;
}

/** Resolve metric options, falling back to documented defaults. */
export function resolveMetricOptions(
  options: MetricOptions = {},
): ResolvedMetricOptions {
  return {
    recentWindowDays: positiveInt(
      options.recentWindowDays,
      DEFAULT_METRIC_OPTIONS.recentWindowDays,
    ),
    midWindowDays: positiveInt(
      options.midWindowDays,
      DEFAULT_METRIC_OPTIONS.midWindowDays,
    ),
    longWindowDays: positiveInt(
      options.longWindowDays,
      DEFAULT_METRIC_OPTIONS.longWindowDays,
    ),
    consistencyWindowDays: positiveInt(
      options.consistencyWindowDays,
      DEFAULT_METRIC_OPTIONS.consistencyWindowDays,
    ),
    staleAfterDays: positiveInt(
      options.staleAfterDays,
      DEFAULT_METRIC_OPTIONS.staleAfterDays,
    ),
  };
}
