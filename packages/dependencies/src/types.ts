import type {
  DependencyEcosystemId,
  DependencyGroup,
  DependencyManifestDTO,
} from "@repopulse/shared";

/** Canonical parser format ids for the four Phase 5.6.1.2 parsers. */
export const DEPENDENCY_PARSER_FORMATS = {
  packageJson: "package-json",
  composerJson: "composer-json",
  goMod: "go-mod",
  requirementsTxt: "requirements-txt",
} as const;

export type DependencyParserFormat =
  (typeof DEPENDENCY_PARSER_FORMATS)[keyof typeof DEPENDENCY_PARSER_FORMATS];

/** Supported dependency group mapping is a fixed parser contract. */
export interface DependencyParserGroupMapping {
  readonly property: string;
  readonly group: DependencyGroup;
}

/**
 * Explicit manifest metadata supplied by the caller. `blobSha` and
 * `sizeBytes` are optional for pure parser use; omitted values are represented
 * as `""` and `null` in the manifest DTO respectively.
 */
export interface DependencyParserMetadata {
  path: string;
  packageRoot: string;
  blobSha?: string;
  sizeBytes?: number | null;
}

export type DependencyParser = (
  input: string,
  metadata: DependencyParserMetadata,
) => DependencyManifestDTO;

export type ParserEcosystem = DependencyEcosystemId;
