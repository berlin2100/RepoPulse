import { describe, expect, test } from "bun:test";
import {
  COMPARISON_SCHEMA_VERSION,
  DEPENDENCY_ECOSYSTEM_ORDER,
  DEPENDENCY_GROUP_ORDER,
  DEPENDENCY_INTELLIGENCE_LIMITATIONS,
  DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION,
  DEPENDENCY_INVENTORY_STATUSES,
  DEPENDENCY_MANIFEST_ANALYSIS_STATUSES,
  DEPENDENCY_MAX_BLOB_SHA_LENGTH,
  DEPENDENCY_MAX_CONSTRAINT_LENGTH,
  DEPENDENCY_MAX_DECLARATIONS_PER_MANIFEST,
  DEPENDENCY_MAX_DIAGNOSTIC_CODE_LENGTH,
  DEPENDENCY_MAX_DIAGNOSTIC_MESSAGE_LENGTH,
  DEPENDENCY_MAX_DIAGNOSTICS_PER_MANIFEST,
  DEPENDENCY_MAX_ECOSYSTEMS,
  DEPENDENCY_MAX_FORMAT_LENGTH,
  DEPENDENCY_MAX_LIMITATION_LENGTH,
  DEPENDENCY_MAX_LIMITATIONS,
  DEPENDENCY_MAX_MANIFESTS,
  DEPENDENCY_MAX_NAME_LENGTH,
  DEPENDENCY_MAX_PACKAGE_ROOT_LENGTH,
  DEPENDENCY_MAX_PATH_LENGTH,
  DEPENDENCY_MAX_REASON_LENGTH,
  DEPENDENCY_MAX_TOTAL_DECLARATIONS,
  DEPENDENCY_MAX_WARNINGS,
  HISTORY_SCHEMA_VERSION,
  INTELLIGENCE_SCHEMA_VERSION,
  SCORING_MODEL_VERSION,
  SNAPSHOT_SCHEMA_VERSION,
  type DependencyDeclarationDTO,
  type DependencyIntelligenceDTO,
  type DependencyIntelligenceSummaryDTO,
  type DependencyInventoryDTO,
  type DependencyManifestDTO,
} from "@repopulse/shared";

describe("Dependency Intelligence DTO contract", () => {
  test("defines an independent schema version and preserves existing versions", () => {
    expect(DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION).toBe("1.0");
    expect(SNAPSHOT_SCHEMA_VERSION).toBe("1.0");
    expect(INTELLIGENCE_SCHEMA_VERSION).toBe("1.0");
    expect(SCORING_MODEL_VERSION).toBe("1.0.0");
    expect(HISTORY_SCHEMA_VERSION).toBe("repository-history-v1");
    expect(COMPARISON_SCHEMA_VERSION).toBe("1.0");
  });

  test("keeps inventory status separate from per-manifest analysis status", () => {
    expect([...DEPENDENCY_INVENTORY_STATUSES]).toEqual([
      "present",
      "missing",
      "unavailable",
    ]);
    expect([...DEPENDENCY_MANIFEST_ANALYSIS_STATUSES]).toEqual([
      "parsed",
      "partial",
      "unsupported",
      "unavailable",
      "too_large",
      "invalid",
      "not_analyzed",
    ]);
    expect(DEPENDENCY_INVENTORY_STATUSES).not.toContain("parsed");
    expect(DEPENDENCY_INVENTORY_STATUSES).not.toContain("unsupported");
    expect(DEPENDENCY_MANIFEST_ANALYSIS_STATUSES).not.toContain("present");
    expect(DEPENDENCY_MANIFEST_ANALYSIS_STATUSES).not.toContain("missing");
    // "unavailable" is intentionally valid in both independent vocabularies
    // (inventory availability vs per-manifest analysis outcome).
    expect(DEPENDENCY_INVENTORY_STATUSES).toContain("unavailable");
    expect(DEPENDENCY_MANIFEST_ANALYSIS_STATUSES).toContain("unavailable");
  });

  test("defines deterministic group, ecosystem, and bound constants", () => {
    expect([...DEPENDENCY_GROUP_ORDER]).toEqual([
      "runtime",
      "development",
      "peer",
      "optional",
      "indirect",
    ]);
    expect(DEPENDENCY_ECOSYSTEM_ORDER).toHaveLength(17);
    expect(DEPENDENCY_MAX_ECOSYSTEMS).toBe(17);
    expect(DEPENDENCY_GROUP_ORDER[0]).toBe("runtime");

    expect(DEPENDENCY_MAX_MANIFESTS).toBe(1_000);
    expect(DEPENDENCY_MAX_DECLARATIONS_PER_MANIFEST).toBe(2_000);
    expect(DEPENDENCY_MAX_TOTAL_DECLARATIONS).toBe(5_000);
    expect(DEPENDENCY_MAX_DIAGNOSTICS_PER_MANIFEST).toBe(50);
    expect(DEPENDENCY_MAX_WARNINGS).toBe(100);
    expect(DEPENDENCY_MAX_LIMITATIONS).toBe(32);
    expect(DEPENDENCY_MAX_PATH_LENGTH).toBe(1_024);
    expect(DEPENDENCY_MAX_PACKAGE_ROOT_LENGTH).toBe(1_024);
    expect(DEPENDENCY_MAX_FORMAT_LENGTH).toBe(64);
    expect(DEPENDENCY_MAX_BLOB_SHA_LENGTH).toBe(64);
    expect(DEPENDENCY_MAX_NAME_LENGTH).toBe(256);
    expect(DEPENDENCY_MAX_CONSTRAINT_LENGTH).toBe(512);
    expect(DEPENDENCY_MAX_REASON_LENGTH).toBe(128);
    expect(DEPENDENCY_MAX_DIAGNOSTIC_CODE_LENGTH).toBe(64);
    expect(DEPENDENCY_MAX_DIAGNOSTIC_MESSAGE_LENGTH).toBe(512);
    expect(DEPENDENCY_MAX_LIMITATION_LENGTH).toBe(1_000);
  });

  test("uses null rather than fabricated zero for unavailable inventory evidence", () => {
    const inventory: DependencyInventoryDTO = {
      status: "unavailable",
      treeTruncated: false,
      treeTruncatedReason: null,
      packageRootCount: null,
      manifestCount: null,
      ecosystems: [],
      isLowerBound: false,
    };
    const summary: DependencyIntelligenceSummaryDTO = {
      parsedManifests: null,
      partialManifests: null,
      unsupportedManifests: null,
      unavailableManifests: null,
      tooLargeManifests: null,
      invalidManifests: null,
      notAnalyzedManifests: null,
      observedDeclarations: null,
    };

    expect(inventory.status).toBe("unavailable");
    expect(inventory.packageRootCount).toBeNull();
    expect(inventory.manifestCount).toBeNull();
    expect(summary.parsedManifests).toBeNull();
    expect(summary.observedDeclarations).toBeNull();
  });

  test("represents a detected but unsupported manifest without guessed declarations", () => {
    const manifest: DependencyManifestDTO = {
      detection: "detected",
      path: "Cargo.toml",
      packageRoot: "",
      ecosystem: "rust",
      format: null,
      blobSha: "a".repeat(40),
      sizeBytes: null,
      analysisStatus: "unsupported",
      statusReason: "parser_not_available",
      declarations: [],
      diagnostics: [
        {
          code: "parser_not_available",
          message: "No parser is available for this manifest format.",
          manifestPath: "Cargo.toml",
        },
      ],
    };

    expect(manifest.detection).toBe("detected");
    expect(manifest.analysisStatus).toBe("unsupported");
    expect(manifest.declarations).toEqual([]);
    expect(manifest.sizeBytes).toBeNull();
    expect(manifest.diagnostics[0]?.code).toBe("parser_not_available");
  });

  test("declares only constraints and bounded safe metadata, not installed or security claims", () => {
    const declaration: DependencyDeclarationDTO = {
      name: "example-package",
      ecosystem: "nodejs",
      manifestPath: "package.json",
      packageRoot: "",
      group: "runtime",
      constraint: "^1.0.0",
    };
    const diagnostic = {
      code: "sample",
      message: "sample diagnostic",
      manifestPath: null,
    };
    const dto: DependencyIntelligenceDTO = {
      schemaVersion: DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION,
      generatedAt: "2026-12-15T00:00:00.000Z",
      repository: {
        id: 1,
        name: "demo",
        fullName: "acme/demo",
        htmlUrl: "https://github.com/acme/demo",
      },
      inventory: {
        status: "present",
        treeTruncated: false,
        treeTruncatedReason: null,
        packageRootCount: 1,
        manifestCount: 1,
        ecosystems: [{ id: "nodejs", packageRootCount: 1 }],
        isLowerBound: false,
      },
      manifests: [
        {
          detection: "detected",
          path: "package.json",
          packageRoot: "",
          ecosystem: "nodejs",
          format: "node-package-json",
          blobSha: "b".repeat(40),
          sizeBytes: 64,
          analysisStatus: "parsed",
          statusReason: null,
          declarations: [declaration],
          diagnostics: [],
        },
      ],
      summary: {
        parsedManifests: 1,
        partialManifests: 0,
        unsupportedManifests: 0,
        unavailableManifests: 0,
        tooLargeManifests: 0,
        invalidManifests: 0,
        notAnalyzedManifests: 0,
        observedDeclarations: 1,
      },
      warnings: [diagnostic],
      limitations: [...DEPENDENCY_INTELLIGENCE_LIMITATIONS],
    };

    const forbiddenKeyPattern =
      /installed|resolved|vulnerab|security|freshness|severity|risk/i;
    const keys = [
      ...Object.keys(declaration),
      ...Object.keys(dto),
      ...Object.keys(dto.manifests[0] ?? {}),
      ...Object.keys(dto.summary),
      ...Object.keys(dto.inventory),
    ];
    for (const key of keys) {
      expect(forbiddenKeyPattern.test(key)).toBe(false);
    }

    const limitationText = dto.limitations.join(" ").toLowerCase();
    expect(limitationText).toContain("not installed or resolved");
    expect(limitationText).toContain("vulnerabilities");
    expect(limitationText).toContain("not treated as proof");
    expect(DEPENDENCY_INTELLIGENCE_LIMITATIONS).toHaveLength(3);
  });
});
