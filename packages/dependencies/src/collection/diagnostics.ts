import {
  DEPENDENCY_MAX_DIAGNOSTIC_CODE_LENGTH,
  DEPENDENCY_MAX_DIAGNOSTIC_MESSAGE_LENGTH,
  DEPENDENCY_MAX_PATH_LENGTH,
  type DependencyDiagnosticDTO,
} from "@repopulse/shared";

import { compareCodepoints, truncateToLength } from "../sanitize";

/** Build a bounded diagnostic without echoing raw manifest content. */
export function makeCollectionDiagnostic(
  code: string,
  message: string,
  manifestPath: string | null,
): DependencyDiagnosticDTO {
  return {
    code: truncateToLength(code, DEPENDENCY_MAX_DIAGNOSTIC_CODE_LENGTH),
    message: truncateToLength(
      message,
      DEPENDENCY_MAX_DIAGNOSTIC_MESSAGE_LENGTH,
    ),
    manifestPath:
      manifestPath === null
        ? null
        : truncateToLength(manifestPath, DEPENDENCY_MAX_PATH_LENGTH),
  };
}

/** Deterministic diagnostic ordering: path (null first), code, message. */
export function compareDiagnostics(
  left: DependencyDiagnosticDTO,
  right: DependencyDiagnosticDTO,
): number {
  if (left.manifestPath !== right.manifestPath) {
    if (left.manifestPath === null) return -1;
    if (right.manifestPath === null) return 1;
    return compareCodepoints(left.manifestPath, right.manifestPath);
  }

  const codeDiff = compareCodepoints(left.code, right.code);
  if (codeDiff !== 0) return codeDiff;

  return compareCodepoints(left.message, right.message);
}

/**
 * Sort, deduplicate, and bound a diagnostic list. When the bound is exceeded,
 * the last retained slot carries a stable `warning_limit_reached` diagnostic.
 */
export function sortAndBoundDiagnostics(
  diagnostics: DependencyDiagnosticDTO[],
  max: number,
): DependencyDiagnosticDTO[] {
  const sorted = [...diagnostics].sort(compareDiagnostics);
  const deduped: DependencyDiagnosticDTO[] = [];
  const seen = new Set<string>();

  for (const diagnostic of sorted) {
    const key = `${diagnostic.manifestPath ?? ""}\u0000${diagnostic.code}\u0000${diagnostic.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(diagnostic);
  }

  if (deduped.length <= max) return deduped;

  const bounded = deduped.slice(0, max);
  bounded[bounded.length - 1] = makeCollectionDiagnostic(
    "warning_limit_reached",
    "Additional warnings were omitted because the warning limit was reached.",
    null,
  );
  return bounded.sort(compareDiagnostics);
}
