import {
  DEPENDENCY_GROUP_ORDER,
  DEPENDENCY_MAX_DIAGNOSTIC_CODE_LENGTH,
  DEPENDENCY_MAX_DIAGNOSTIC_MESSAGE_LENGTH,
  type DependencyDeclarationDTO,
  type DependencyDiagnosticDTO,
  type DependencyGroup,
  type DependencyManifestAnalysisStatus,
  type DependencyManifestDTO,
} from "@repopulse/shared";

import {
  DEPENDENCY_PARSER_MAX_DECLARATIONS,
  DEPENDENCY_PARSER_MAX_DIAGNOSTICS,
} from "./limits";
import {
  compareCodepoints,
  containsCredentialBearingUriLikeValue,
  sanitizeConstraint,
  sanitizeDependencyName,
  truncateToLength,
} from "./sanitize";
import type {
  DependencyParserFormat,
  DependencyParserMetadata,
  ParserEcosystem,
} from "./types";

const GROUP_RANK = new Map<string, number>(
  DEPENDENCY_GROUP_ORDER.map((group, index) => [group, index]),
);

export function makeDiagnostic(
  metadata: DependencyParserMetadata,
  code: string,
  message: string,
): DependencyDiagnosticDTO {
  return {
    code: truncateToLength(code, DEPENDENCY_MAX_DIAGNOSTIC_CODE_LENGTH),
    message: truncateToLength(message, DEPENDENCY_MAX_DIAGNOSTIC_MESSAGE_LENGTH),
    manifestPath: metadata.path,
  };
}

function compareDeclarations(
  left: DependencyDeclarationDTO,
  right: DependencyDeclarationDTO,
): number {
  const groupDiff =
    (GROUP_RANK.get(left.group) ?? 0) - (GROUP_RANK.get(right.group) ?? 0);
  if (groupDiff !== 0) return groupDiff;

  const nameDiff = compareCodepoints(left.name, right.name);
  if (nameDiff !== 0) return nameDiff;

  const pathDiff = compareCodepoints(left.manifestPath, right.manifestPath);
  if (pathDiff !== 0) return pathDiff;

  if (left.constraint === right.constraint) return 0;
  if (left.constraint === null) return -1;
  if (right.constraint === null) return 1;
  return compareCodepoints(left.constraint, right.constraint);
}

function compareDiagnostics(
  left: DependencyDiagnosticDTO,
  right: DependencyDiagnosticDTO,
): number {
  const leftPath = left.manifestPath ?? "";
  const rightPath = right.manifestPath ?? "";
  const pathDiff = compareCodepoints(leftPath, rightPath);
  if (pathDiff !== 0) return pathDiff;

  const codeDiff = compareCodepoints(left.code, right.code);
  if (codeDiff !== 0) return codeDiff;

  return compareCodepoints(left.message, right.message);
}

export function buildFailureResult(
  metadata: DependencyParserMetadata,
  ecosystem: ParserEcosystem,
  format: DependencyParserFormat,
  status: "too_large" | "invalid",
  reason: string,
  code: string,
  message: string,
): DependencyManifestDTO {
  return {
    detection: "detected",
    path: metadata.path,
    packageRoot: metadata.packageRoot,
    ecosystem,
    format,
    blobSha: metadata.blobSha ?? "",
    sizeBytes: metadata.sizeBytes ?? null,
    analysisStatus: status,
    statusReason: reason,
    declarations: [],
    diagnostics: [makeDiagnostic(metadata, code, message)],
  };
}

export interface AddDeclarationInput {
  name: string;
  group: DependencyGroup;
  /** Raw declared constraint, or `null` when syntax specifies no constraint. */
  constraint: string | null;
  lineNumber?: number;
  /** Optional comparison key override (for example case-folded Python names). */
  dedupeName?: string;
}

export interface ParserContext {
  addDiagnostic(code: string, message: string, lineNumber?: number): void;
  addDeclaration(input: AddDeclarationInput): boolean;
  finish(): DependencyManifestDTO;
}

/**
 * Shared bounded collector for declarations and diagnostics. It enforces the
 * shared declaration/diagnostic limits, applies sanitization, detects
 * duplicate/conflicting declarations per group, sorts deterministically, and
 * derives the final parsed/partial status.
 */
export function createParserContext(
  metadata: DependencyParserMetadata,
  ecosystem: ParserEcosystem,
  format: DependencyParserFormat,
): ParserContext {
  const declarations: DependencyDeclarationDTO[] = [];
  const diagnostics: DependencyDiagnosticDTO[] = [];
  const seen = new Map<string, Set<string>>();
  let declarationLimitReached = false;
  let diagnosticLimitReached = false;

  const addDiagnostic = (
    code: string,
    message: string,
    lineNumber?: number,
  ): void => {
    const fullMessage =
      lineNumber === undefined
        ? message
        : `Line ${lineNumber}: ${message}`;
    const entry = makeDiagnostic(metadata, code, fullMessage);
    if (diagnostics.length < DEPENDENCY_PARSER_MAX_DIAGNOSTICS) {
      diagnostics.push(entry);
    } else {
      diagnosticLimitReached = true;
    }
  };

  const addDeclaration = (input: AddDeclarationInput): boolean => {
    const nameResult = sanitizeDependencyName(input.name);
    if (!nameResult.ok) {
      addDiagnostic(
        nameResult.reason,
        nameResult.reason === "name_too_long"
          ? "Skipped a dependency entry because its name exceeds the maximum length."
          : "Skipped a dependency entry because its name is empty after sanitization.",
        input.lineNumber,
      );
      return false;
    }

    let constraint: string | null = null;
    let constraintChanged = false;
    let constraintTruncated = false;
    if (input.constraint !== null) {
      const constraintResult = sanitizeConstraint(input.constraint);
      if (!constraintResult.ok) {
        addDiagnostic(
          constraintResult.reason,
          "Skipped a dependency entry because its constraint is empty after sanitization.",
          input.lineNumber,
        );
        return false;
      }
      constraint = constraintResult.value;
      constraintChanged = constraintResult.changed;
      constraintTruncated = constraintResult.truncated;
    }

    // Check both the raw value and sanitized/truncated value so a credential
    // cannot be hidden by truncation or removed control characters.
    const rawOrFinalHasCredential =
      containsCredentialBearingUriLikeValue(input.name) ||
      (input.constraint !== null &&
        containsCredentialBearingUriLikeValue(input.constraint)) ||
      containsCredentialBearingUriLikeValue(nameResult.value) ||
      (constraint !== null &&
        containsCredentialBearingUriLikeValue(constraint));
    if (rawOrFinalHasCredential) {
      addDiagnostic(
        "credential_uri_omitted",
        "Omitted a dependency entry containing a credential-bearing URI-like value.",
        input.lineNumber,
      );
      return false;
    }

    if (nameResult.changed || constraintChanged) {
      addDiagnostic(
        "control_characters_sanitized",
        "Removed control characters from a dependency name or constraint.",
        input.lineNumber,
      );
    }
    if (constraintTruncated) {
      addDiagnostic(
        "constraint_truncated",
        "Truncated a dependency constraint to the maximum allowed length.",
        input.lineNumber,
      );
    }

    const dedupeName = input.dedupeName ?? nameResult.value;
    const duplicateKey = `${input.group}\u0000${dedupeName}`;
    const constraintKey =
      constraint === null ? "\u0000null" : `c:${constraint}`;
    const existingConstraints = seen.get(duplicateKey);
    if (existingConstraints !== undefined) {
      if (existingConstraints.has(constraintKey)) {
        addDiagnostic(
          "duplicate_declaration",
          "Duplicate dependency declaration observed.",
          input.lineNumber,
        );
      } else {
        addDiagnostic(
          "conflicting_declaration",
          "Conflicting dependency declaration observed for the same dependency and group.",
          input.lineNumber,
        );
      }
      existingConstraints.add(constraintKey);
    } else {
      seen.set(duplicateKey, new Set([constraintKey]));
    }

    if (declarations.length >= DEPENDENCY_PARSER_MAX_DECLARATIONS) {
      declarationLimitReached = true;
      return false;
    }

    declarations.push({
      name: nameResult.value,
      ecosystem,
      manifestPath: metadata.path,
      packageRoot: metadata.packageRoot,
      group: input.group,
      constraint,
    });
    return true;
  };

  const ensureDiagnostic = (code: string, message: string): void => {
    if (diagnostics.some((entry) => entry.code === code)) return;
    const entry = makeDiagnostic(metadata, code, message);
    if (diagnostics.length >= DEPENDENCY_PARSER_MAX_DIAGNOSTICS) {
      diagnostics.pop();
    }
    diagnostics.push(entry);
  };

  const finish = (): DependencyManifestDTO => {
    if (declarationLimitReached) {
      ensureDiagnostic(
        "declaration_limit_reached",
        "Dependency declaration limit reached; additional declarations were skipped.",
      );
    }
    if (diagnosticLimitReached) {
      ensureDiagnostic(
        "diagnostic_limit_reached",
        "Additional diagnostics were omitted because the diagnostic limit was reached.",
      );
    }

    const sortedDeclarations = [...declarations].sort(compareDeclarations);
    const sortedDiagnostics = [...diagnostics].sort(compareDiagnostics);
    const hasIssues =
      sortedDiagnostics.length > 0 ||
      declarationLimitReached ||
      diagnosticLimitReached;
    const status: DependencyManifestAnalysisStatus = hasIssues
      ? "partial"
      : "parsed";

    return {
      detection: "detected",
      path: metadata.path,
      packageRoot: metadata.packageRoot,
      ecosystem,
      format,
      blobSha: metadata.blobSha ?? "",
      sizeBytes: metadata.sizeBytes ?? null,
      analysisStatus: status,
      statusReason: hasIssues ? "partial_analysis" : null,
      declarations: sortedDeclarations,
      diagnostics: sortedDiagnostics,
    };
  };

  return { addDiagnostic, addDeclaration, finish };
}
