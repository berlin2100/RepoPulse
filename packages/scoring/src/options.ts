import { parseBoundedInt } from "@repopulse/shared";
import type { MetricOptions } from "@repopulse/core";

export type ScoringEnv = Readonly<Record<string, string | undefined>>;

/**
 * Read scoring observation windows from environment variables.
 *
 * Every variable is optional and falls back to the documented model default.
 * Invalid values are ignored rather than crashing the process.
 */
export function scoringOptionsFromEnv(env: ScoringEnv): MetricOptions {
  return {
    recentWindowDays: parseBoundedInt(
      env.SCORING_RECENT_WINDOW_DAYS,
      30,
      1,
      3650,
    ),
    midWindowDays: parseBoundedInt(
      env.SCORING_MID_WINDOW_DAYS,
      90,
      1,
      3650,
    ),
    longWindowDays: parseBoundedInt(
      env.SCORING_LONG_WINDOW_DAYS,
      365,
      1,
      36500,
    ),
    consistencyWindowDays: parseBoundedInt(
      env.SCORING_CONSISTENCY_WINDOW_DAYS,
      84,
      7,
      3650,
    ),
    staleAfterDays: parseBoundedInt(
      env.SCORING_STALE_AFTER_DAYS,
      180,
      1,
      36500,
    ),
  };
}
