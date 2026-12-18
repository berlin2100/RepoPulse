/**
 * Secure, bounded retrieval of Git blob text content (Phase 5.6.1.1).
 *
 * This module reuses `GitHubClient` for authentication, origin/path safety,
 * timeouts, retries, concurrency limits, and HTTP response-size enforcement.
 * Raw blob content is never cached in the generic client cache, logged, or
 * echoed in failure messages.
 */

import { GitHubError, GitHubInvalidDataError } from "./errors";
import type { GitHubClient } from "./http";
import { asRecord } from "./normalize-utils";
import type { RepositoryRef } from "./ref";

const GIT_BLOB_SHA_PATTERN = /^[0-9a-f]{40}$/;

const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const BASE64_DECODE = new Int8Array(128).fill(-1);
for (let index = 0; index < BASE64_ALPHABET.length; index += 1) {
  BASE64_DECODE[BASE64_ALPHABET.charCodeAt(index)] = index;
}
// Padding is tracked separately during strict validation.
BASE64_DECODE[61] = -2;

export type GitBlobTextFailureReason =
  | "too_large"
  | "invalid_response"
  | "invalid_encoding"
  | "invalid_base64"
  | "sha_mismatch"
  | "size_mismatch"
  | "invalid_content";

export interface GitBlobTextFailure {
  ok: false;
  reason: GitBlobTextFailureReason;
  message: string;
}

export interface GitBlobTextSuccess {
  ok: true;
  sha: string;
  text: string;
  byteLength: number;
}

export type GitBlobTextResult =
  | GitBlobTextSuccess
  | GitBlobTextFailure;

export interface FetchGitBlobTextOptions {
  /** Maximum decoded blob byte size (positive safe integer). */
  maxBytes: number;
  /**
   * Size reported by the collected Git tree entry, when available. If this
   * already exceeds `maxBytes`, no request is made.
   */
  expectedSizeBytes?: number | null;
}

function failure(
  reason: GitBlobTextFailureReason,
  message: string,
): GitBlobTextFailure {
  return { ok: false, reason, message };
}

function validateRepositoryRef(ref: RepositoryRef): void {
  const invalidSegment = (value: string): boolean =>
    value.length === 0 ||
    value === "." ||
    value === ".." ||
    value.includes("/") ||
    value.includes("\\") ||
    value.includes("\u0000");

  if (
    typeof ref.owner !== "string" ||
    typeof ref.name !== "string" ||
    invalidSegment(ref.owner) ||
    invalidSegment(ref.name)
  ) {
    throw new GitHubInvalidDataError("invalid repository reference");
  }
}

function validateBlobSha(blobSha: string): void {
  if (typeof blobSha !== "string" || !GIT_BLOB_SHA_PATTERN.test(blobSha)) {
    throw new GitHubInvalidDataError(
      "Git blob SHA must be 40 lowercase hexadecimal characters.",
    );
  }
}

function validateOptions(options: FetchGitBlobTextOptions): void {
  if (
    typeof options.maxBytes !== "number" ||
    !Number.isSafeInteger(options.maxBytes) ||
    options.maxBytes < 1 ||
    options.maxBytes > Math.floor(Number.MAX_SAFE_INTEGER / 2)
  ) {
    throw new GitHubError(
      "github_invalid_blob_options",
      "maxBytes must be a positive safe integer.",
    );
  }

  if (
    options.expectedSizeBytes !== undefined &&
    options.expectedSizeBytes !== null &&
    (typeof options.expectedSizeBytes !== "number" ||
      !Number.isSafeInteger(options.expectedSizeBytes) ||
      options.expectedSizeBytes < 0)
  ) {
    throw new GitHubError(
      "github_invalid_blob_options",
      "expectedSizeBytes must be a non-negative safe integer when provided.",
    );
  }
}

type Base64DecodeResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; failure: GitBlobTextFailure };

/**
 * Strict standard-base64 decoder. Allows only the standard alphabet, `=`
 * padding at the end, and GitHub-style CR/LF line breaks. Rejects malformed
 * padding/length, non-canonical trailing bits, and data above `maxBytes`
 * before allocating the output buffer.
 */
function decodeBase64Strict(
  content: string,
  maxBytes: number,
): Base64DecodeResult {
  const maxSymbols = Math.ceil(maxBytes / 3) * 4;
  let symbolCount = 0;
  let dataCount = 0;
  let paddingCount = 0;
  let seenPadding = false;
  let lastDataValue = 0;

  for (let index = 0; index < content.length; index += 1) {
    const code = content.charCodeAt(index);
    if (code === 10 || code === 13) continue;
    if (code >= 128) {
      return {
        ok: false,
        failure: failure(
          "invalid_base64",
          "Git blob content is not valid base64.",
        ),
      };
    }

    const value = BASE64_DECODE[code] ?? -1;
    if (value >= 0) {
      if (seenPadding) {
        return {
          ok: false,
          failure: failure(
            "invalid_base64",
            "Git blob content is not valid base64.",
          ),
        };
      }
      dataCount += 1;
      if (dataCount > maxSymbols) {
        return {
          ok: false,
          failure: failure(
            "too_large",
            "Git blob content exceeds the configured byte limit.",
          ),
        };
      }
      lastDataValue = value;
      symbolCount += 1;
    } else if (value === -2) {
      if (dataCount === 0) {
        return {
          ok: false,
          failure: failure(
            "invalid_base64",
            "Git blob content is not valid base64.",
          ),
        };
      }
      seenPadding = true;
      paddingCount += 1;
      if (paddingCount > 2) {
        return {
          ok: false,
          failure: failure(
            "invalid_base64",
            "Git blob content is not valid base64.",
          ),
        };
      }
      symbolCount += 1;
    } else {
      return {
        ok: false,
        failure: failure(
          "invalid_base64",
          "Git blob content is not valid base64.",
        ),
      };
    }
  }

  if (symbolCount % 4 !== 0) {
    return {
      ok: false,
      failure: failure(
        "invalid_base64",
        "Git blob content is not valid base64.",
      ),
    };
  }

  if (paddingCount === 1 && (lastDataValue & 0x03) !== 0) {
    return {
      ok: false,
      failure: failure(
        "invalid_base64",
        "Git blob content is not valid base64.",
      ),
    };
  }
  if (paddingCount === 2 && (lastDataValue & 0x0f) !== 0) {
    return {
      ok: false,
      failure: failure(
        "invalid_base64",
        "Git blob content is not valid base64.",
      ),
    };
  }

  const outputLength = (symbolCount / 4) * 3 - paddingCount;
  if (outputLength > maxBytes) {
    return {
      ok: false,
      failure: failure(
        "too_large",
        "Git blob content exceeds the configured byte limit.",
      ),
    };
  }

  const bytes = new Uint8Array(outputLength);
  const quad = [0, 0, 0, 0];
  let quadIndex = 0;
  let outputIndex = 0;

  for (let index = 0; index < content.length; index += 1) {
    const code = content.charCodeAt(index);
    if (code === 10 || code === 13) continue;
    const value = BASE64_DECODE[code] ?? -1;
    quad[quadIndex] = value;
    quadIndex += 1;
    if (quadIndex < 4) continue;

    const first = quad[0] ?? 0;
    const second = quad[1] ?? 0;
    const third = quad[2] ?? 0;
    const fourth = quad[3] ?? 0;

    bytes[outputIndex] = (first << 2) | (second >> 4);
    outputIndex += 1;
    if (third >= 0) {
      bytes[outputIndex] = ((second & 0x0f) << 4) | (third >> 2);
      outputIndex += 1;
      if (fourth >= 0) {
        bytes[outputIndex] = ((third & 0x03) << 6) | fourth;
        outputIndex += 1;
      }
    }
    quadIndex = 0;
  }

  if (outputIndex !== outputLength) {
    return {
      ok: false,
      failure: failure(
        "invalid_base64",
        "Git blob content is not valid base64.",
      ),
    };
  }

  return { ok: true, bytes };
}

/**
 * Fetch and decode a Git blob as bounded UTF-8 text.
 *
 * Invalid SHA/ref/options throw local GitHub errors before any request. HTTP,
 * network, timeout, rate-limit, and response-size errors from `GitHubClient`
 * propagate with their existing typed error information. Response-shape,
 * encoding, decoded-size, SHA/size mismatch, and content failures return a
 * typed `GitBlobTextFailure` without exposing content.
 */
export async function fetchGitBlobText(
  client: GitHubClient,
  ref: RepositoryRef,
  blobSha: string,
  options: FetchGitBlobTextOptions,
): Promise<GitBlobTextResult> {
  validateRepositoryRef(ref);
  validateBlobSha(blobSha);
  validateOptions(options);

  const { maxBytes } = options;
  const expectedSizeBytes = options.expectedSizeBytes ?? null;
  if (expectedSizeBytes !== null && expectedSizeBytes > maxBytes) {
    return failure(
      "too_large",
      "Git blob content exceeds the configured byte limit.",
    );
  }

  const owner = encodeURIComponent(ref.owner);
  const repository = encodeURIComponent(ref.name);
  const path = `/repos/${owner}/${repository}/git/blobs/${blobSha}`;

  const raw = await client.requestJson<unknown>(path, undefined, {
    cache: false,
  });
  const record = asRecord(raw);
  if (record === null) {
    return failure(
      "invalid_response",
      "Git blob response was not a JSON object.",
    );
  }

  if (record.encoding !== "base64") {
    return failure(
      "invalid_encoding",
      "Git blob response did not use base64 encoding.",
    );
  }

  if (typeof record.content !== "string") {
    return failure(
      "invalid_response",
      "Git blob response is missing content.",
    );
  }

  let reportedSize: number | null = null;
  if (record.size !== undefined && record.size !== null) {
    if (
      typeof record.size !== "number" ||
      !Number.isSafeInteger(record.size) ||
      record.size < 0
    ) {
      return failure(
        "invalid_response",
        "Git blob response has invalid size metadata.",
      );
    }
    reportedSize = record.size;
    if (reportedSize > maxBytes) {
      return failure(
        "too_large",
        "Git blob content exceeds the configured byte limit.",
      );
    }
  }

  if (record.sha !== undefined && record.sha !== null) {
    if (typeof record.sha !== "string") {
      return failure(
        "invalid_response",
        "Git blob response has invalid SHA metadata.",
      );
    }
    if (record.sha.toLowerCase() !== blobSha) {
      return failure(
        "sha_mismatch",
        "Git blob response SHA did not match the requested blob.",
      );
    }
  }

  const decoded = decodeBase64Strict(record.content, maxBytes);
  if (!decoded.ok) return decoded.failure;

  const { bytes } = decoded;
  if (reportedSize !== null && reportedSize !== bytes.byteLength) {
    return failure(
      "size_mismatch",
      "Git blob response size metadata did not match the decoded content.",
    );
  }

  if (bytes.includes(0)) {
    return failure(
      "invalid_content",
      "Git blob content contains NUL bytes and is not valid text.",
    );
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return failure(
      "invalid_content",
      "Git blob content is not valid UTF-8 text.",
    );
  }

  return {
    ok: true,
    sha: blobSha,
    text,
    byteLength: bytes.byteLength,
  };
}
