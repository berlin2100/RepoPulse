import type { DependencyManifestDTO } from "@repopulse/shared";

import { parseJsonManifest } from "./json-manifest";
import type {
  DependencyParserMetadata,
  DependencyParser,
} from "../types";
import { DEPENDENCY_PARSER_FORMATS } from "../types";

const COMPOSER_JSON_GROUPS = [
  { property: "require", group: "runtime" },
  { property: "require-dev", group: "development" },
] as const;

/**
 * Parse strict PHP composer.json dependency declarations.
 *
 * Supported groups: require (runtime) and require-dev (development). Only
 * string constraints are accepted. Repositories, scripts, autoload, conflict,
 * replace, provide, and platform configuration are ignored. Platform
 * requirement strings are preserved only as declared constraints, never as
 * installed package versions.
 */
export const parseComposerJson: DependencyParser = (
  input: string,
  metadata: DependencyParserMetadata,
): DependencyManifestDTO =>
  parseJsonManifest(input, metadata, {
    ecosystem: "php",
    format: DEPENDENCY_PARSER_FORMATS.composerJson,
    groups: COMPOSER_JSON_GROUPS,
  });
