/**
 * Fixed parser resource limits.
 *
 * Limits are intentionally constants in this phase: no environment
 * configuration or caller-supplied overrides are supported.
 */

import {
  DEPENDENCY_MAX_CONSTRAINT_LENGTH,
  DEPENDENCY_MAX_DECLARATIONS_PER_MANIFEST,
  DEPENDENCY_MAX_DIAGNOSTICS_PER_MANIFEST,
  DEPENDENCY_MAX_NAME_LENGTH,
} from "@repopulse/shared";

/** Maximum UTF-8 parser input size: 256 KiB. */
export const DEPENDENCY_PARSER_MAX_INPUT_BYTES = 256 * 1024;
/** Maximum logical lines for line-oriented manifests. */
export const DEPENDENCY_PARSER_MAX_LINES = 10_000;
/** Maximum UTF-16 code units in one line for line-oriented manifests. */
export const DEPENDENCY_PARSER_MAX_LINE_LENGTH = 2_048;
/** Maximum whitespace-delimited tokens scanned by the Go parser. */
export const DEPENDENCY_PARSER_MAX_TOKENS = 20_000;

export const DEPENDENCY_PARSER_MAX_NAME_LENGTH = DEPENDENCY_MAX_NAME_LENGTH;
export const DEPENDENCY_PARSER_MAX_CONSTRAINT_LENGTH =
  DEPENDENCY_MAX_CONSTRAINT_LENGTH;
export const DEPENDENCY_PARSER_MAX_DECLARATIONS =
  DEPENDENCY_MAX_DECLARATIONS_PER_MANIFEST;
export const DEPENDENCY_PARSER_MAX_DIAGNOSTICS =
  DEPENDENCY_MAX_DIAGNOSTICS_PER_MANIFEST;

/**
 * Check the UTF-8 byte length without allocating an encoded copy. The loop
 * stops as soon as the limit is exceeded, so oversized input is bounded work.
 */
export function exceedsInputByteLimit(text: string): boolean {
  if (text.length > DEPENDENCY_PARSER_MAX_INPUT_BYTES) return true;

  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
    if (bytes > DEPENDENCY_PARSER_MAX_INPUT_BYTES) return true;
  }
  return false;
}

export type BoundedLinesFailureReason =
  | "input_too_large"
  | "line_too_long"
  | "too_many_lines";

export type BoundedLinesResult =
  | { ok: true; lines: string[] }
  | { ok: false; reason: BoundedLinesFailureReason };

/**
 * Split a bounded manifest into logical lines after enforcing the input byte,
 * line count, and line length limits. A final line terminator does not create
 * an extra logical line.
 */
export function splitBoundedLines(text: string): BoundedLinesResult {
  if (exceedsInputByteLimit(text)) {
    return { ok: false, reason: "input_too_large" };
  }

  const lines = text.split(/\r\n|\n|\r/);
  if (
    text.length > 0 &&
    (text.endsWith("\n") || text.endsWith("\r")) &&
    lines.length > 0
  ) {
    lines.pop();
  }

  if (lines.length > DEPENDENCY_PARSER_MAX_LINES) {
    return { ok: false, reason: "too_many_lines" };
  }

  for (const line of lines) {
    if (line.length > DEPENDENCY_PARSER_MAX_LINE_LENGTH) {
      return { ok: false, reason: "line_too_long" };
    }
  }

  return { ok: true, lines };
}
