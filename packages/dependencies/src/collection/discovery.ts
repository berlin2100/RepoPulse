import {
  DEPENDENCY_MAX_PATH_LENGTH,
  DEPENDENCY_MAX_WARNINGS,
  type DependencyDiagnosticDTO,
  type DependencyEcosystemId,
  type FileTreeEntryDTO,
} from "@repopulse/shared";

import { compareCodepoints } from "../sanitize";
import { DEPENDENCY_PARSER_FORMATS, type DependencyParserFormat } from "../types";
import {
  makeCollectionDiagnostic,
  sortAndBoundDiagnostics,
} from "./diagnostics";
import { DEPENDENCY_COLLECTION_MAX_DISCOVERED_MANIFESTS } from "./limits";
import type {
  DependencyDiscoveryResult,
  DiscoveredDependencyManifest,
} from "./types";

const GIT_BLOB_SHA_PATTERN = /^[0-9a-f]{40}$/;

interface ManifestDefinition {
  ecosystem: DependencyEcosystemId;
  format: DependencyParserFormat;
}

/**
 * Exact supported manifest basenames. Matching is on the final path segment
 * only, so files such as `package.json.bak`, `notpackage.json`, or
 * `requirements-dev.txt` are never treated as manifests.
 */
const MANIFEST_DEFINITIONS: ReadonlyMap<string, ManifestDefinition> = new Map([
  [
    "package.json",
    { ecosystem: "nodejs", format: DEPENDENCY_PARSER_FORMATS.packageJson },
  ],
  [
    "composer.json",
    { ecosystem: "php", format: DEPENDENCY_PARSER_FORMATS.composerJson },
  ],
  ["go.mod", { ecosystem: "go", format: DEPENDENCY_PARSER_FORMATS.goMod }],
  [
    "requirements.txt",
    {
      ecosystem: "python",
      format: DEPENDENCY_PARSER_FORMATS.requirementsTxt,
    },
  ],
]);

/**
 * Mirrors the established package-root exclusion vocabulary used by the
 * existing tree evidence detector. Matching is case-insensitive per complete
 * path segment, never a substring match.
 */
const EXCLUDED_PACKAGE_ROOT_SEGMENTS: ReadonlySet<string> = new Set([
  "node_modules",
  ".git",
  "vendor",
  "third_party",
  "bower_components",
  ".venv",
  "venv",
  "__pycache__",
  ".tox",
  "dist",
  "build",
  "out",
  "target",
  ".next",
  ".nuxt",
  ".cache",
]);

function isControlCharacter(code: number): boolean {
  return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
}

function basenameOf(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}

function packageRootOf(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

function hasExcludedSegment(path: string): boolean {
  for (const segment of path.split("/")) {
    if (EXCLUDED_PACKAGE_ROOT_SEGMENTS.has(segment.toLowerCase())) {
      return true;
    }
  }
  return false;
}

function isValidManifestPath(path: string): boolean {
  if (path.length === 0 || path.length > DEPENDENCY_MAX_PATH_LENGTH) {
    return false;
  }
  if (path.includes("\\")) return false;
  if (path.startsWith("/") || path.startsWith("~")) return false;
  if (/^[A-Za-z]:/.test(path)) return false;

  for (const segment of path.split("/")) {
    if (segment.length === 0 || segment === "." || segment === "..") {
      return false;
    }
    for (let index = 0; index < segment.length; index += 1) {
      if (isControlCharacter(segment.charCodeAt(index))) return false;
    }
  }
  return true;
}

function normalizeSize(value: number | null): number | null {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
    ? value
    : null;
}

/**
 * Discover supported dependency manifests from already collected tree entries.
 *
 * Only exact supported basenames, safe repository-relative blob paths, valid
 * 40-character lowercase Git blob SHAs, and `blob` entry types are accepted.
 * Excluded dependency/build directories are ignored silently. Duplicate paths
 * are collapsed deterministically with a diagnostic; output is sorted by
 * codepoint path order. No content is fetched or inspected here.
 */
export function discoverDependencyManifests(
  entries: readonly FileTreeEntryDTO[],
): DependencyDiscoveryResult {
  const candidates: DiscoveredDependencyManifest[] = [];
  const diagnostics: DependencyDiagnosticDTO[] = [];

  for (const entry of entries) {
    const path = typeof entry.path === "string" ? entry.path : "";
    if (path.length === 0) continue;

    const definition = MANIFEST_DEFINITIONS.get(basenameOf(path).toLowerCase());
    if (definition === undefined) continue;

    if (!isValidManifestPath(path)) {
      diagnostics.push(
        makeCollectionDiagnostic(
          "invalid_manifest_path",
          "Skipped a manifest candidate with an unsafe or malformed path.",
          null,
        ),
      );
      continue;
    }

    if (hasExcludedSegment(path)) continue;

    if (entry.type !== "blob") {
      diagnostics.push(
        makeCollectionDiagnostic(
          "unsupported_tree_entry",
          "Skipped a supported manifest path because its tree entry is not a blob.",
          path,
        ),
      );
      continue;
    }

    if (
      typeof entry.sha !== "string" ||
      !GIT_BLOB_SHA_PATTERN.test(entry.sha)
    ) {
      diagnostics.push(
        makeCollectionDiagnostic(
          "invalid_blob_sha",
          "Skipped a supported manifest path because its blob SHA is missing or invalid.",
          path,
        ),
      );
      continue;
    }

    candidates.push({
      path,
      packageRoot: packageRootOf(path),
      ecosystem: definition.ecosystem,
      format: definition.format,
      blobSha: entry.sha,
      sizeBytes: normalizeSize(entry.size),
    });
  }

  candidates.sort(
    (left, right) =>
      compareCodepoints(left.path, right.path) ||
      compareCodepoints(left.blobSha, right.blobSha),
  );

  const manifests: DiscoveredDependencyManifest[] = [];
  const seenPaths = new Map<string, string>();
  let truncated = false;

  for (const candidate of candidates) {
    const existingSha = seenPaths.get(candidate.path);
    if (existingSha !== undefined) {
      const sameSha = existingSha === candidate.blobSha;
      diagnostics.push(
        makeCollectionDiagnostic(
          sameSha ? "duplicate_manifest_path" : "conflicting_manifest_entry",
          sameSha
            ? "Ignored a duplicate tree entry for the same manifest path."
            : "Ignored a conflicting tree entry for the same manifest path.",
          candidate.path,
        ),
      );
      continue;
    }

    if (manifests.length >= DEPENDENCY_COLLECTION_MAX_DISCOVERED_MANIFESTS) {
      truncated = true;
      diagnostics.push(
        makeCollectionDiagnostic(
          "manifest_dto_limit_reached",
          "Additional supported manifests were omitted because the manifest record limit was reached.",
          null,
        ),
      );
      break;
    }

    seenPaths.set(candidate.path, candidate.blobSha);
    manifests.push(candidate);
  }

  return {
    manifests,
    diagnostics: sortAndBoundDiagnostics(diagnostics, DEPENDENCY_MAX_WARNINGS),
    truncated,
  };
}
