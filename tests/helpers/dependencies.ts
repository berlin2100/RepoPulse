import {
  DEPENDENCY_INTELLIGENCE_LIMITATIONS,
  type DependencyIntelligenceDTO,
  type DependencyIntelligenceSummaryDTO,
} from "@repopulse/shared";

function emptySummary(): DependencyIntelligenceSummaryDTO {
  return {
    parsedManifests: 0,
    partialManifests: 0,
    unsupportedManifests: 0,
    unavailableManifests: 0,
    tooLargeManifests: 0,
    invalidManifests: 0,
    notAnalyzedManifests: 0,
    observedDeclarations: 0,
  };
}

function nullSummary(): DependencyIntelligenceSummaryDTO {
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

export function makeDependencyDTO(): DependencyIntelligenceDTO {
  return {
    schemaVersion: "1.0",
    generatedAt: "2026-12-16T00:00:00.000Z",
    repository: {
      id: 424242,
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
        format: "package-json",
        blobSha: "a".repeat(40),
        sizeBytes: 123,
        analysisStatus: "parsed",
        statusReason: null,
        declarations: [
          {
            name: "react",
            ecosystem: "nodejs",
            manifestPath: "package.json",
            packageRoot: "",
            group: "runtime",
            constraint: "^18.2.0",
          },
        ],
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
    warnings: [],
    limitations: [...DEPENDENCY_INTELLIGENCE_LIMITATIONS],
  };
}

export function makeEmptyDependencyDTO(
  status: "missing" | "unavailable",
): DependencyIntelligenceDTO {
  const base = makeDependencyDTO();
  if (status === "unavailable") {
    return {
      ...base,
      inventory: {
        status,
        treeTruncated: false,
        treeTruncatedReason: null,
        packageRootCount: null,
        manifestCount: null,
        ecosystems: [],
        isLowerBound: false,
      },
      manifests: [],
      summary: nullSummary(),
    };
  }
  return {
    ...base,
    inventory: {
      status,
      treeTruncated: false,
      treeTruncatedReason: null,
      packageRootCount: 0,
      manifestCount: 0,
      ecosystems: [],
      isLowerBound: false,
    },
    manifests: [],
    summary: emptySummary(),
  };
}

export function makeMixedDependencyDTO(): DependencyIntelligenceDTO {
  return {
    schemaVersion: "1.0",
    generatedAt: "2026-12-16T12:30:00.000Z",
    repository: {
      id: 7,
      name: "demo",
      fullName: "acme/demo",
      htmlUrl: "https://github.com/acme/demo",
    },
    inventory: {
      status: "present",
      treeTruncated: true,
      treeTruncatedReason: "entry_limit",
      packageRootCount: 2,
      manifestCount: 2,
      ecosystems: [
        { id: "nodejs", packageRootCount: 1 },
        { id: "python", packageRootCount: 1 },
      ],
      isLowerBound: true,
    },
    manifests: [
      {
        detection: "detected",
        path: "package.json",
        packageRoot: "",
        ecosystem: "nodejs",
        format: "package-json",
        blobSha: "b".repeat(40),
        sizeBytes: 2_048,
        analysisStatus: "parsed",
        statusReason: null,
        declarations: [
          {
            name: "react",
            ecosystem: "nodejs",
            manifestPath: "package.json",
            packageRoot: "",
            group: "runtime",
            constraint: "^18.2.0",
          },
          {
            name: "typescript",
            ecosystem: "nodejs",
            manifestPath: "package.json",
            packageRoot: "",
            group: "development",
            constraint: "^5.9.0",
          },
        ],
        diagnostics: [],
      },
      {
        detection: "detected",
        path: "services/api/requirements.txt",
        packageRoot: "services/api",
        ecosystem: "python",
        format: "requirements-txt",
        blobSha: "c".repeat(40),
        sizeBytes: 512,
        analysisStatus: "partial",
        statusReason: "unsupported_syntax",
        declarations: [
          {
            name: "requests",
            ecosystem: "python",
            manifestPath: "services/api/requirements.txt",
            packageRoot: "services/api",
            group: "runtime",
            constraint: ">=2.31,<3",
          },
        ],
        diagnostics: [
          {
            code: "unsupported_requirements_syntax",
            message: "Unsupported requirement syntax was not interpreted.",
            manifestPath: "services/api/requirements.txt",
          },
        ],
      },
    ],
    summary: {
      parsedManifests: 1,
      partialManifests: 1,
      unsupportedManifests: 0,
      unavailableManifests: 0,
      tooLargeManifests: 0,
      invalidManifests: 0,
      notAnalyzedManifests: 0,
      observedDeclarations: 3,
    },
    warnings: [
      {
        code: "tree_truncated",
        message: "The collected repository tree was truncated by the entry limit.",
        manifestPath: null,
      },
    ],
    limitations: [...DEPENDENCY_INTELLIGENCE_LIMITATIONS],
  };
}
