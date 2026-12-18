/**
 * Code-quality observations (Phase 5.1).
 *
 * These are structural and metadata observations derived from an already
 * collected snapshot. They do not measure code quality, test coverage,
 * CI success, or runtime correctness. Missing or truncated data must be
 * reported explicitly.
 */

import type {
  CodeQualityLanguageSummaryDTO,
  CodeQualityObservationDTO,
  CodeQualityObservationsDTO,
  FileTreeEntryDTO,
  RepositorySnapshotDTO,
} from "@repopulse/shared";
import type { RepositoryMetrics } from "./metrics";
import {
  detectDependencyManifests,
  PACKAGE_ECOSYSTEM_LABELS,
  type DependencyManifestEvidence,
} from "./tree-evidence";

function presentObservation(
  id: string,
  label: string,
  value: string | number | boolean | null,
  explanation: string,
): CodeQualityObservationDTO {
  return {
    id,
    label,
    status: "present",
    value,
    explanation,
  };
}

function missingObservation(
  id: string,
  label: string,
  explanation: string,
): CodeQualityObservationDTO {
  return {
    id,
    label,
    status: "missing",
    value: null,
    explanation,
  };
}

function unavailableObservation(
  id: string,
  label: string,
  explanation: string,
): CodeQualityObservationDTO {
  return {
    id,
    label,
    status: "unavailable",
    value: null,
    explanation,
  };
}

function informationalObservation(
  id: string,
  label: string,
  value: string | number | boolean | null,
  explanation: string,
): CodeQualityObservationDTO {
  return {
    id,
    label,
    status: "informational",
    value,
    explanation,
  };
}

const PACKAGE_ROOTS_LABEL = "Project manifest and package roots";
const MAX_DISPLAYED_PACKAGE_ROOTS = 10;

const INVENTORY_DISCLAIMER =
  "Manifest presence is structural inventory evidence only; dependency health, vulnerability status, dependency freshness, and build success are not evaluated.";

function displayPackageRoot(root: string): string {
  return root === "" ? "." : root;
}

function packageRootsPresentExplanation(
  evidence: DependencyManifestEvidence,
  truncated: boolean,
): string {
  const rootCount = evidence.packageRoots.length;
  const ecosystemCount = evidence.ecosystems.length;
  const ecosystemText = evidence.ecosystems
    .map(
      (ecosystem) =>
        `${PACKAGE_ECOSYSTEM_LABELS[ecosystem.id]}: ${ecosystem.packageRootCount}`,
    )
    .join(", ");
  const displayed = evidence.packageRoots
    .slice(0, MAX_DISPLAYED_PACKAGE_ROOTS)
    .map(displayPackageRoot);
  const remaining = rootCount - displayed.length;
  const rootsText =
    displayed.join(", ") + (remaining > 0 ? ` (+${remaining} more)` : "");

  return (
    `Observed ${rootCount} distinct package ${
      rootCount === 1 ? "root" : "roots"
    } across ${ecosystemCount} ${
      ecosystemCount === 1 ? "ecosystem" : "ecosystems"
    } (${ecosystemText}). Roots: ${rootsText}. ${INVENTORY_DISCLAIMER}` +
    (truncated
      ? " The file tree is truncated, so this inventory is an observed lower bound."
      : "")
  );
}

function packageRootsMissingExplanation(truncated: boolean): string {
  return (
    "No supported project or package manifest was observed in the collected file tree. " +
    "This is not proof that the repository has no dependencies or build configuration. " +
    INVENTORY_DISCLAIMER +
    (truncated
      ? " The file tree is truncated, so this inventory is an observed lower bound."
      : "")
  );
}

const PACKAGE_ROOTS_UNAVAILABLE_EXPLANATION =
  "The file tree is unavailable or empty under existing snapshot semantics, so project and package manifests cannot be inventoried. " +
  "An empty tree is not treated as proof that the repository has no manifests. " +
  INVENTORY_DISCLAIMER;

function hasDirectory(entries: readonly FileTreeEntryDTO[], nameLower: string): boolean {
  return entries.some(
    (entry) =>
      entry.type === "tree" &&
      entry.path.toLowerCase() === nameLower,
  );
}

function hasAnyPathPrefix(
  entries: readonly FileTreeEntryDTO[],
  prefixLower: string,
): boolean {
  return entries.some((entry) => entry.path.toLowerCase().startsWith(prefixLower));
}

export function extractCodeQualityObservations(
  snapshot: RepositorySnapshotDTO,
  metrics: RepositoryMetrics,
): CodeQualityObservationsDTO {
  const limitations: string[] = [];
  const structure: CodeQualityObservationDTO[] = [];
  const tooling: CodeQualityObservationDTO[] = [];
  const maintainabilitySignals: CodeQualityObservationDTO[] = [];

  // Language summary
  const langStats = snapshot.languages;
  const languageAvailable = langStats.totalBytes > 0 && langStats.languages.length > 0;
  const topLanguages = langStats.languages.slice(0, 5).map((l) => ({
    name: l.name,
    percentage: l.percentage,
  }));
  const languageSummary: CodeQualityLanguageSummaryDTO = {
    available: languageAvailable,
    mainLanguage: langStats.mainLanguage,
    totalBytes: langStats.totalBytes,
    topLanguages,
    note: languageAvailable
      ? "Language bytes are reported by GitHub's language endpoint for the default branch snapshot context."
      : "No language statistics were available from the snapshot.",
  };
  if (!languageAvailable) {
    limitations.push("Language composition could not be observed from snapshot data.");
  }

  // Tree-based observations
  if (!metrics.documentation.treeAvailable) {
    limitations.push(
      "File tree was unavailable; structure and tooling observations are limited.",
    );
    structure.push(
      unavailableObservation(
        "structure.tree",
        "File tree availability",
        "The file tree was not collected, so directory and file layout signals cannot be verified.",
      ),
    );
    structure.push(
      unavailableObservation(
        "structure.packageRoots",
        PACKAGE_ROOTS_LABEL,
        PACKAGE_ROOTS_UNAVAILABLE_EXPLANATION,
      ),
    );
  } else {
    const entries = snapshot.fileTree.entries;
    structure.push(
      presentObservation(
        "structure.tree",
        "File tree availability",
        true,
        `File tree collected with ${snapshot.fileTree.count} entries (truncated: ${snapshot.fileTree.truncated}).`,
      ),
    );
    if (snapshot.fileTree.truncated) {
      limitations.push(
        "File tree is truncated; observed structure may be incomplete.",
      );
      structure.push(
        informationalObservation(
          "structure.tree.truncated",
          "Tree truncation",
          true,
          "GitHub or local limits truncated the tree; some paths may be missing from analysis.",
        ),
      );
    } else {
      structure.push(
        informationalObservation(
          "structure.tree.truncated",
          "Tree truncation",
          false,
          "Tree was not reported as truncated by collection limits.",
        ),
      );
    }

    // Project/package manifest inventory (Phase 5.4.1, observation only).
    // This uses the same collected entries and never feeds scoring.
    const manifests = detectDependencyManifests(entries);
    if (manifests.packageRoots.length > 0) {
      structure.push(
        presentObservation(
          "structure.packageRoots",
          PACKAGE_ROOTS_LABEL,
          manifests.packageRoots.length,
          packageRootsPresentExplanation(
            manifests,
            snapshot.fileTree.truncated,
          ),
        ),
      );
    } else {
      structure.push({
        id: "structure.packageRoots",
        label: PACKAGE_ROOTS_LABEL,
        status: "missing",
        value: 0,
        explanation: packageRootsMissingExplanation(
          snapshot.fileTree.truncated,
        ),
      });
    }

    // Common layout hints (observations, not quality judgments)
    const hasSrc = hasDirectory(entries, "src") || hasAnyPathPrefix(entries, "src/");
    const hasTestsDir =
      hasDirectory(entries, "tests") ||
      hasDirectory(entries, "test") ||
      hasAnyPathPrefix(entries, "tests/") ||
      hasAnyPathPrefix(entries, "test/");
    const hasDocsDir =
      hasDirectory(entries, "docs") ||
      hasDirectory(entries, "doc") ||
      hasDirectory(entries, "documentation") ||
      hasAnyPathPrefix(entries, "docs/") ||
      hasAnyPathPrefix(entries, "doc/");

    structure.push(
      hasSrc
        ? presentObservation(
            "structure.src",
            "Source directory (src/)",
            true,
            "A top-level src/ directory or src/ paths were observed in the collected tree.",
          )
        : missingObservation(
            "structure.src",
            "Source directory (src/)",
            "No src/ directory or src/ paths were observed in the collected tree (not a quality judgment).",
          ),
    );
    structure.push(
      hasTestsDir
        ? presentObservation(
            "structure.testsDir",
            "Tests directory (tests/test)",
            true,
            "A tests/ or test/ directory/path pattern was observed in the collected tree.",
          )
        : missingObservation(
            "structure.testsDir",
            "Tests directory (tests/test)",
            "No tests/ or test/ directory/path pattern was observed in the collected tree (does not prove tests are absent).",
          ),
    );
    structure.push(
      hasDocsDir
        ? presentObservation(
            "structure.docsDir",
            "Documentation directory (docs/doc/documentation)",
            true,
            "A docs/doc/documentation directory or paths were observed in the collected tree.",
          )
        : missingObservation(
            "structure.docsDir",
            "Documentation directory (docs/doc/documentation)",
            "No common documentation directory was observed in the collected tree.",
          ),
    );

    // Monorepo/workspace hints (inferred observation)
    const hasPackages = hasDirectory(entries, "packages") || hasAnyPathPrefix(entries, "packages/");
    const hasApps = hasDirectory(entries, "apps") || hasAnyPathPrefix(entries, "apps/");
    const monorepoHint = hasPackages || hasApps || snapshot.indicators.packageJson; // weak hint
    maintainabilitySignals.push(
      informationalObservation(
        "maintainability.monorepoHint",
        "Monorepo/workspace structure hint",
        monorepoHint,
        monorepoHint
          ? "Observed packages/apps directories or workspace-related files suggest a multi-package layout (inferred from tree/indicators)."
          : "No clear monorepo/workspace directory hints were observed (this is not a definitive statement).",
      ),
    );
  }

  // Tooling presence from indicators + metrics.testing (already extracted)
  const indicators = snapshot.indicators;
  tooling.push(
    indicators.packageJson
      ? presentObservation("tooling.packageJson", "package.json", true, "package.json was detected in the collected tree/indicators.")
      : missingObservation("tooling.packageJson", "package.json", "package.json was not detected in the collected tree/indicators."),
  );
  tooling.push(
    indicators.tsconfig
      ? presentObservation("tooling.tsconfig", "tsconfig.json", true, "tsconfig.json was detected in the collected tree/indicators.")
      : missingObservation("tooling.tsconfig", "tsconfig.json", "tsconfig.json was not detected in the collected tree/indicators."),
  );
  tooling.push(
    indicators.githubActions.present
      ? presentObservation(
          "tooling.githubActions",
          "GitHub Actions workflows",
          indicators.githubActions.workflowFiles.length,
          `Detected ${indicators.githubActions.workflowFiles.length} workflow file(s) under .github/workflows (presence only).`,
        )
      : missingObservation("tooling.githubActions", "GitHub Actions workflows", "No GitHub Actions workflow files detected in .github/workflows."),
  );
  tooling.push(
    metrics.testing.testConfigFiles.length > 0
      ? presentObservation(
          "tooling.testConfig",
          "Test framework/config files",
          metrics.testing.testConfigFiles.length,
          `Observed ${metrics.testing.testConfigFiles.length} test/config file(s) (e.g. jest/vitest/pytest configs) from tree evidence.`,
        )
      : missingObservation("tooling.testConfig", "Test framework/config files", "No common test framework/config files were observed from tree evidence."),
  );
  tooling.push(
    metrics.testing.lintConfigFiles.length > 0
      ? presentObservation(
          "tooling.lintConfig",
          "Lint configuration files",
          metrics.testing.lintConfigFiles.length,
          `Observed ${metrics.testing.lintConfigFiles.length} lint config file(s) from tree evidence.`,
        )
      : missingObservation("tooling.lintConfig", "Lint configuration files", "No common lint config files were observed from tree evidence."),
  );
  tooling.push(
    metrics.testing.typecheckConfigFiles.length > 0
      ? presentObservation(
          "tooling.typecheckConfig",
          "Type-check configuration files",
          metrics.testing.typecheckConfigFiles.length,
          `Observed ${metrics.testing.typecheckConfigFiles.length} type-check config file(s) from tree evidence.`,
        )
      : missingObservation("tooling.typecheckConfig", "Type-check configuration files", "No common type-check config files were observed from tree evidence."),
  );

  // Maintainability signals (explicitly labeled as observations/inferences)
  if (metrics.documentation.treeTruncated || metrics.testing.treeTruncated) {
    maintainabilitySignals.push(
      informationalObservation(
        "maintainability.incompleteTree",
        "Incomplete tree evidence",
        true,
        "Tree truncation was reported; some structural signals may be missing. This is an observation about data completeness, not code quality.",
      ),
    );
  } else if (metrics.documentation.treeAvailable) {
    maintainabilitySignals.push(
      informationalObservation(
        "maintainability.incompleteTree",
        "Incomplete tree evidence",
        false,
        "No tree truncation was reported for documentation/testing evidence collection.",
      ),
    );
  }

  maintainabilitySignals.push(
    informationalObservation(
      "maintainability.largeTree",
      "Large file tree (observed count)",
      snapshot.fileTree.count,
      "Observed file tree entry count from the collected snapshot (size alone is not a quality judgment).",
    ),
  );

  const summaryParts: string[] = [];
  summaryParts.push(
    languageAvailable && langStats.mainLanguage
      ? `Primary language observed: ${langStats.mainLanguage}.`
      : "Primary language not observed from language statistics.",
  );
  summaryParts.push(
    metrics.documentation.treeAvailable
      ? `Tree-based structure/tooling observations were derived from ${snapshot.fileTree.count} collected entries${snapshot.fileTree.truncated ? " (truncated)" : ""}.`
      : "Tree-based structure/tooling observations are unavailable because the file tree was not collected.",
  );

  return {
    version: "1.0",
    generatedAt: metrics.analyzedAt,
    summary: summaryParts.join(" "),
    languageSummary,
    structure,
    tooling,
    maintainabilitySignals,
    limitations,
  };
}
