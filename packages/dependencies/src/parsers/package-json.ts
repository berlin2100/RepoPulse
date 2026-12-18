import type { DependencyManifestDTO } from "@repopulse/shared";

import { parseJsonManifest } from "./json-manifest";
import type {
  DependencyParserMetadata,
  DependencyParser,
} from "../types";
import { DEPENDENCY_PARSER_FORMATS } from "../types";

const PACKAGE_JSON_GROUPS = [
  { property: "dependencies", group: "runtime" },
  { property: "devDependencies", group: "development" },
  { property: "peerDependencies", group: "peer" },
  { property: "optionalDependencies", group: "optional" },
] as const;

/**
 * Parse strict Node.js package.json dependency declarations.
 *
 * Supported groups: dependencies (runtime), devDependencies (development),
 * peerDependencies (peer), optionalDependencies (optional). Scripts,
 * workspaces, overrides, resolutions, bundled dependencies, and package-manager
 * metadata are ignored. Lockfile resolution is never inferred.
 */
export const parsePackageJson: DependencyParser = (
  input: string,
  metadata: DependencyParserMetadata,
): DependencyManifestDTO =>
  parseJsonManifest(input, metadata, {
    ecosystem: "nodejs",
    format: DEPENDENCY_PARSER_FORMATS.packageJson,
    groups: PACKAGE_JSON_GROUPS,
  });
