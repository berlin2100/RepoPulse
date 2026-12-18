import type { DependencyManifestDTO } from "@repopulse/shared";

import { exceedsInputByteLimit } from "../limits";
import {
  buildFailureResult,
  createParserContext,
  type ParserContext,
} from "../parser-context";
import type {
  DependencyParserFormat,
  DependencyParserGroupMapping,
  DependencyParserMetadata,
  ParserEcosystem,
} from "../types";

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isJsonWhitespace(char: string): boolean {
  return char === " " || char === "\t" || char === "\n" || char === "\r";
}

function skipJsonWhitespace(text: string, start: number): number {
  let index = start;
  while (
    index < text.length &&
    isJsonWhitespace(text[index] ?? "")
  ) {
    index += 1;
  }
  return index;
}

function scanJsonStringEnd(text: string, start: number): number {
  let index = start + 1;
  while (index < text.length) {
    const char = text[index];
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === '"') return index + 1;
    index += 1;
  }
  return -1;
}

function skipJsonValue(text: string, start: number): number {
  const first = text[start];
  if (first === '"') {
    const end = scanJsonStringEnd(text, start);
    return end === -1 ? text.length : end;
  }

  if (first !== "{" && first !== "[") {
    let index = start;
    while (index < text.length) {
      const char = text[index] ?? "";
      if (
        isJsonWhitespace(char) ||
        char === "," ||
        char === "]" ||
        char === "}"
      ) {
        break;
      }
      index += 1;
    }
    return index;
  }

  let depth = 0;
  let index = start;
  while (index < text.length) {
    const char = text[index];
    if (char === '"') {
      const end = scanJsonStringEnd(text, index);
      if (end === -1) return text.length;
      index = end;
      continue;
    }
    if (char === "{" || char === "[") {
      depth += 1;
    } else if (char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
    index += 1;
  }
  return text.length;
}

function decodeJsonStringToken(text: string, start: number, end: number): string {
  return JSON.parse(text.slice(start, end)) as string;
}

type ScannedGroupEntry =
  | { kind: "entry"; name: string; constraint: string }
  | { kind: "invalid_constraint" };

interface ScannedJsonManifest {
  groups: Map<string, ScannedGroupEntry[]>;
  invalidGroups: Set<string>;
  duplicateGroups: Set<string>;
}

/**
 * Extract raw supported-group members from validated JSON with a linear
 * scanner. This preserves duplicate keys in supported objects (which
 * `JSON.parse` would silently collapse) and avoids constructing arbitrary
 * nested objects from untrusted input.
 */
function scanJsonManifest(
  input: string,
  groups: readonly DependencyParserGroupMapping[],
): ScannedJsonManifest {
  const supported = new Map(groups.map((mapping) => [mapping.property, mapping]));
  const result: ScannedJsonManifest = {
    groups: new Map(),
    invalidGroups: new Set(),
    duplicateGroups: new Set(),
  };
  const seenRootProperties = new Set<string>();

  let index = skipJsonWhitespace(input, 0);
  // Caller has already confirmed that JSON.parse returned a JSON object.
  index += 1; // consume opening "{"
  index = skipJsonWhitespace(input, index);
  if (input[index] === "}") return result;

  for (;;) {
    const keyStart = index;
    const keyEnd = scanJsonStringEnd(input, keyStart);
    if (keyEnd === -1) return result;
    const property = decodeJsonStringToken(input, keyStart, keyEnd);
    index = skipJsonWhitespace(input, keyEnd);
    index += 1; // consume ":"
    index = skipJsonWhitespace(input, index);

    const mapping = supported.get(property);
    if (mapping === undefined) {
      index = skipJsonValue(input, index);
    } else {
      if (seenRootProperties.has(property)) {
        result.duplicateGroups.add(property);
      } else {
        seenRootProperties.add(property);
      }
      if (input[index] !== "{") {
        result.invalidGroups.add(property);
        index = skipJsonValue(input, index);
      } else {
        if (!result.groups.has(property)) {
          result.groups.set(property, []);
        }
        const entries = result.groups.get(property) ?? [];
        index += 1; // consume opening "{"
        index = skipJsonWhitespace(input, index);
        if (input[index] !== "}") {
          for (;;) {
            const nameStart = index;
            const nameEnd = scanJsonStringEnd(input, nameStart);
            if (nameEnd === -1) return result;
            const dependencyName = decodeJsonStringToken(
              input,
              nameStart,
              nameEnd,
            );
            index = skipJsonWhitespace(input, nameEnd);
            index += 1; // consume ":"
            index = skipJsonWhitespace(input, index);
            if (input[index] === '"') {
              const constraintEnd = scanJsonStringEnd(input, index);
              if (constraintEnd === -1) return result;
              const constraint = decodeJsonStringToken(
                input,
                index,
                constraintEnd,
              );
              entries.push({
                kind: "entry",
                name: dependencyName,
                constraint,
              });
              index = constraintEnd;
            } else {
              entries.push({ kind: "invalid_constraint" });
              index = skipJsonValue(input, index);
            }
            index = skipJsonWhitespace(input, index);
            if (input[index] === ",") {
              index = skipJsonWhitespace(input, index + 1);
              continue;
            }
            if (input[index] === "}") {
              index += 1;
              break;
            }
            return result;
          }
        } else {
          index += 1; // consume closing "}" of empty group object
        }
      }
    }

    index = skipJsonWhitespace(input, index);
    if (input[index] === ",") {
      index = skipJsonWhitespace(input, index + 1);
      continue;
    }
    if (input[index] === "}") {
      index += 1;
    }
    return result;
  }
}

function applyScannedGroup(
  context: ParserContext,
  property: string,
  group: DependencyParserGroupMapping["group"],
  duplicate: boolean,
  invalid: boolean,
  entries: ScannedGroupEntry[] | undefined,
): void {
  if (duplicate) {
    context.addDiagnostic(
      "duplicate_json_key",
      `Supported dependency group "${property}" appeared more than once; entries from all occurrences were preserved.`,
    );
  }
  if (invalid) {
    context.addDiagnostic(
      "invalid_group",
      `Supported dependency group "${property}" must be a JSON object.`,
    );
  }
  if (entries === undefined) return;
  for (const entry of entries) {
    if (entry.kind === "invalid_constraint") {
      context.addDiagnostic(
        "invalid_constraint_type",
        `Skipped a dependency entry in "${property}" because its constraint is not a string.`,
      );
      continue;
    }
    context.addDeclaration({
      name: entry.name,
      group,
      constraint: entry.constraint,
    });
  }
}

interface JsonManifestOptions {
  ecosystem: ParserEcosystem;
  format: DependencyParserFormat;
  groups: readonly DependencyParserGroupMapping[];
}

/**
 * Shared strict-JSON object extractor for package.json and composer.json.
 * Only own properties of supported group objects are read, using a linear
 * raw scanner on validated JSON so hostile names like `__proto__`,
 * `constructor`, and `prototype` are ordinary bounded dependency names and
 * duplicate JSON keys in supported objects are preserved with diagnostics.
 */
export function parseJsonManifest(
  input: string,
  metadata: DependencyParserMetadata,
  options: JsonManifestOptions,
): DependencyManifestDTO {
  if (exceedsInputByteLimit(input)) {
    return buildFailureResult(
      metadata,
      options.ecosystem,
      options.format,
      "too_large",
      "input_too_large",
      "input_too_large",
      "Manifest input exceeds the 256 KiB parser limit.",
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    return buildFailureResult(
      metadata,
      options.ecosystem,
      options.format,
      "invalid",
      "invalid_json",
      "invalid_json",
      "Manifest is not valid JSON.",
    );
  }

  if (!isJsonObject(parsed)) {
    return buildFailureResult(
      metadata,
      options.ecosystem,
      options.format,
      "invalid",
      "invalid_root",
      "invalid_root",
      "Manifest root must be a JSON object.",
    );
  }

  const context = createParserContext(
    metadata,
    options.ecosystem,
    options.format,
  );
  const scanned = scanJsonManifest(input, options.groups);
  for (const mapping of options.groups) {
    applyScannedGroup(
      context,
      mapping.property,
      mapping.group,
      scanned.duplicateGroups.has(mapping.property),
      scanned.invalidGroups.has(mapping.property),
      scanned.groups.get(mapping.property),
    );
  }
  return context.finish();
}
