import type { DependencyManifestDTO } from "@repopulse/shared";

import {
  DEPENDENCY_PARSER_MAX_TOKENS,
  splitBoundedLines,
} from "../limits";
import {
  buildFailureResult,
  createParserContext,
} from "../parser-context";
import type {
  DependencyParser,
  DependencyParserMetadata,
} from "../types";
import { DEPENDENCY_PARSER_FORMATS } from "../types";

const IGNORED_DIRECTIVES = new Set([
  "module",
  "go",
  "toolchain",
  "replace",
  "exclude",
  "retract",
  "tool",
]);

function goLineFailure(
  metadata: DependencyParserMetadata,
  reason:
    | "input_too_large"
    | "line_too_long"
    | "too_many_lines"
    | "too_many_tokens",
): DependencyManifestDTO {
  const messages = {
    input_too_large: "Manifest input exceeds the 256 KiB parser limit.",
    line_too_long:
      "Manifest contains a line longer than the parser line limit.",
    too_many_lines:
      "Manifest contains more lines than the parser line limit.",
    too_many_tokens:
      "Manifest contains more tokens than the parser token limit.",
  } as const;
  return buildFailureResult(
    metadata,
    "go",
    DEPENDENCY_PARSER_FORMATS.goMod,
    "too_large",
    reason,
    reason,
    messages[reason],
  );
}

function splitGoLine(rawLine: string): {
  code: string;
  indirect: boolean;
} {
  const trimmed = rawLine.trim();
  if (trimmed.length === 0 || trimmed.startsWith("//")) {
    return { code: "", indirect: false };
  }

  let commentIndex = -1;
  for (let index = 0; index < trimmed.length - 1; index += 1) {
    if (trimmed[index] !== "/" || trimmed[index + 1] !== "/") continue;
    const previous = trimmed[index - 1] ?? "";
    if (previous === " " || previous === "\t") {
      commentIndex = index;
      break;
    }
  }
  if (commentIndex === -1) {
    return { code: trimmed, indirect: false };
  }

  const code = trimmed.slice(0, commentIndex).trimEnd();
  const comment = trimmed.slice(commentIndex).trimEnd();
  return { code, indirect: comment === "// indirect" };
}

/**
 * Parse a conservative subset of Go go.mod require declarations.
 *
 * Supported: single-line `require module version`, parenthesized
 * `require (...) blocks`, whitespace/comments, and the exact trailing
 * `// indirect` marker. Other standard directives (go, toolchain, replace,
 * exclude, retract, tool) are ignored without resolution, including their
 * parenthesized blocks. Version tokens are preserved only as declared
 * constraints and are never resolved or interpreted as pseudo-versions.
 */
export const parseGoMod: DependencyParser = (
  input: string,
  metadata: DependencyParserMetadata,
): DependencyManifestDTO => {
  const split = splitBoundedLines(input);
  if (!split.ok) return goLineFailure(metadata, split.reason);

  const context = createParserContext(
    metadata,
    "go",
    DEPENDENCY_PARSER_FORMATS.goMod,
  );

  let tokenCount = 0;
  let inRequireBlock = false;
  let inIgnoredBlock = false;

  const addRequireDeclaration = (
    moduleToken: string,
    versionToken: string,
    lineNumber: number,
    indirect: boolean,
  ): void => {
    context.addDeclaration({
      name: moduleToken,
      group: indirect ? "indirect" : "runtime",
      constraint: versionToken,
      lineNumber,
      dedupeName: moduleToken,
    });
  };

  for (let index = 0; index < split.lines.length; index += 1) {
    const lineNumber = index + 1;
    const rawLine = split.lines[index] ?? "";
    const line = splitGoLine(rawLine);
    if (line.code.length === 0) continue;

    const tokens = line.code.split(/[ \t]+/);
    tokenCount += tokens.length;
    if (tokenCount > DEPENDENCY_PARSER_MAX_TOKENS) {
      return goLineFailure(metadata, "too_many_tokens");
    }

    if (inIgnoredBlock) {
      if (tokens.length === 1 && tokens[0] === ")") {
        inIgnoredBlock = false;
      }
      continue;
    }

    if (inRequireBlock) {
      if (tokens.length === 1 && tokens[0] === ")") {
        inRequireBlock = false;
        continue;
      }
      if (tokens[0] === ")") {
        context.addDiagnostic(
          "unexpected_tokens",
          "Unexpected tokens after the require block terminator.",
          lineNumber,
        );
        continue;
      }
      if (tokens.length === 1) {
        context.addDiagnostic(
          "missing_version",
          "Require line is missing a version constraint.",
          lineNumber,
        );
        continue;
      }
      if (tokens.length > 2) {
        context.addDiagnostic(
          "unexpected_tokens",
          "Require line has unexpected trailing tokens.",
          lineNumber,
        );
        continue;
      }
      addRequireDeclaration(
        tokens[0] ?? "",
        tokens[1] ?? "",
        lineNumber,
        line.indirect,
      );
      continue;
    }

    const head = tokens[0] ?? "";
    if (head === "require") {
      if (tokens.length === 1) {
        context.addDiagnostic(
          "malformed_require",
          "Incomplete require directive.",
          lineNumber,
        );
        continue;
      }
      if (tokens[1] === "(") {
        if (tokens.length === 2) {
          inRequireBlock = true;
        } else {
          context.addDiagnostic(
            "malformed_require_block",
            "Malformed parenthesized require block start.",
            lineNumber,
          );
        }
        continue;
      }
      if (tokens.length === 2) {
        context.addDiagnostic(
          "missing_version",
          "Require line is missing a version constraint.",
          lineNumber,
        );
        continue;
      }
      if (tokens.length > 3) {
        context.addDiagnostic(
          "unexpected_tokens",
          "Require line has unexpected trailing tokens.",
          lineNumber,
        );
        continue;
      }
      addRequireDeclaration(
        tokens[1] ?? "",
        tokens[2] ?? "",
        lineNumber,
        line.indirect,
      );
      continue;
    }

    if (IGNORED_DIRECTIVES.has(head)) {
      if (tokens.length === 2 && tokens[1] === "(") {
        inIgnoredBlock = true;
      }
      continue;
    }

    if (head === ")") {
      context.addDiagnostic(
        "unexpected_closing_paren",
        "Unexpected closing parenthesis outside a require block.",
        lineNumber,
      );
      continue;
    }

    context.addDiagnostic(
      "unsupported_directive",
      "Unrecognized top-level Go directive.",
      lineNumber,
    );
  }

  if (inRequireBlock) {
    context.addDiagnostic(
      "unclosed_require_block",
      "Parenthesized require block was not closed before the end of the manifest.",
    );
  }

  return context.finish();
};
