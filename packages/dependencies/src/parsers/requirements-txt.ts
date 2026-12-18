import type { DependencyManifestDTO } from "@repopulse/shared";

import { splitBoundedLines } from "../limits";
import {
  buildFailureResult,
  createParserContext,
} from "../parser-context";
import { containsCredentialBearingUriLikeValue } from "../sanitize";
import type {
  DependencyParser,
  DependencyParserMetadata,
} from "../types";
import { DEPENDENCY_PARSER_FORMATS } from "../types";

const SPECIFIER_OPERATORS = ["~=", "==", "!=", "<=", ">=", "<", ">"] as const;

function isAsciiAlphanumeric(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) ||
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a)
  );
}

function isNameCharacter(char: string): boolean {
  const code = char.charCodeAt(0);
  return (
    isAsciiAlphanumeric(code) ||
    char === "." ||
    char === "_" ||
    char === "-"
  );
}

function isWhitespaceCharacter(char: string): boolean {
  return char === " " || char === "\t" || char === "\f" || char === "\v";
}

function stripInlineComment(line: string): string {
  for (let index = 0; index < line.length; index += 1) {
    if (line[index] !== "#") continue;
    if (index === 0) return "";
    const previous = line[index - 1] ?? "";
    if (isWhitespaceCharacter(previous)) {
      return line.slice(0, index).trimEnd();
    }
  }
  return line;
}

function findInlineOptionToken(line: string): string | null {
  let index = 0;
  while (index < line.length) {
    const char = line[index] ?? "";
    if (!isWhitespaceCharacter(char)) {
      index += 1;
      continue;
    }
    while (index < line.length && isWhitespaceCharacter(line[index] ?? "")) {
      index += 1;
    }
    if (line[index] !== "-") continue;
    let end = index;
    while (
      end < line.length &&
      !isWhitespaceCharacter(line[end] ?? "")
    ) {
      end += 1;
    }
    return line.slice(index, end);
  }
  return null;
}

function requirementLineFailure(
  metadata: DependencyParserMetadata,
  reason: "input_too_large" | "line_too_long" | "too_many_lines",
): DependencyManifestDTO {
  const messages = {
    input_too_large: "Manifest input exceeds the 256 KiB parser limit.",
    line_too_long:
      "Manifest contains a line longer than the parser line limit.",
    too_many_lines:
      "Manifest contains more lines than the parser line limit.",
  } as const;
  return buildFailureResult(
    metadata,
    "python",
    DEPENDENCY_PARSER_FORMATS.requirementsTxt,
    "too_large",
    reason,
    reason,
    messages[reason],
  );
}

interface Preclassification {
  code: string;
  message: string;
}

function classifyUnsupportedLine(line: string): Preclassification | null {
  const lower = line.toLowerCase();

  if (line.endsWith("\\")) {
    return {
      code: "line_continuation_unsupported",
      message: "Line continuations are not supported.",
    };
  }

  if (line.startsWith("-")) {
    if (
      lower === "-r" ||
      lower.startsWith("-r ") ||
      lower.startsWith("-r\t") ||
      lower.startsWith("--requirement")
    ) {
      return {
        code: "include_directive_unsupported",
        message: "Include directives are not supported and are not followed.",
      };
    }
    if (
      lower === "-c" ||
      lower.startsWith("-c ") ||
      lower.startsWith("-c\t") ||
      lower.startsWith("--constraint")
    ) {
      return {
        code: "constraint_directive_unsupported",
        message: "Constraint directives are not supported and are not followed.",
      };
    }
    if (
      lower === "-e" ||
      lower.startsWith("-e ") ||
      lower.startsWith("-e\t") ||
      lower.startsWith("--editable")
    ) {
      return {
        code: "editable_requirement_unsupported",
        message: "Editable requirements are not supported.",
      };
    }
    if (lower.startsWith("--hash")) {
      return {
        code: "hash_option_unsupported",
        message: "Hash options are not supported.",
      };
    }
    return {
      code: "option_unsupported",
      message: "Option lines are not supported.",
    };
  }

  const inlineOption = findInlineOptionToken(line);
  if (inlineOption !== null) {
    if (inlineOption.toLowerCase().startsWith("--hash")) {
      return {
        code: "hash_option_unsupported",
        message: "Hash options are not supported.",
      };
    }
    return {
      code: "inline_options_unsupported",
      message: "Inline requirement options are not supported.",
    };
  }

  if (containsCredentialBearingUriLikeValue(line)) {
    return {
      code: "credential_uri_omitted",
      message:
        "Omitted a requirement line containing a credential-bearing URI-like value.",
    };
  }

  if (
    lower.startsWith("git+") ||
    lower.startsWith("hg+") ||
    lower.startsWith("svn+") ||
    lower.startsWith("bzr+") ||
    lower.startsWith("git@") ||
    lower.startsWith("git://") ||
    lower.startsWith("ssh://") ||
    lower.startsWith("svn://") ||
    lower.startsWith("hg://") ||
    lower.startsWith("bzr://")
  ) {
    return {
      code: "vcs_requirement_unsupported",
      message: "VCS requirement references are not supported.",
    };
  }

  if (line.includes("://")) {
    return {
      code: "direct_url_unsupported",
      message: "Direct URL requirements are not supported.",
    };
  }

  if (line.includes(";")) {
    return {
      code: "environment_marker_unsupported",
      message: "Environment markers are not supported.",
    };
  }

  if (line.startsWith("file:")) {
    return {
      code: "local_path_unsupported",
      message: "Local path requirements are not supported.",
    };
  }

  if (
    line === "." ||
    line === ".." ||
    line.startsWith("./") ||
    line.startsWith("../") ||
    line.startsWith("/") ||
    line.startsWith("~") ||
    line.startsWith("\\") ||
    /^[A-Za-z]:[\\/]/.test(line)
  ) {
    return {
      code: "local_path_unsupported",
      message: "Local path requirements are not supported.",
    };
  }

  if (line.includes("@")) {
    return {
      code: "direct_url_unsupported",
      message: "Direct URL requirements are not supported.",
    };
  }

  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(line)) {
    return {
      code: "direct_url_unsupported",
      message: "URL-like requirements are not supported.",
    };
  }

  if (line.includes("/") || line.includes("\\")) {
    return {
      code: "local_path_unsupported",
      message: "Local path requirements are not supported.",
    };
  }

  return null;
}

function parseExtras(
  line: string,
  startIndex: number,
): { ok: true; endIndex: number } | { ok: false } {
  let index = startIndex + 1;
  if (index >= line.length || line[index] === "]") return { ok: false };

  for (;;) {
    const segmentStart = index;
    while (index < line.length && isNameCharacter(line[index] ?? "")) {
      index += 1;
    }
    const segment = line.slice(segmentStart, index);
    if (
      segment.length === 0 ||
      !isAsciiAlphanumeric(segment.charCodeAt(0)) ||
      !isAsciiAlphanumeric(segment.charCodeAt(segment.length - 1))
    ) {
      return { ok: false };
    }

    const separator = line[index];
    if (separator === ",") {
      index += 1;
      if (index >= line.length || line[index] === "]") return { ok: false };
      continue;
    }
    if (separator === "]") {
      return { ok: true, endIndex: index + 1 };
    }
    return { ok: false };
  }
}

function isValidVersionToken(version: string): boolean {
  if (version.length === 0) return false;
  const firstCode = version.charCodeAt(0);
  if (firstCode < 0x30 || firstCode > 0x39) return false;
  for (let index = 1; index < version.length; index += 1) {
    const char = version[index] ?? "";
    if (
      !isAsciiAlphanumeric(char.charCodeAt(0)) &&
      char !== "." &&
      char !== "_" &&
      char !== "!" &&
      char !== "+" &&
      char !== "-" &&
      char !== "*"
    ) {
      return false;
    }
  }
  return true;
}

function parseSpecifier(rest: string): string | null {
  const segments = rest.split(",");
  if (segments.length === 0) return null;
  for (const rawSegment of segments) {
    const segment = rawSegment.trim();
    if (segment.length === 0) return null;

    let operator: string | null = null;
    for (const candidate of SPECIFIER_OPERATORS) {
      if (segment.startsWith(candidate)) {
        operator = candidate;
        break;
      }
    }
    if (operator === null) return null;

    const version = segment.slice(operator.length).trim();
    if (!isValidVersionToken(version)) return null;
  }
  return rest;
}

/**
 * Parse a conservative single-line subset of Python requirements.txt files.
 *
 * Supported forms are plain `package`, `package[extra1,extra2]`, and optional
 * simple version specifiers using `~=`, `==`, `!=`, `<=`, `>=`, `<`, or `>`
 * with comma-separated combinations. All accepted declarations use the
 * runtime group. Includes, constraints, editables, VCS/direct URLs, local
 * paths, environment markers, hashes, line continuations, inline options, and
 * other unsupported syntax are reported as bounded diagnostics and never
 * followed or executed.
 */
export const parseRequirementsTxt: DependencyParser = (
  input: string,
  metadata: DependencyParserMetadata,
): DependencyManifestDTO => {
  const split = splitBoundedLines(input);
  if (!split.ok) return requirementLineFailure(metadata, split.reason);

  const context = createParserContext(
    metadata,
    "python",
    DEPENDENCY_PARSER_FORMATS.requirementsTxt,
  );

  for (let index = 0; index < split.lines.length; index += 1) {
    const lineNumber = index + 1;
    const rawLine = split.lines[index] ?? "";
    let line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;

    line = stripInlineComment(line).trim();
    if (line.length === 0) continue;

    const unsupported = classifyUnsupportedLine(line);
    if (unsupported !== null) {
      context.addDiagnostic(
        unsupported.code,
        unsupported.message,
        lineNumber,
      );
      continue;
    }

    const nameStart = 0;
    if (
      line.length === 0 ||
      !isAsciiAlphanumeric(line.charCodeAt(nameStart))
    ) {
      context.addDiagnostic(
        "invalid_requirement_name",
        "Skipped a requirement line with an invalid package name.",
        lineNumber,
      );
      continue;
    }

    let cursor = 0;
    while (cursor < line.length && isNameCharacter(line[cursor] ?? "")) {
      cursor += 1;
    }
    const name = line.slice(0, cursor);
    if (!isAsciiAlphanumeric(name.charCodeAt(name.length - 1))) {
      context.addDiagnostic(
        "invalid_requirement_name",
        "Skipped a requirement line with an invalid package name.",
        lineNumber,
      );
      continue;
    }

    if (line[cursor] === "[") {
      const extras = parseExtras(line, cursor);
      if (!extras.ok) {
        context.addDiagnostic(
          "invalid_extras",
          "Skipped a requirement line with malformed extras.",
          lineNumber,
        );
        continue;
      }
      cursor = extras.endIndex;
    }

    const nextChar = line[cursor];
    if (
      nextChar !== undefined &&
      !isWhitespaceCharacter(nextChar) &&
      !nextChar.startsWith("=") &&
      !nextChar.startsWith("<") &&
      !nextChar.startsWith(">") &&
      !nextChar.startsWith("!") &&
      !nextChar.startsWith("~")
    ) {
      context.addDiagnostic(
        "invalid_requirement_name",
        "Skipped a requirement line with an invalid package name or suffix.",
        lineNumber,
      );
      continue;
    }

    const rest = line.slice(cursor).trim();
    let constraint: string | null = null;
    if (rest.length > 0) {
      const parsedConstraint = parseSpecifier(rest);
      if (parsedConstraint === null) {
        context.addDiagnostic(
          "invalid_specifier",
          "Skipped a requirement line with an unsupported version specifier.",
          lineNumber,
        );
        continue;
      }
      constraint = parsedConstraint;
    }

    context.addDeclaration({
      name,
      group: "runtime",
      constraint,
      lineNumber,
      dedupeName: name.toLowerCase(),
    });
  }

  return context.finish();
};
