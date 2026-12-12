/**
 * Strict parser for GitHub repository identifiers.
 *
 * Accepted forms:
 *   owner/repository
 *   https://github.com/owner/repository
 *   https://github.com/owner/repository/   (single trailing slash)
 *
 * Rejected: other hosts, http, credentials, ports, query strings, fragments,
 * extra path segments, filesystem paths, and invalid owner/repository names.
 */

export type RepositoryInputErrorCode =
  | "invalid_type"
  | "empty_input"
  | "invalid_format"
  | "unsupported_host"
  | "insecure_protocol"
  | "query_or_fragment"
  | "missing_name"
  | "extra_segments"
  | "invalid_owner"
  | "invalid_repository";

export class RepositoryInputError extends Error {
  readonly code: RepositoryInputErrorCode;

  constructor(code: RepositoryInputErrorCode, message: string) {
    super(message);
    this.name = "RepositoryInputError";
    this.code = code;
  }
}

export interface RepositoryRef {
  owner: string;
  name: string;
  /** `owner/name` exactly as supplied after normalization. */
  fullName: string;
  /** Canonical GitHub URL without a trailing slash. */
  canonicalUrl: string;
}

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPOSITORY_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

function validateOwner(owner: string): string {
  if (
    owner.length === 0 ||
    owner.length > 39 ||
    !OWNER_PATTERN.test(owner) ||
    owner.includes("--")
  ) {
    throw new RepositoryInputError(
      "invalid_owner",
      "Owner must be 1-39 characters of letters, digits, or single hyphens, and cannot start or end with a hyphen.",
    );
  }
  return owner;
}

function validateRepository(name: string): string {
  if (
    !REPOSITORY_PATTERN.test(name) ||
    name === "." ||
    name === ".." ||
    name.endsWith(".git")
  ) {
    throw new RepositoryInputError(
      "invalid_repository",
      "Repository name must be 1-100 characters using letters, digits, dots, underscores, or hyphens.",
    );
  }
  return name;
}

function buildRef(owner: string, name: string): RepositoryRef {
  const validOwner = validateOwner(owner);
  const validName = validateRepository(name);
  return {
    owner: validOwner,
    name: validName,
    fullName: `${validOwner}/${validName}`,
    canonicalUrl: `https://github.com/${validOwner}/${validName}`,
  };
}

function parseUrlCandidate(input: string): RepositoryRef {
  if (input.includes("?")) {
    throw new RepositoryInputError(
      "query_or_fragment",
      "GitHub repository URLs must not include a query string.",
    );
  }
  if (input.includes("#")) {
    throw new RepositoryInputError(
      "query_or_fragment",
      "GitHub repository URLs must not include a fragment.",
    );
  }

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new RepositoryInputError("invalid_format", "Invalid GitHub URL.");
  }

  if (url.protocol !== "https:") {
    throw new RepositoryInputError(
      "insecure_protocol",
      "Only https://github.com URLs are accepted.",
    );
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new RepositoryInputError(
      "invalid_format",
      "GitHub URLs must not contain credentials.",
    );
  }
  if (url.port.length > 0) {
    throw new RepositoryInputError(
      "invalid_format",
      "GitHub URLs must not specify a port.",
    );
  }
  if (url.hostname.toLowerCase() !== "github.com") {
    throw new RepositoryInputError(
      "unsupported_host",
      "Only github.com repository URLs are accepted.",
    );
  }
  if (url.search.length > 0 || url.hash.length > 0) {
    throw new RepositoryInputError(
      "query_or_fragment",
      "GitHub repository URLs must not include a query string or fragment.",
    );
  }

  const rawSegments = url.pathname.split("/").filter((segment) => segment.length > 0);
  if (rawSegments.length < 2) {
    throw new RepositoryInputError(
      "missing_name",
      "GitHub URL must include both an owner and a repository name.",
    );
  }
  if (rawSegments.length > 2) {
    throw new RepositoryInputError(
      "extra_segments",
      "GitHub URL must point to a repository root, not a subpath.",
    );
  }

  let decoded: string[];
  try {
    decoded = rawSegments.map((segment) => decodeURIComponent(segment));
  } catch {
    throw new RepositoryInputError(
      "invalid_format",
      "GitHub URL contains invalid percent-encoding.",
    );
  }

  const [owner, name] = decoded;
  if (owner === undefined || name === undefined) {
    throw new RepositoryInputError(
      "missing_name",
      "GitHub URL must include both an owner and a repository name.",
    );
  }
  if (owner.includes("/") || name.includes("/") || name.includes("\\")) {
    throw new RepositoryInputError(
      "invalid_format",
      "Encoded path separators are not allowed.",
    );
  }

  return buildRef(owner, name);
}

/**
 * Parse and validate a repository identifier. Throws `RepositoryInputError`
 * with a typed code on invalid input.
 */
export function parseRepositoryInput(input: unknown): RepositoryRef {
  if (typeof input !== "string") {
    throw new RepositoryInputError(
      "invalid_type",
      "Repository must be a string.",
    );
  }

  const trimmed = input.trim();
  if (trimmed.length === 0) {
    throw new RepositoryInputError("empty_input", "Repository is required.");
  }
  if (
    trimmed.includes("\u0000") ||
    trimmed.includes("\\") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("~") ||
    trimmed.startsWith(".")
  ) {
    throw new RepositoryInputError(
      "invalid_format",
      "Filesystem paths are not valid repository identifiers.",
    );
  }

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    return parseUrlCandidate(trimmed);
  }

  if (trimmed.includes("://")) {
    throw new RepositoryInputError(
      "invalid_format",
      "Only https://github.com repository URLs are accepted.",
    );
  }
  if (trimmed.includes("?") || trimmed.includes("#")) {
    throw new RepositoryInputError(
      "query_or_fragment",
      "Repository identifiers must not include a query string or fragment.",
    );
  }

  const withoutTrailingSlash = trimmed.endsWith("/")
    ? trimmed.slice(0, -1)
    : trimmed;
  const segments = withoutTrailingSlash.split("/");

  if (segments.length === 1) {
    throw new RepositoryInputError(
      "missing_name",
      "Repository must use the owner/name form.",
    );
  }
  if (segments.length > 2) {
    throw new RepositoryInputError(
      "extra_segments",
      "Repository must be a root repository, not a subpath.",
    );
  }

  const [owner, name] = segments;
  if (owner === undefined || name === undefined) {
    throw new RepositoryInputError(
      "missing_name",
      "Repository must use the owner/name form.",
    );
  }

  return buildRef(owner, name);
}
