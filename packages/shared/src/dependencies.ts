/**
 * Dependency Intelligence DTO contracts (Phase 5.6.1.1 foundation).
 *
 * These contracts describe bounded, declarative manifest evidence only. They
 * do not represent installed or resolved package versions, vulnerability
 * findings, security health, freshness, or dependency risk scores.
 *
 * Null policy: unavailable numeric facts are represented as `null`, never as a
 * fabricated zero. Inventory availability is kept separate from each detected
 * manifest's analysis outcome.
 */

import type { RepositoryRecordIdentityDTO } from "./comparison";

export const DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION = "1.0" as const;

/**
 * Inventory-level status for the collected manifest path evidence.
 *
 * - `present`: at least one recognized manifest was detected in the tree.
 * - `missing`: a reliable collected tree had no recognized manifests; this is
 *   not proof that the repository has no dependencies.
 * - `unavailable`: the tree could not be reliably collected/used (including
 *   empty-tree semantics); numeric inventory facts are `null`.
 */
export const DEPENDENCY_INVENTORY_STATUSES = [
  "present",
  "missing",
  "unavailable",
] as const;

export type DependencyInventoryStatus =
  (typeof DEPENDENCY_INVENTORY_STATUSES)[number];

/**
 * Per-manifest analysis outcome, independent of inventory status.
 *
 * - `parsed`: all supported format syntax was interpreted without diagnostics.
 * - `partial`: some declarations were observed, but unsupported syntax,
 *   malformed entries, or bounds prevented a complete parse.
 * - `unsupported`: the manifest path was detected, but no parser is available
 *   for that format; declarations are not guessed.
 * - `unavailable`: content retrieval could not be completed (for example a
 *   transport error or rate-limit stop).
 * - `too_large`: content exceeds a configured safety limit.
 * - `invalid`: content was fetched but is binary/not UTF-8 or structurally
 *   invalid for the expected format.
 * - `not_analyzed`: a supported manifest was intentionally not fetched because
 *   of a documented request/collection bound.
 */
export const DEPENDENCY_MANIFEST_ANALYSIS_STATUSES = [
  "parsed",
  "partial",
  "unsupported",
  "unavailable",
  "too_large",
  "invalid",
  "not_analyzed",
] as const;

export type DependencyManifestAnalysisStatus =
  (typeof DEPENDENCY_MANIFEST_ANALYSIS_STATUSES)[number];

/** Declarative dependency groups; not inferred from package names. */
export const DEPENDENCY_GROUP_ORDER = [
  "runtime",
  "development",
  "peer",
  "optional",
  "indirect",
] as const;

export type DependencyGroup = (typeof DEPENDENCY_GROUP_ORDER)[number];

/**
 * Fixed ecosystem order and vocabulary for deterministic inventory output.
 * It mirrors the existing path-only manifest detector vocabulary.
 */
export const DEPENDENCY_ECOSYSTEM_ORDER = [
  "nodejs",
  "python",
  "go",
  "rust",
  "jvm",
  "dotnet",
  "ruby",
  "php",
  "swift",
  "dart",
  "elixir",
  "cpp",
  "scala",
  "clojure",
  "r",
  "julia",
  "haskell",
] as const;

export type DependencyEcosystemId =
  (typeof DEPENDENCY_ECOSYSTEM_ORDER)[number];

/**
 * Documented bounds for public Dependency Intelligence DTO collections and
 * strings. Phase 5.6.1.1 defines the contract only; producers must enforce
 * these limits when collection/parsing is implemented.
 */
export const DEPENDENCY_MAX_MANIFESTS = 1_000;
export const DEPENDENCY_MAX_ECOSYSTEMS = DEPENDENCY_ECOSYSTEM_ORDER.length;
export const DEPENDENCY_MAX_DECLARATIONS_PER_MANIFEST = 2_000;
export const DEPENDENCY_MAX_TOTAL_DECLARATIONS = 5_000;
export const DEPENDENCY_MAX_DIAGNOSTICS_PER_MANIFEST = 50;
export const DEPENDENCY_MAX_WARNINGS = 100;
export const DEPENDENCY_MAX_LIMITATIONS = 32;
export const DEPENDENCY_MAX_PATH_LENGTH = 1_024;
export const DEPENDENCY_MAX_PACKAGE_ROOT_LENGTH = 1_024;
export const DEPENDENCY_MAX_FORMAT_LENGTH = 64;
export const DEPENDENCY_MAX_BLOB_SHA_LENGTH = 64;
export const DEPENDENCY_MAX_NAME_LENGTH = 256;
export const DEPENDENCY_MAX_CONSTRAINT_LENGTH = 512;
export const DEPENDENCY_MAX_REASON_LENGTH = 128;
export const DEPENDENCY_MAX_DIAGNOSTIC_CODE_LENGTH = 64;
export const DEPENDENCY_MAX_DIAGNOSTIC_MESSAGE_LENGTH = 512;
export const DEPENDENCY_MAX_LIMITATION_LENGTH = 1_000;

/** Fixed baseline limitation statements for dependency evidence. */
export const DEPENDENCY_INTELLIGENCE_LIMITATIONS = [
  "Dependency declarations are bounded manifest constraints, not installed or resolved package versions.",
  "Dependency Intelligence does not evaluate vulnerabilities, security health, freshness, license risk, build success, or dependency risk scores.",
  "Unsupported, unavailable, partial, or truncated evidence is reported explicitly and is not treated as proof that dependencies are absent.",
] as const;

/**
 * A safe, bounded diagnostic. Messages never include raw manifest content,
 * tokens, or authorization data.
 */
export interface DependencyDiagnosticDTO {
  code: string;
  message: string;
  manifestPath: string | null;
}

/**
 * One declared dependency entry from supported manifest syntax.
 *
 * `constraint` is the sanitized raw declared constraint, or `null` when no
 * constraint is specified. It is never an installed or resolved version.
 */
export interface DependencyDeclarationDTO {
  name: string;
  ecosystem: DependencyEcosystemId;
  manifestPath: string;
  /** Repository root is represented as `""`, matching existing tree evidence. */
  packageRoot: string;
  group: DependencyGroup;
  constraint: string | null;
}

/**
 * Manifest-level result. `detection` records structural path detection
 * separately from `analysisStatus`, which describes content analysis.
 */
export interface DependencyManifestDTO {
  detection: "detected";
  path: string;
  packageRoot: string;
  ecosystem: DependencyEcosystemId;
  /** Canonical parser format id, or `null` when no parser is registered. */
  format: string | null;
  blobSha: string;
  /** Tree-reported size when available; otherwise `null`. */
  sizeBytes: number | null;
  analysisStatus: DependencyManifestAnalysisStatus;
  /** Stable reason code for non-parsed outcomes, or `null` when not needed. */
  statusReason: string | null;
  declarations: DependencyDeclarationDTO[];
  diagnostics: DependencyDiagnosticDTO[];
}

/** Per-ecosystem count of distinct package roots. */
export interface DependencyEcosystemSummaryDTO {
  id: DependencyEcosystemId;
  packageRootCount: number;
}

/**
 * Inventory-level result derived from collected tree paths.
 *
 * When `status` is `unavailable`, `packageRootCount` and `manifestCount` are
 * `null`. A truncated tree makes any observed counts a lower bound.
 */
export interface DependencyInventoryDTO {
  status: DependencyInventoryStatus;
  treeTruncated: boolean;
  treeTruncatedReason: "github" | "entry_limit" | null;
  packageRootCount: number | null;
  manifestCount: number | null;
  ecosystems: DependencyEcosystemSummaryDTO[];
  isLowerBound: boolean;
}

/**
 * Summary counts across detected manifests. All counts are `null` when
 * inventory is unavailable. `observedDeclarations` counts only declarations
 * actually parsed/observed and never represents installed package state.
 */
export interface DependencyIntelligenceSummaryDTO {
  parsedManifests: number | null;
  partialManifests: number | null;
  unsupportedManifests: number | null;
  unavailableManifests: number | null;
  tooLargeManifests: number | null;
  invalidManifests: number | null;
  notAnalyzedManifests: number | null;
  observedDeclarations: number | null;
}

/**
 * Complete Dependency Intelligence result.
 *
 * Deterministic ordering expectations for producers:
 * - `manifests` sorted by `path` using codepoint ascending order.
 * - `inventory.ecosystems` ordered by `DEPENDENCY_ECOSYSTEM_ORDER`.
 * - `declarations` ordered by `DEPENDENCY_GROUP_ORDER`, then `name` and
 *   `manifestPath` using codepoint ascending order.
 * - `diagnostics` and `warnings` sorted by `manifestPath` (with `null` before
 *   strings), then `code` and `message` (or stable documented code order).
 * - Duplicate/manifest collection bounds must be documented and deterministic.
 */
export interface DependencyIntelligenceDTO {
  schemaVersion: typeof DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION;
  generatedAt: string;
  repository: RepositoryRecordIdentityDTO;
  inventory: DependencyInventoryDTO;
  manifests: DependencyManifestDTO[];
  summary: DependencyIntelligenceSummaryDTO;
  warnings: DependencyDiagnosticDTO[];
  limitations: string[];
}
