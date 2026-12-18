import {
  DEPENDENCY_PARSER_MAX_CONSTRAINT_LENGTH,
  DEPENDENCY_PARSER_MAX_NAME_LENGTH,
} from "./limits";

export function compareCodepoints(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function isControlCode(code: number): boolean {
  return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
}

/**
 * Strip control characters (C0, DEL, and C1). All other content is retained so
 * callers can apply format-specific validation and length bounds afterwards.
 */
export function sanitizeControlCharacters(raw: string): {
  value: string;
  changed: boolean;
} {
  let changed = false;
  let value = "";
  for (let index = 0; index < raw.length; index += 1) {
    const code = raw.charCodeAt(index);
    if (isControlCode(code)) {
      changed = true;
      continue;
    }
    value += raw[index] ?? "";
  }
  return { value, changed };
}

export function truncateToLength(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  let end = maxLength;
  const last = value.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return value.slice(0, end);
}

export type SanitizedNameResult =
  | { ok: true; value: string; changed: boolean }
  | { ok: false; reason: "empty_name" | "name_too_long" };

export function sanitizeDependencyName(rawName: string): SanitizedNameResult {
  const sanitized = sanitizeControlCharacters(rawName);
  const value = sanitized.value.trim();
  if (value.length === 0) return { ok: false, reason: "empty_name" };
  if (value.length > DEPENDENCY_PARSER_MAX_NAME_LENGTH) {
    return { ok: false, reason: "name_too_long" };
  }
  return { ok: true, value, changed: sanitized.changed };
}

export type SanitizedConstraintResult =
  | {
      ok: true;
      value: string;
      changed: boolean;
      truncated: boolean;
    }
  | { ok: false; reason: "empty_constraint" };

/**
 * Sanitize a declared constraint and truncate it transparently to the shared
 * constraint length bound. Truncation is reported to the caller via the
 * `truncated` flag so a diagnostic can be emitted.
 */
export function sanitizeConstraint(
  rawConstraint: string,
): SanitizedConstraintResult {
  const sanitized = sanitizeControlCharacters(rawConstraint);
  const trimmed = sanitized.value.trim();
  if (trimmed.length === 0) return { ok: false, reason: "empty_constraint" };

  const truncated = trimmed.length > DEPENDENCY_PARSER_MAX_CONSTRAINT_LENGTH;
  return {
    ok: true,
    value: truncated
      ? truncateToLength(trimmed, DEPENDENCY_PARSER_MAX_CONSTRAINT_LENGTH)
      : trimmed,
    changed: sanitized.changed,
    truncated,
  };
}

const SENSITIVE_QUERY_PATTERN =
  /(?:[?&](?:access_token|token|auth|authorization|password|passwd|secret|api_key|apikey|key)=)/i;

function isUriWhitespace(char: string): boolean {
  return /\s/.test(char);
}

/**
 * Detect URI-like strings with authority userinfo (for example
 * `https://user:token@host/...`) or sensitive query parameters. The check is
 * linear over the value and only answers a boolean; callers omit the value and
 * never echo it into diagnostics.
 */
export function containsCredentialBearingUriLikeValue(value: string): boolean {
  const lower = value.toLowerCase();
  let searchFrom = 0;

  for (;;) {
    const separator = lower.indexOf("://", searchFrom);
    if (separator === -1) return false;

    let authorityEnd = separator + 3;
    while (authorityEnd < value.length) {
      const char = value[authorityEnd] ?? "";
      if (isUriWhitespace(char) || char === "/" || char === "?" || char === "#") {
        break;
      }
      authorityEnd += 1;
    }

    const authority = value.slice(separator + 3, authorityEnd);
    if (authority.includes("@")) return true;

    let urlEnd = authorityEnd;
    while (urlEnd < value.length) {
      const char = value[urlEnd] ?? "";
      if (isUriWhitespace(char) || char === "," || char === ";" || char === ")" || char === '"' || char === "'") {
        break;
      }
      urlEnd += 1;
    }
    if (SENSITIVE_QUERY_PATTERN.test(value.slice(separator, urlEnd))) {
      return true;
    }

    searchFrom = separator + 3;
  }
}
