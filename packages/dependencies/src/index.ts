export const DEPENDENCIES_PACKAGE_NAME = "@repopulse/dependencies";
export const DEPENDENCIES_STATUS = "implemented" as const;

export {
  DEPENDENCY_PARSER_MAX_CONSTRAINT_LENGTH,
  DEPENDENCY_PARSER_MAX_DECLARATIONS,
  DEPENDENCY_PARSER_MAX_DIAGNOSTICS,
  DEPENDENCY_PARSER_MAX_INPUT_BYTES,
  DEPENDENCY_PARSER_MAX_LINE_LENGTH,
  DEPENDENCY_PARSER_MAX_LINES,
  DEPENDENCY_PARSER_MAX_NAME_LENGTH,
  DEPENDENCY_PARSER_MAX_TOKENS,
} from "./limits";

export {
  DEPENDENCY_PARSER_FORMATS,
  type DependencyParser,
  type DependencyParserFormat,
  type DependencyParserMetadata,
} from "./types";

export {
  parseComposerJson,
  parseGoMod,
  parsePackageJson,
  parseRequirementsTxt,
} from "./parsers";

export {
  DEPENDENCY_COLLECTION_MAX_DISCOVERED_MANIFESTS,
  DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS,
  DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES,
  DEPENDENCY_COLLECTION_MAX_TOTAL_BYTES,
  DEPENDENCY_COLLECTION_MAX_TOTAL_DECLARATIONS,
  collectDependencyManifests,
  createGitHubBlobTextFetcher,
  discoverDependencyManifests,
  type DependencyBlobFetchOptions,
  type DependencyBlobTextFetcher,
  type DependencyCollectionInput,
  type DependencyDiscoveryResult,
  type DiscoveredDependencyManifest,
} from "./collection";
