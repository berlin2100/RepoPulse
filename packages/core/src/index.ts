import { PROJECT_NAME } from "@repopulse/shared";

export const CORE_PACKAGE_NAME = "@repopulse/core";
export const CORE_STATUS = "implemented" as const;

/** Short description of the core metrics package. */
export function describeCore(): string {
  return `${CORE_PACKAGE_NAME} (${PROJECT_NAME}) — deterministic repository metrics`;
}

export {
  DEFAULT_METRIC_OPTIONS,
  resolveMetricOptions,
  type MetricOptions,
  type ResolvedMetricOptions,
} from "./options";

export { DAY_MS, clamp, daysBetween, parseTimestamp, roundTwo } from "./time";

export {
  detectCoverageConfigFiles,
  detectDependencyManifests,
  detectDocumentationEvidence,
  detectGithubWorkflows,
  detectLintConfigFiles,
  detectOtherCiFiles,
  detectTestConfigFiles,
  detectTestFiles,
  detectTypecheckConfigFiles,
  matchesRootFile,
  type DependencyManifestEvidence,
  type DocumentationTreeEvidence,
  type PackageEcosystemId,
} from "./tree-evidence";

export {
  extractRepositoryMetrics,
  type CommitMetrics,
  type CommunityMetrics,
  type DocumentationMetrics,
  type MaintenanceMetrics,
  type RepositoryMetrics,
  type TestingMetrics,
} from "./metrics";

export {
  extractCodeQualityObservations,
} from "./code-quality";
