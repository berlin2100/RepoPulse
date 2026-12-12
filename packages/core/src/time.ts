export const DAY_MS = 86_400_000;

/** Parse an ISO timestamp, returning `null` for missing or invalid values. */
export function parseTimestamp(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Whole days between two timestamps, clamped at zero. */
export function daysBetween(laterMs: number, earlierMs: number): number {
  return Math.max(0, (laterMs - earlierMs) / DAY_MS);
}

/** Round to two decimal places using a single deterministic rule. */
export function roundTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
