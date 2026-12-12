/**
 * Parse a TCP port from an environment variable.
 *
 * Returns the fallback when the input is missing, empty, non-numeric, or
 * outside the valid 1-65535 range. This keeps configuration errors from
 * crashing the process at startup while still failing safe.
 */
export function parsePort(
  value: string | undefined,
  fallback: number,
): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    return fallback;
  }

  return parsed;
}

/**
 * Parse an environment variable into a bounded integer.
 *
 * Returns the fallback when the value is missing, empty, non-integer, or
 * outside the inclusive range. Used for timeouts, cache TTLs, and collection
 * limits so malformed configuration fails safe.
 */
export function parseBoundedInt(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return fallback;
  }

  return parsed;
}
