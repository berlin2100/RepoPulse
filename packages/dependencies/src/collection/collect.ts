import {
  GitHubRateLimitError,
  type GitBlobTextFailure,
  type GitBlobTextResult,
} from "@repopulse/github";
import {
  DEPENDENCY_ECOSYSTEM_ORDER,
  DEPENDENCY_INTELLIGENCE_LIMITATIONS,
  DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION,
  DEPENDENCY_MAX_DIAGNOSTICS_PER_MANIFEST,
  DEPENDENCY_MAX_LIMITATION_LENGTH,
  DEPENDENCY_MAX_LIMITATIONS,
  DEPENDENCY_MAX_REASON_LENGTH,
  DEPENDENCY_MAX_WARNINGS,
  type DependencyDiagnosticDTO,
  type DependencyEcosystemId,
  type DependencyEcosystemSummaryDTO,
  type DependencyIntelligenceDTO,
  type DependencyIntelligenceSummaryDTO,
  type DependencyInventoryDTO,
  type DependencyManifestAnalysisStatus,
  type DependencyManifestDTO,
} from "@repopulse/shared";

import {
  parseComposerJson,
  parseGoMod,
  parsePackageJson,
  parseRequirementsTxt,
} from "../parsers";
import { truncateToLength } from "../sanitize";
import type {
  DependencyParser,
  DependencyParserFormat,
} from "../types";
import {
  compareDiagnostics,
  makeCollectionDiagnostic,
  sortAndBoundDiagnostics,
} from "./diagnostics";
import { discoverDependencyManifests } from "./discovery";
import {
  DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS,
  DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES,
  DEPENDENCY_COLLECTION_MAX_TOTAL_BYTES,
  DEPENDENCY_COLLECTION_MAX_TOTAL_DECLARATIONS,
} from "./limits";
import type {
  DependencyCollectionInput,
  DiscoveredDependencyManifest,
} from "./types";

const PARSERS: Readonly<Record<DependencyParserFormat, DependencyParser>> = {
  "package-json": parsePackageJson,
  "composer-json": parseComposerJson,
  "go-mod": parseGoMod,
  "requirements-txt": parseRequirementsTxt,
};

function buildSkippedManifest(
  discovered: DiscoveredDependencyManifest,
  status: DependencyManifestAnalysisStatus,
  statusReason: string,
  code: string,
  message: string,
): DependencyManifestDTO {
  return {
    detection: "detected",
    path: discovered.path,
    packageRoot: discovered.packageRoot,
    ecosystem: discovered.ecosystem,
    format: discovered.format,
    blobSha: discovered.blobSha,
    sizeBytes: discovered.sizeBytes,
    analysisStatus: status,
    statusReason: truncateToLength(statusReason, DEPENDENCY_MAX_REASON_LENGTH),
    declarations: [],
    diagnostics: [makeCollectionDiagnostic(code, message, discovered.path)],
  };
}

function addManifestDiagnostic(
  manifest: DependencyManifestDTO,
  code: string,
  message: string,
): void {
  const diagnostics = [...manifest.diagnostics];
  if (diagnostics.length >= DEPENDENCY_MAX_DIAGNOSTICS_PER_MANIFEST) {
    diagnostics.pop();
  }
  diagnostics.push(makeCollectionDiagnostic(code, message, manifest.path));
  manifest.diagnostics = diagnostics.sort(compareDiagnostics);
}

function applyTotalDeclarationLimit(
  manifest: DependencyManifestDTO,
  remaining: number,
): number {
  if (manifest.declarations.length <= remaining) {
    return manifest.declarations.length;
  }

  manifest.declarations = manifest.declarations.slice(0, remaining);
  addManifestDiagnostic(
    manifest,
    "total_declaration_limit_reached",
    "Additional declarations were omitted because the total declaration limit was reached.",
  );

  if (
    manifest.analysisStatus === "parsed" ||
    manifest.analysisStatus === "partial"
  ) {
    manifest.analysisStatus = "partial";
    if (manifest.statusReason === null) {
      manifest.statusReason = truncateToLength(
        "total_declaration_limit_reached",
        DEPENDENCY_MAX_REASON_LENGTH,
      );
    }
  }

  return manifest.declarations.length;
}

function buildInventory(
  manifests: readonly DiscoveredDependencyManifest[],
  entriesAvailable: boolean,
  treeTruncated: boolean,
  treeTruncatedReason: "github" | "entry_limit" | null,
  discoveryTruncated: boolean,
): DependencyInventoryDTO {
  if (!entriesAvailable) {
    return {
      status: "unavailable",
      treeTruncated,
      treeTruncatedReason,
      packageRootCount: null,
      manifestCount: null,
      ecosystems: [],
      isLowerBound: treeTruncated || discoveryTruncated,
    };
  }

  const roots = new Set<string>();
  const rootsByEcosystem = new Map<DependencyEcosystemId, Set<string>>();

  for (const manifest of manifests) {
    roots.add(manifest.packageRoot);
    let ecosystemRoots = rootsByEcosystem.get(manifest.ecosystem);
    if (ecosystemRoots === undefined) {
      ecosystemRoots = new Set();
      rootsByEcosystem.set(manifest.ecosystem, ecosystemRoots);
    }
    ecosystemRoots.add(manifest.packageRoot);
  }

  const ecosystems: DependencyEcosystemSummaryDTO[] = [];
  for (const id of DEPENDENCY_ECOSYSTEM_ORDER) {
    const ecosystemRoots = rootsByEcosystem.get(id);
    if (ecosystemRoots === undefined) continue;
    ecosystems.push({ id, packageRootCount: ecosystemRoots.size });
  }

  return {
    status: manifests.length > 0 ? "present" : "missing",
    treeTruncated,
    treeTruncatedReason,
    packageRootCount: roots.size,
    manifestCount: manifests.length,
    ecosystems,
    isLowerBound: treeTruncated || discoveryTruncated,
  };
}

function emptySummary(): DependencyIntelligenceSummaryDTO {
  return {
    parsedManifests: null,
    partialManifests: null,
    unsupportedManifests: null,
    unavailableManifests: null,
    tooLargeManifests: null,
    invalidManifests: null,
    notAnalyzedManifests: null,
    observedDeclarations: null,
  };
}

function buildSummary(
  manifests: readonly DependencyManifestDTO[],
  observedDeclarations: number,
  entriesAvailable: boolean,
): DependencyIntelligenceSummaryDTO {
  if (!entriesAvailable) return emptySummary();

  const counts: Record<DependencyManifestAnalysisStatus, number> = {
    parsed: 0,
    partial: 0,
    unsupported: 0,
    unavailable: 0,
    too_large: 0,
    invalid: 0,
    not_analyzed: 0,
  };
  for (const manifest of manifests) {
    counts[manifest.analysisStatus] += 1;
  }

  return {
    parsedManifests: counts.parsed,
    partialManifests: counts.partial,
    unsupportedManifests: counts.unsupported,
    unavailableManifests: counts.unavailable,
    tooLargeManifests: counts.too_large,
    invalidManifests: counts.invalid,
    notAnalyzedManifests: counts.not_analyzed,
    observedDeclarations,
  };
}

function buildLimitations(flags: {
  entriesAvailable: boolean;
  treeTruncated: boolean;
  discoveryTruncated: boolean;
  manifestLimitReached: boolean;
  budgetExhausted: boolean;
  rateLimited: boolean;
}): string[] {
  const limitations: string[] = [...DEPENDENCY_INTELLIGENCE_LIMITATIONS];

  if (!flags.entriesAvailable) {
    limitations.push(
      "No collected repository tree entries were available; dependency evidence is unavailable rather than empty.",
    );
  }
  if (flags.treeTruncated) {
    limitations.push(
      "The collected repository tree was truncated; dependency manifest discovery is a lower bound and some manifests may be missing.",
    );
  }
  if (flags.discoveryTruncated) {
    limitations.push(
      "Manifest discovery reached the maximum number of retained manifest records; additional manifests were not included.",
    );
  }
  if (flags.manifestLimitReached) {
    limitations.push(
      "Only the first supported manifests in codepoint path order were selected for retrieval; remaining manifests were not analyzed.",
    );
  }
  if (flags.budgetExhausted) {
    limitations.push(
      "The combined decoded manifest byte budget was exhausted; remaining manifests were not analyzed.",
    );
  }
  if (flags.rateLimited) {
    limitations.push(
      "GitHub rate limiting stopped remaining manifest retrieval; unprocessed manifests were not analyzed.",
    );
  }

  return limitations
    .slice(0, DEPENDENCY_MAX_LIMITATIONS)
    .map((entry) => truncateToLength(entry, DEPENDENCY_MAX_LIMITATION_LENGTH));
}

function isRateLimitError(error: unknown): boolean {
  if (error instanceof GitHubRateLimitError) return true;
  if (typeof error === "object" && error !== null && "code" in error) {
    return (error as { code?: unknown }).code === "github_rate_limited";
  }
  return false;
}

function mapBlobFailure(
  failure: GitBlobTextFailure,
  allowedBytes: number,
): {
  status: DependencyManifestAnalysisStatus;
  reason: string;
  code: string;
  message: string;
} {
  if (failure.reason === "too_large") {
    if (allowedBytes < DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES) {
      return {
        status: "not_analyzed",
        reason: "total_byte_budget_exhausted",
        code: "total_byte_budget_exhausted",
        message:
          "Manifest was not analyzed because the combined manifest byte budget was exhausted.",
      };
    }
    return {
      status: "too_large",
      reason: "manifest_too_large",
      code: "manifest_too_large",
      message: "Manifest content exceeds the 256 KiB per-manifest limit.",
    };
  }

  if (
    failure.reason === "invalid_encoding" ||
    failure.reason === "invalid_base64" ||
    failure.reason === "invalid_content"
  ) {
    return {
      status: "invalid",
      reason: "invalid_blob_content",
      code: "invalid_blob_content",
      message: "Manifest content is not valid UTF-8 text.",
    };
  }

  return {
    status: "unavailable",
    reason: "invalid_blob_response",
    code: "invalid_blob_response",
    message: "Git blob retrieval returned an unusable response.",
  };
}

/**
 * Discover, retrieve, parse, and aggregate supported dependency manifests from
 * an already collected repository tree.
 *
 * Retrieval is sequential and bounded by the fixed collection limits. The
 * injected blob fetcher is expected to be the existing secure Git blob text
 * API; this function performs no network, filesystem, environment, or DOM
 * access itself. Individual retrieval or parse failures are recorded per
 * manifest and never silently become empty successful manifests.
 */
export async function collectDependencyManifests(
  input: DependencyCollectionInput,
): Promise<DependencyIntelligenceDTO> {
  const treeTruncated = input.treeTruncated === true;
  const treeTruncatedReason = input.treeTruncatedReason ?? null;
  const entriesAvailable = input.entries.length > 0;
  const discovery = discoverDependencyManifests(input.entries);

  const manifests: DependencyManifestDTO[] = [];
  const warnings: DependencyDiagnosticDTO[] = [...discovery.diagnostics];
  let totalBytes = 0;
  let totalDeclarations = 0;
  let rateLimited = false;
  let budgetExhausted = false;
  let declarationLimitReached = false;
  const manifestLimitReached =
    discovery.manifests.length > DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS;

  if (!entriesAvailable) {
    warnings.push(
      makeCollectionDiagnostic(
        "tree_unavailable",
        "No collected repository tree entries were available for dependency discovery.",
        null,
      ),
    );
  } else if (discovery.manifests.length === 0) {
    warnings.push(
      makeCollectionDiagnostic(
        "no_supported_manifests",
        "No supported dependency manifests were found in the collected tree.",
        null,
      ),
    );
  }

  if (treeTruncated) {
    warnings.push(
      makeCollectionDiagnostic(
        "tree_truncated",
        "The collected repository tree was truncated; dependency manifest discovery is a lower bound.",
        null,
      ),
    );
  }

  if (manifestLimitReached) {
    warnings.push(
      makeCollectionDiagnostic(
        "manifest_limit_reached",
        "The maximum number of supported manifests was selected; remaining manifests were not analyzed.",
        null,
      ),
    );
  }

  for (let index = 0; index < discovery.manifests.length; index += 1) {
    const discovered = discovery.manifests[index];
    if (discovered === undefined) continue;

    if (rateLimited) {
      manifests.push(
        buildSkippedManifest(
          discovered,
          "not_analyzed",
          "rate_limited",
          "rate_limited",
          "Manifest was not analyzed because a GitHub rate limit stopped retrieval.",
        ),
      );
      continue;
    }

    if (index >= DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS) {
      manifests.push(
        buildSkippedManifest(
          discovered,
          "not_analyzed",
          "manifest_limit_reached",
          "manifest_limit_reached",
          "Manifest was not analyzed because the supported manifest selection limit was reached.",
        ),
      );
      continue;
    }

    const remainingBudget =
      DEPENDENCY_COLLECTION_MAX_TOTAL_BYTES - totalBytes;
    if (remainingBudget < 1) {
      budgetExhausted = true;
      manifests.push(
        buildSkippedManifest(
          discovered,
          "not_analyzed",
          "total_byte_budget_exhausted",
          "total_byte_budget_exhausted",
          "Manifest was not analyzed because the combined manifest byte budget was exhausted.",
        ),
      );
      continue;
    }

    if (
      discovered.sizeBytes !== null &&
      discovered.sizeBytes > DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES
    ) {
      manifests.push(
        buildSkippedManifest(
          discovered,
          "too_large",
          "manifest_too_large",
          "manifest_too_large",
          "Manifest content exceeds the 256 KiB per-manifest limit.",
        ),
      );
      warnings.push(
        makeCollectionDiagnostic(
          "manifest_too_large",
          "Skipped a manifest whose tree-reported size exceeds the per-manifest limit.",
          discovered.path,
        ),
      );
      continue;
    }

    if (
      discovered.sizeBytes !== null &&
      discovered.sizeBytes > remainingBudget
    ) {
      budgetExhausted = true;
      manifests.push(
        buildSkippedManifest(
          discovered,
          "not_analyzed",
          "total_byte_budget_exhausted",
          "total_byte_budget_exhausted",
          "Manifest was not analyzed because the combined manifest byte budget was exhausted.",
        ),
      );
      continue;
    }

    const allowedBytes = Math.min(
      DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES,
      remainingBudget,
    );

    let result: GitBlobTextResult;
    try {
      result = await input.fetchBlobText(discovered.blobSha, {
        maxBytes: allowedBytes,
        expectedSizeBytes: discovered.sizeBytes,
      });
    } catch (error) {
      if (isRateLimitError(error)) {
        rateLimited = true;
        manifests.push(
          buildSkippedManifest(
            discovered,
            "unavailable",
            "rate_limited",
            "rate_limited",
            "Manifest retrieval was stopped by a GitHub rate limit.",
          ),
        );
        warnings.push(
          makeCollectionDiagnostic(
            "rate_limited",
            "GitHub rate limiting stopped remaining manifest retrieval.",
            null,
          ),
        );
      } else {
        manifests.push(
          buildSkippedManifest(
            discovered,
            "unavailable",
            "retrieval_failed",
            "blob_retrieval_failed",
            "Manifest content retrieval failed.",
          ),
        );
        warnings.push(
          makeCollectionDiagnostic(
            "blob_retrieval_failed",
            "Manifest content retrieval failed.",
            discovered.path,
          ),
        );
      }
      continue;
    }

    if (
      result.ok &&
      (!Number.isSafeInteger(result.byteLength) ||
        result.byteLength < 0 ||
        result.byteLength > allowedBytes)
    ) {
      manifests.push(
        buildSkippedManifest(
          discovered,
          "unavailable",
          "invalid_blob_response",
          "invalid_blob_response",
          "Git blob retrieval returned an unusable response.",
        ),
      );
      warnings.push(
        makeCollectionDiagnostic(
          "invalid_blob_response",
          "Git blob retrieval returned an unusable response.",
          discovered.path,
        ),
      );
      continue;
    }

    if (!result.ok) {
      const mapped = mapBlobFailure(result, allowedBytes);
      manifests.push(
        buildSkippedManifest(
          discovered,
          mapped.status,
          mapped.reason,
          mapped.code,
          mapped.message,
        ),
      );
      warnings.push(
        makeCollectionDiagnostic(
          mapped.code,
          mapped.message,
          discovered.path,
        ),
      );
      if (mapped.status === "not_analyzed") {
        budgetExhausted = true;
      }
      continue;
    }

    totalBytes += result.byteLength;

    let manifest: DependencyManifestDTO;
    try {
      manifest = PARSERS[discovered.format](result.text, {
        path: discovered.path,
        packageRoot: discovered.packageRoot,
        blobSha: discovered.blobSha,
        sizeBytes: discovered.sizeBytes,
      });
    } catch {
      manifest = buildSkippedManifest(
        discovered,
        "invalid",
        "parser_error",
        "parser_error",
        "Manifest content could not be parsed.",
      );
      warnings.push(
        makeCollectionDiagnostic(
          "parser_error",
          "Manifest content could not be parsed.",
          discovered.path,
        ),
      );
      manifests.push(manifest);
      continue;
    }

    const remainingDeclarations = Math.max(
      0,
      DEPENDENCY_COLLECTION_MAX_TOTAL_DECLARATIONS - totalDeclarations,
    );
    if (manifest.declarations.length > remainingDeclarations) {
      declarationLimitReached = true;
      totalDeclarations += applyTotalDeclarationLimit(
        manifest,
        remainingDeclarations,
      );
    } else {
      totalDeclarations += manifest.declarations.length;
    }

    manifests.push(manifest);
  }

  if (budgetExhausted) {
    warnings.push(
      makeCollectionDiagnostic(
        "total_byte_budget_exhausted",
        "The combined manifest byte budget was exhausted; remaining manifests were not analyzed.",
        null,
      ),
    );
  }

  if (declarationLimitReached) {
    warnings.push(
      makeCollectionDiagnostic(
        "total_declaration_limit_reached",
        "The combined declaration limit was reached; additional declarations were omitted.",
        null,
      ),
    );
  }

  return {
    schemaVersion: DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    repository: input.repository,
    inventory: buildInventory(
      discovery.manifests,
      entriesAvailable,
      treeTruncated,
      treeTruncatedReason,
      discovery.truncated,
    ),
    manifests,
    summary: buildSummary(manifests, totalDeclarations, entriesAvailable),
    warnings: sortAndBoundDiagnostics(warnings, DEPENDENCY_MAX_WARNINGS),
    limitations: buildLimitations({
      entriesAvailable,
      treeTruncated,
      discoveryTruncated: discovery.truncated,
      manifestLimitReached,
      budgetExhausted,
      rateLimited,
    }),
  };
}
